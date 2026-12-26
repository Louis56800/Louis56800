// Lu avant l'affichage, pour que rien ne bouge ensuite : menus déroulants masqués au repos, rappel d'un devis commencé (gardé 30 jours).
(() => {
  const c = document.documentElement.classList; c.add('js');
  try {
    const d = JSON.parse(localStorage.getItem('crx_devis'));
    if (d && Date.now() - d.t < 30 * 864e5) c.add('devis-en-cours'); else if (d) localStorage.removeItem('crx_devis');
  } catch { /* navigation privée */ }
})();
