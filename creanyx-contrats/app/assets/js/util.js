// Utilitaires partagés : dates, montants, hachage, échappement.

export const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août',
  'septembre', 'octobre', 'novembre', 'décembre'];

/** 'YYYY-MM-DD' -> Date locale à midi (évite les décalages de fuseau). */
export function parseISO(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

export function toISO(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

export function todayISO() { return toISO(new Date()); }

export function addDays(date, n) {
  const d = new Date(date); d.setDate(d.getDate() + n); return d;
}

export function endOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0, 12, 0, 0);
}

/** « lundi 14 décembre 2026 » */
export function dateLongue(date, { jour = true } = {}) {
  if (!date) return '—';
  const s = `${date.getDate() === 1 ? '1er' : date.getDate()} ${MOIS[date.getMonth()]} ${date.getFullYear()}`;
  return jour ? `${JOURS[date.getDay()]} ${s}` : s;
}

/** Date écrite par le navigateur, avec « 1er » le premier du mois (il écrit « 1 mars »). */
export const dateFr = (date, opts) => date.toLocaleDateString('fr-FR', opts).replace(/\b1 (?=\p{L})/u, '1er ');

/** « 14/12/2026 » */
export function dateCourte(date) {
  if (!date) return '—';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(date.getDate())}/${p(date.getMonth() + 1)}/${date.getFullYear()}`;
}

export function capitalize(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

/** 1400 -> « 1 400,00 € » (espaces simples : compatibles PDF). */
export function euros(n) {
  const v = Number(n) || 0;
  const [ent, dec] = v.toFixed(2).split('.');
  return `${ent.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${dec} €`;
}

/** Montant en lettres (euros), pour sécuriser le prix dans le contrat. */
export function eurosEnLettres(n) {
  const v = Math.round((Number(n) || 0) * 100);
  const e = Math.floor(v / 100), c = v % 100;
  let s = `${nombreEnLettres(e)} euro${e > 1 ? 's' : ''}`;
  if (c) s += ` et ${nombreEnLettres(c)} centime${c > 1 ? 's' : ''}`;
  return s;
}

const UNITES = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix',
  'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
const DIZAINES = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];

function moinsDeCent(n) {
  if (n < 20) return UNITES[n];
  const d = Math.floor(n / 10), u = n % 10;
  if (d === 7 || d === 9) {
    const reste = n - d * 10 + 10; // 10..19
    return DIZAINES[d] + (d === 7 && reste === 11 ? '-et-' : '-') + UNITES[reste];
  }
  if (u === 0) return DIZAINES[d] + (d === 8 ? 's' : '');
  if (u === 1 && d !== 8) return `${DIZAINES[d]}-et-un`;
  return `${DIZAINES[d]}-${UNITES[u]}`;
}

function moinsDeMille(n) {
  const c = Math.floor(n / 100), r = n % 100;
  let s = '';
  if (c > 1) s = `${UNITES[c]}-cent${r === 0 ? 's' : ''}`;
  else if (c === 1) s = 'cent';
  if (r) s += (s ? '-' : '') + moinsDeCent(r);
  return s || 'zéro';
}

export function nombreEnLettres(n) {
  n = Math.floor(Number(n) || 0);
  if (n === 0) return 'zéro';
  const parts = [];
  const millions = Math.floor(n / 1e6), milliers = Math.floor((n % 1e6) / 1000), reste = n % 1000;
  if (millions) parts.push(`${moinsDeMille(millions)}-million${millions > 1 ? 's' : ''}`);
  if (milliers) parts.push(milliers === 1 ? 'mille' : `${moinsDeMille(milliers)}-mille`);
  if (reste) parts.push(moinsDeMille(reste));
  return parts.join('-');
}

/** JSON canonique (clés triées) : même empreinte quel que soit l'ordre des clés. */
export function canonicalJSON(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJSON(value[k])}`).join(',')}}`;
}

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomToken(bytes = 24) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function uuid() {
  return crypto.randomUUID ? crypto.randomUUID() : randomToken(16);
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function deepClone(o) { return JSON.parse(JSON.stringify(o)); }

/** Accès « a.b.c » en lecture/écriture pour lier le formulaire au modèle. */
export function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
export function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  keys.slice(0, -1).forEach((k) => { if (o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; });
  o[keys[keys.length - 1]] = value;
}

export function debounce(fn, ms) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/** Charge une image (URL) en data URL, nécessaire pour pdfmake. */
export async function urlToDataURL(url) {
  const res = await fetch(url);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob);
  });
}
