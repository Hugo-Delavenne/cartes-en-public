'use strict';
// Favicon à la couleur du joueur : window.cartesFavicon(couleur) recolore la punaise de la page (link rel=icon, un SVG
// d'une seule couleur, donnée par son attribut data-couleur ; voir outils/favicons.py) ; null remet celle du jeu.
// Appelée par commun/partie.js et commun/territoires.js quand la couleur du joueur de l'appareil change.
(function () {
  var lien = document.querySelector('link[rel="icon"]');
  if (!lien || !window.fetch) { window.cartesFavicon = function () {}; return; }
  var origine = lien.href, modele = null, defaut = null, voulue = null, posee = null;
  function appliquer() {
    if (modele === null || voulue === posee) return;
    posee = voulue;
    lien.href = voulue === null ? origine
      : 'data:image/svg+xml,' + encodeURIComponent(modele.split(defaut).join(voulue));
  }
  var chargement = null;
  window.cartesFavicon = function (couleur) {
    voulue = typeof couleur === 'string' && /^#[0-9a-f]{3,8}$|^rgb/i.test(couleur.trim()) ? couleur.trim() : null;
    if (modele !== null) { appliquer(); return; }
    if (voulue === null || chargement) return;
    chargement = fetch(origine).then(function (r) { return r.text(); }).then(function (t) {
      var m = /data-couleur="([^"]+)"/.exec(t);
      if (!m) return;
      modele = t; defaut = m[1];
      appliquer();
    }).catch(function () {});
  };
})();
