// Accès aux données : API PHP hébergée avec l'outil (api.php), sur creanyx.fr.

import { DEFAULT_SETTINGS } from './contract.js?v=dev';

const API = new URL('../../api.php', import.meta.url).toString();

export class AuthError extends Error {}

export async function api(action, params = {}) {
  let res;
  try {
    res = await fetch(`${API}?a=${encodeURIComponent(action)}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CRX': '1' },
      body: JSON.stringify(params),
    });
  } catch {
    throw new Error('Connexion impossible. Vérifiez votre accès à Internet.');
  }
  let json;
  try { json = await res.json(); } catch { throw new Error(`Réponse invalide du serveur (${res.status}).`); }
  if (res.status === 401 && !action.startsWith('login') && !action.startsWith('sign_')) {
    window.dispatchEvent(new CustomEvent('crx-auth-lost'));
    throw new AuthError(json.data);
  }
  if (!json.ok) throw new Error(json.data || 'Erreur inconnue.');
  return json.data;
}

export const store = {
  async getSettings() { return { ...DEFAULT_SETTINGS, ...(await api('settings_get')) }; },
  async saveSettings(s) { await api('settings_save', { data: s }); },

  listContracts: () => api('contracts_list'),
  getContract: (id) => api('contract_get', { id }),
  saveContract: (contract) => api('contract_save', { contract }),
  deleteContract: (id) => api('contract_delete', { id }),

  listRequests: (contractId) => api('requests_list', { contractId }),
  createRequest: (contractId, version, snapshot, docHash) => api('request_create', { contractId, version, snapshot, docHash }),
  revokeRequest: (id) => api('request_revoke', { id }),

  emailRequest: (p) => api('request_email', p),
  remindSigner: (signerId) => api('request_remind', { signerId }),
  listEmails: (contractId) => api('emails_list', { contractId }),

  listChanges: (contractId) => api('changes_list', { contractId }),
  markChangeHandled: (id) => api('change_handled', { id }),

  exportAll: () => api('export'),

  // côté client (lien secret)
  getPublicRequest: (token) => api('sign_get', { token }),
  submitSignature: (token, p) => api('sign_submit', { token, ...p }),
  requestChanges: (token, author, message) => api('sign_changes', { token, author, message }),
};

// ------------------------------------------------------------ WebAuthn (Face ID, Touch ID, Windows Hello)

const b64u = {
  enc: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0)),
};

export const passkeysSupported = () => Boolean(window.PublicKeyCredential && navigator.credentials?.create);

export async function registerPasskey(name) {
  const o = await api('passkey_options');
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: b64u.dec(o.challenge),
      rp: o.rp,
      user: { id: b64u.dec(o.user.id), name: o.user.name, displayName: o.user.displayName },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
      excludeCredentials: o.exclude.map((id) => ({ type: 'public-key', id: b64u.dec(id) })),
      attestation: 'none',
      timeout: 120000,
    },
  });
  return api('passkey_register', {
    name,
    credential: {
      id: cred.id,
      response: { clientDataJSON: b64u.enc(cred.response.clientDataJSON), attestationObject: b64u.enc(cred.response.attestationObject) },
    },
  });
}

export async function loginWithPasskey() {
  const o = await api('login_options');
  const cred = await navigator.credentials.get({
    publicKey: {
      challenge: b64u.dec(o.challenge),
      rpId: o.rpId,
      allowCredentials: o.allow.map((id) => ({ type: 'public-key', id: b64u.dec(id) })),
      userVerification: 'required',
      timeout: 120000,
    },
  });
  return api('login_verify', {
    credential: {
      id: cred.id,
      response: {
        clientDataJSON: b64u.enc(cred.response.clientDataJSON),
        authenticatorData: b64u.enc(cred.response.authenticatorData),
        signature: b64u.enc(cred.response.signature),
      },
    },
  });
}

/** Nom lisible de l'appareil actuel (proposé lors de l'enregistrement). */
export function deviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad|Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return 'iPad';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'PC Windows';
  if (/Android/.test(ua)) return 'Android';
  return 'Appareil';
}
