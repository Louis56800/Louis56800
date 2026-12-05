-- =====================================================================
--  CREANYX – Contrats : schéma de base de données Supabase
--  À exécuter une fois dans Supabase > SQL Editor > New query > Run.
--  Le script peut être relancé sans risque (idempotent).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- tables

create table if not exists public.settings (
  owner      uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.contracts (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ref        text,
  status     text not null default 'brouillon',
  version    int  not null default 1,
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sign_requests (
  id             uuid primary key default gen_random_uuid(),
  owner          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  contract_id    uuid not null references public.contracts(id) on delete cascade,
  token          text not null unique check (length(token) >= 24),
  version        int  not null,
  snapshot       jsonb not null,           -- contenu exact présenté au signataire
  doc_hash       text not null,            -- SHA-256 du contenu (JSON canonique)
  status         text not null default 'en_attente' check (status in ('en_attente', 'signe', 'revoque')),
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null default now() + interval '60 days',
  viewed_at      timestamptz,
  signer_name    text,
  signer_quality text,
  signer_email   text,
  signature_png  text,
  signed_at      timestamptz,
  signer_ip      text,
  signer_ua      text
);
create index if not exists sign_requests_contract_idx on public.sign_requests(contract_id);

create table if not exists public.change_requests (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null references auth.users(id) on delete cascade,
  contract_id uuid not null references public.contracts(id) on delete cascade,
  request_id  uuid references public.sign_requests(id) on delete set null,
  author      text,
  message     text not null,
  handled     boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists change_requests_contract_idx on public.change_requests(contract_id);

-- ------------------------------------------------- sécurité (RLS)
-- Chaque table n'est accessible qu'à son propriétaire connecté.
-- Le client signataire (anonyme) ne lit RIEN directement : il passe
-- uniquement par les fonctions ci-dessous, avec le jeton secret.

alter table public.settings        enable row level security;
alter table public.contracts       enable row level security;
alter table public.sign_requests   enable row level security;
alter table public.change_requests enable row level security;

drop policy if exists owner_all on public.settings;
create policy owner_all on public.settings        for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists owner_all on public.contracts;
create policy owner_all on public.contracts       for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists owner_all on public.sign_requests;
create policy owner_all on public.sign_requests   for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists owner_all on public.change_requests;
create policy owner_all on public.change_requests for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

revoke all on public.settings, public.contracts, public.sign_requests, public.change_requests from anon;

-- Une demande signée est figée : ni le contenu ni la preuve ne peuvent être modifiés,
-- et elle ne peut pas être supprimée (le contrat signé non plus).
create or replace function public.protect_signed() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'signe' then raise exception 'Une demande signée ne peut pas être supprimée.'; end if;
    return old;
  end if;
  if old.status = 'signe' then raise exception 'Une demande signée ne peut pas être modifiée.'; end if;
  if new.snapshot is distinct from old.snapshot or new.doc_hash is distinct from old.doc_hash or new.token is distinct from old.token then
    raise exception 'Le contenu envoyé à la signature ne peut pas être modifié : créez une nouvelle version.';
  end if;
  return new;
end $$;
drop trigger if exists sign_requests_protect on public.sign_requests;
create trigger sign_requests_protect before update or delete on public.sign_requests
  for each row execute function public.protect_signed();

-- ------------------------------------------------- fonctions publiques

create or replace function public._client_ip() returns text
language sql stable as $$
  select nullif(trim(split_part(coalesce(
    (current_setting('request.headers', true)::json ->> 'x-forwarded-for'),
    (current_setting('request.headers', true)::json ->> 'x-real-ip'), ''), ',', 1)), '')
$$;

create or replace function public._public_view(r public.sign_requests) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'id', r.id, 'status', case when r.status = 'en_attente' and r.expires_at < now() then 'expire' else r.status end,
    'version', r.version, 'snapshot', r.snapshot, 'doc_hash', r.doc_hash,
    'created_at', r.created_at, 'expires_at', r.expires_at, 'viewed_at', r.viewed_at,
    'signer_name', r.signer_name, 'signer_quality', r.signer_quality, 'signer_email', r.signer_email,
    'signature_png', r.signature_png, 'signed_at', r.signed_at, 'signer_ip', r.signer_ip, 'signer_ua', r.signer_ua)
$$;

-- Lecture d'une demande par son jeton secret (marque la première consultation).
create or replace function public.get_sign_request(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.sign_requests;
begin
  if p_token is null or length(p_token) < 24 then return null; end if;
  update public.sign_requests set viewed_at = now()
    where token = p_token and viewed_at is null and status = 'en_attente';
  select * into r from public.sign_requests where token = p_token;
  if not found then return null; end if;
  return public._public_view(r);
end $$;

-- Signature : vérifie le jeton, la validité et l'empreinte du document affiché.
create or replace function public.submit_signature(
  p_token text, p_name text, p_quality text, p_email text,
  p_signature text, p_doc_hash text, p_user_agent text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.sign_requests;
begin
  select * into r from public.sign_requests where token = p_token for update;
  if not found or r.status <> 'en_attente' or r.expires_at < now() then
    raise exception 'Ce lien de signature n''est plus valide.';
  end if;
  if p_doc_hash is distinct from r.doc_hash then
    raise exception 'Le document a été modifié depuis son affichage. Veuillez recharger la page.';
  end if;
  if coalesce(length(trim(p_name)), 0) < 2 then raise exception 'Nom du signataire manquant.'; end if;
  if p_signature is null or left(p_signature, 22) <> 'data:image/png;base64,' or length(p_signature) > 600000 then
    raise exception 'Signature invalide.';
  end if;

  update public.sign_requests set
    status = 'signe', signer_name = left(trim(p_name), 200), signer_quality = left(trim(coalesce(p_quality, '')), 200),
    signer_email = left(trim(coalesce(p_email, '')), 200), signature_png = p_signature, signed_at = now(),
    signer_ip = public._client_ip(), signer_ua = left(coalesce(p_user_agent, ''), 400)
  where id = r.id
  returning * into r;

  update public.contracts set status = 'signe', updated_at = now() where id = r.contract_id;
  return public._public_view(r);
end $$;

-- Demande de modification envoyée par le client depuis le lien.
create or replace function public.request_changes(p_token text, p_author text, p_message text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.sign_requests;
begin
  select * into r from public.sign_requests where token = p_token;
  if not found or r.status <> 'en_attente' or r.expires_at < now() then
    raise exception 'Ce lien n''est plus valide.';
  end if;
  if coalesce(length(trim(p_message)), 0) < 3 then raise exception 'Message vide.'; end if;
  if (select count(*) from public.change_requests where request_id = r.id) >= 20 then
    raise exception 'Trop de demandes pour ce lien.';
  end if;
  insert into public.change_requests(owner, contract_id, request_id, author, message)
    values (r.owner, r.contract_id, r.id, left(trim(coalesce(p_author, '')), 200), left(trim(p_message), 4000));
  update public.contracts set status = 'modification_demandee', updated_at = now() where id = r.contract_id;
end $$;

revoke all on function public.get_sign_request(text) from public;
revoke all on function public.submit_signature(text, text, text, text, text, text, text) from public;
revoke all on function public.request_changes(text, text, text) from public;
revoke all on function public._client_ip() from public, anon;
revoke all on function public._public_view(public.sign_requests) from public, anon;
grant execute on function public.get_sign_request(text) to anon, authenticated;
grant execute on function public.submit_signature(text, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.request_changes(text, text, text) to anon, authenticated;
