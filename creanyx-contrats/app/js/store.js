// Couche de données. Deux implémentations, même interface :
//  - Supabase (production) : données en ligne, liens de signature utilisables partout ;
//  - Local (démo / test) : données dans le navigateur (localStorage), liens valables
//    uniquement sur cet appareil.

import { uuid, randomToken } from './util.js';
import { DEFAULT_SETTINGS } from './contract.js';

const cfg = window.CREANYX_CONFIG || {};
export const isRemote = Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey);

const now = () => new Date().toISOString();

// ----------------------------------------------------------------- local

const LS = {
  read(key, def) { try { return JSON.parse(localStorage.getItem(key)) ?? def; } catch { return def; } },
  write(key, v) { localStorage.setItem(key, JSON.stringify(v)); },
};
const K = { contracts: 'crx.contracts', settings: 'crx.settings', requests: 'crx.requests', changes: 'crx.changes' };

const local = {
  async session() { return { user: { email: 'mode local' } }; },
  async signIn() { return true; },
  async signOut() {},

  async getSettings() { return { ...DEFAULT_SETTINGS, ...LS.read(K.settings, {}) }; },
  async saveSettings(s) { LS.write(K.settings, s); },

  async listContracts() {
    return LS.read(K.contracts, []).sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  },
  async getContract(id) { return LS.read(K.contracts, []).find((c) => c.id === id) || null; },
  async saveContract(c) {
    const all = LS.read(K.contracts, []);
    const rec = { ...c, id: c.id || uuid(), created_at: c.created_at || now(), updated_at: now() };
    const i = all.findIndex((x) => x.id === rec.id);
    if (i >= 0) all[i] = rec; else all.push(rec);
    LS.write(K.contracts, all);
    return rec;
  },
  async deleteContract(id) {
    LS.write(K.contracts, LS.read(K.contracts, []).filter((c) => c.id !== id));
    LS.write(K.requests, LS.read(K.requests, []).filter((r) => r.contract_id !== id));
    LS.write(K.changes, LS.read(K.changes, []).filter((r) => r.contract_id !== id));
  },

  async listRequests(contractId) {
    return LS.read(K.requests, []).filter((r) => r.contract_id === contractId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },
  async createRequest(contractId, version, snapshot, docHash) {
    const all = LS.read(K.requests, []);
    all.forEach((r) => { if (r.contract_id === contractId && r.status === 'en_attente') r.status = 'revoque'; });
    const rec = {
      id: uuid(), contract_id: contractId, token: randomToken(), version, snapshot, doc_hash: docHash,
      status: 'en_attente', created_at: now(), expires_at: new Date(Date.now() + 60 * 864e5).toISOString(),
    };
    all.push(rec); LS.write(K.requests, all);
    return rec;
  },
  async revokeRequest(id) {
    const all = LS.read(K.requests, []);
    const r = all.find((x) => x.id === id); if (r && r.status === 'en_attente') r.status = 'revoque';
    LS.write(K.requests, all);
  },

  async listChanges(contractId) {
    return LS.read(K.changes, []).filter((r) => r.contract_id === contractId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },
  async markChangeHandled(id) {
    const all = LS.read(K.changes, []); const r = all.find((x) => x.id === id); if (r) r.handled = true;
    LS.write(K.changes, all);
  },

  // --- côté signataire
  async getPublicRequest(token) {
    const all = LS.read(K.requests, []);
    const r = all.find((x) => x.token === token);
    if (!r) return null;
    if (r.status === 'en_attente' && new Date(r.expires_at) < new Date()) return { ...r, status: 'expire' };
    if (!r.viewed_at) { r.viewed_at = now(); LS.write(K.requests, all); }
    const { token: _t, ...pub } = r;
    return pub;
  },
  async submitSignature(token, p) {
    const all = LS.read(K.requests, []);
    const r = all.find((x) => x.token === token);
    if (!r || r.status !== 'en_attente') throw new Error("Ce lien n'est plus valide.");
    if (r.doc_hash !== p.docHash) throw new Error('Le document a été modifié. Veuillez recharger la page.');
    Object.assign(r, {
      status: 'signe', signer_name: p.name, signer_quality: p.quality, signer_email: p.email,
      signature_png: p.signature, signed_at: now(), signer_ip: 'non disponible (mode local)', signer_ua: navigator.userAgent,
    });
    LS.write(K.requests, all);
    const cs = LS.read(K.contracts, []); const c = cs.find((x) => x.id === r.contract_id);
    if (c) { c.status = 'signe'; c.updated_at = now(); LS.write(K.contracts, cs); }
    return this.getPublicRequest(token);
  },
  async requestChanges(token, author, message) {
    const r = LS.read(K.requests, []).find((x) => x.token === token);
    if (!r || r.status !== 'en_attente') throw new Error("Ce lien n'est plus valide.");
    const all = LS.read(K.changes, []);
    all.push({ id: uuid(), contract_id: r.contract_id, request_id: r.id, author, message, created_at: now(), handled: false });
    LS.write(K.changes, all);
    const cs = LS.read(K.contracts, []); const c = cs.find((x) => x.id === r.contract_id);
    if (c) { c.status = 'modification_demandee'; c.updated_at = now(); LS.write(K.contracts, cs); }
  },

  // --- sauvegarde
  async exportAll() {
    return { exportedAt: now(), contracts: LS.read(K.contracts, []), settings: LS.read(K.settings, {}), requests: LS.read(K.requests, []), changes: LS.read(K.changes, []) };
  },
  async importAll(dump) {
    LS.write(K.contracts, dump.contracts || []); LS.write(K.settings, dump.settings || {});
    LS.write(K.requests, dump.requests || []); LS.write(K.changes, dump.changes || []);
  },
};

// -------------------------------------------------------------- supabase

let sb = null;
function client() {
  // eslint-disable-next-line no-undef
  if (!sb) sb = supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true } });
  return sb;
}
function check({ data, error }) { if (error) throw new Error(error.message); return data; }

const remote = {
  async session() { const { data } = await client().auth.getSession(); return data.session; },
  async signIn(email, password) { check(await client().auth.signInWithPassword({ email, password })); return true; },
  async signOut() { await client().auth.signOut(); },

  async getSettings() {
    const rows = check(await client().from('settings').select('data').limit(1));
    return { ...DEFAULT_SETTINGS, ...(rows[0]?.data || {}) };
  },
  async saveSettings(s) { check(await client().from('settings').upsert({ data: s, updated_at: now() }, { onConflict: 'owner' })); },

  async listContracts() {
    return check(await client().from('contracts').select('*').order('updated_at', { ascending: false }));
  },
  async getContract(id) { return check(await client().from('contracts').select('*').eq('id', id).maybeSingle()); },
  async saveContract(c) {
    const rec = { ref: c.ref, status: c.status, version: c.version, data: c.data, updated_at: now() };
    if (c.id) return check(await client().from('contracts').update(rec).eq('id', c.id).select().single());
    return check(await client().from('contracts').insert(rec).select().single());
  },
  async deleteContract(id) { check(await client().from('contracts').delete().eq('id', id)); },

  async listRequests(contractId) {
    return check(await client().from('sign_requests').select('*').eq('contract_id', contractId).order('created_at', { ascending: false }));
  },
  async createRequest(contractId, version, snapshot, docHash) {
    check(await client().from('sign_requests').update({ status: 'revoque' }).eq('contract_id', contractId).eq('status', 'en_attente'));
    return check(await client().from('sign_requests').insert({
      contract_id: contractId, token: randomToken(), version, snapshot, doc_hash: docHash,
    }).select().single());
  },
  async revokeRequest(id) { check(await client().from('sign_requests').update({ status: 'revoque' }).eq('id', id).eq('status', 'en_attente')); },

  async listChanges(contractId) {
    return check(await client().from('change_requests').select('*').eq('contract_id', contractId).order('created_at', { ascending: false }));
  },
  async markChangeHandled(id) { check(await client().from('change_requests').update({ handled: true }).eq('id', id)); },

  async getPublicRequest(token) { return check(await client().rpc('get_sign_request', { p_token: token })); },
  async submitSignature(token, p) {
    return check(await client().rpc('submit_signature', {
      p_token: token, p_name: p.name, p_quality: p.quality, p_email: p.email,
      p_signature: p.signature, p_doc_hash: p.docHash, p_user_agent: navigator.userAgent,
    }));
  },
  async requestChanges(token, author, message) {
    check(await client().rpc('request_changes', { p_token: token, p_author: author, p_message: message }));
  },

  async exportAll() {
    const [contracts, requests, changes] = await Promise.all([
      this.listContracts(),
      client().from('sign_requests').select('*').then(check),
      client().from('change_requests').select('*').then(check),
    ]);
    return { exportedAt: now(), contracts, settings: await this.getSettings(), requests, changes };
  },
  async importAll() { throw new Error("L'import n'est disponible qu'en mode local."); },
};

export const store = isRemote ? remote : local;
