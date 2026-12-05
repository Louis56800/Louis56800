// Garde-fou de démarrage (script classique, chargé avant l'application).
// Si l'application ne démarre pas (fichiers anciens en cache, erreur de chargement…), on affiche
// un message clair et un bouton qui vide les caches de l'outil puis recharge la page.
(function () {
  window.CRX_BUILD = 'dev';
  let shown = false;
  async function hardReload() {
    try {
      if (navigator.serviceWorker) (await navigator.serviceWorker.getRegistrations()).forEach((r) => r.unregister());
      if (window.caches) (await caches.keys()).forEach((k) => caches.delete(k));
    } catch (e) { /* sans importance */ }
    const u = new URL(window.location.href);
    u.searchParams.set('r', Date.now());
    window.location.replace(u.toString());
  }
  function fail(msg) {
    if (shown) return; shown = true;
    const show = () => {
      const d = document.createElement('div');
      d.setAttribute('role', 'alert');
      d.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;background:#fff;border:2px solid #b3261e;border-radius:14px;padding:14px 16px;font:15px/1.45 -apple-system,Segoe UI,Roboto,sans-serif;color:#1a1a1a;box-shadow:0 8px 30px rgba(0,0,0,.2)';
      const t = document.createElement('div');
      t.innerHTML = '<b>L’application n’a pas pu démarrer correctement.</b><br>Cela arrive après une mise à jour quand d’anciens fichiers sont restés en mémoire.';
      const det = document.createElement('div');
      det.style.cssText = 'font-size:12px;color:#666;margin-top:6px;word-break:break-word';
      det.textContent = `Détail : ${msg} · version ${window.CRX_BUILD}`;
      const b = document.createElement('button');
      b.textContent = '↻ Recharger proprement';
      b.style.cssText = 'margin-top:10px;background:#141414;color:#fff;border:0;border-radius:10px;padding:10px 16px;font:600 15px -apple-system,sans-serif';
      b.onclick = hardReload;
      d.append(t, det, b);
      document.body.appendChild(d);
    };
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
  }
  window.crxBoot = { fail, hardReload };
  // Après le démarrage : toute erreur imprévue est affichée (plus d'action qui « ne fait rien »).
  function notice(msg) {
    const t = document.createElement('div');
    t.setAttribute('role', 'status');
    t.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(76px + env(safe-area-inset-bottom));z-index:9999;background:#b3261e;color:#fff;border-radius:12px;padding:12px 14px;font:14px/1.4 -apple-system,Segoe UI,Roboto,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.25)';
    t.textContent = `Une erreur est survenue : ${msg}`;
    t.onclick = () => t.remove();
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 9000);
  }
  window.crxBoot.notice = notice;
  window.addEventListener('unhandledrejection', (e) => { if (window.__crxStarted) notice(String(e.reason && e.reason.message || e.reason)); });
  window.addEventListener('error', (e) => {
    if (window.__crxStarted) { if (e.message) notice(e.message); return; }
    fail(e.message || (e.target && e.target.src ? `fichier introuvable : ${e.target.src}` : 'erreur de chargement'));
  }, true);
  window.addEventListener('unhandledrejection', (e) => { if (!window.__crxStarted) fail(String(e.reason && e.reason.message || e.reason)); });
  setTimeout(() => { if (!window.__crxStarted) fail('démarrage trop long (fichiers manquants ou anciens ?)'); }, 15000);
}());
