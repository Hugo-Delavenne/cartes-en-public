'use strict';
// Partage d'une partie (pages de partie, vue spectateur, page d'organisateur) : boutons « Copier » (data-copier :
// texte à copier, data-copie : libellé un instant après la copie), bandeaux à fermer (data-fermer : id du bandeau),
// fenêtre des règles (#regles, noyau/vues/regles.php : ouverte d'emblée la première fois sur le jeu, rouverte par
// [data-regles] ; la fermer pose le cookie data-cookie, pour 400 jours, sur tout le site).
(function () {
  function copier(texte) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(texte).then(function () { return true; }, function () { return secours(texte); });
    }
    return Promise.resolve(secours(texte));
  }
  function secours(texte) {
    var t = document.createElement('textarea');
    t.value = texte;
    t.setAttribute('readonly', '');
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.appendChild(t);
    t.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    t.remove();
    return ok;
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-copier]') : null;
    if (b) {
      e.preventDefault();
      copier(b.dataset.copier).then(function (ok) {
        if (!ok) { window.prompt('', b.dataset.copier); return; }
        if (b._contenu === undefined) b._contenu = b.innerHTML;   // texte ou icône, remis après « Copié »
        b.textContent = b.dataset.copie || '✓';
        b.classList.add('copie');
        clearTimeout(b._minuteur);
        b._minuteur = setTimeout(function () { b.innerHTML = b._contenu; b.classList.remove('copie'); }, 1600);
      });
      return;
    }
    var f = e.target.closest ? e.target.closest('[data-fermer]') : null;
    if (f) {
      var cible = document.getElementById(f.dataset.fermer);
      if (cible) cible.hidden = true;
    }
  });
  var regles = document.getElementById('regles');
  function marquerRegles() {
    try {
      document.cookie = regles.dataset.cookie + '=1; path=/; max-age=34560000; samesite=lax' +
        (location.protocol === 'https:' ? '; secure' : '');
    } catch (e) { /* tant pis : la fenêtre reviendra */ }
  }
  function ouvrirRegles() {
    regles.hidden = false;
    document.body.classList.add('regles-ouvertes');
    var ok = regles.querySelector('[data-regles-ok]');
    if (ok) ok.focus();
  }
  function fermerRegles() {
    if (regles.hidden) return;
    regles.hidden = true;
    document.body.classList.remove('regles-ouvertes');
    marquerRegles();
  }
  if (regles) {
    if (regles.dataset.marquer) marquerRegles();
    if (!regles.hidden) {
      document.body.classList.add('regles-ouvertes');
      // le jeu donne le focus à son champ au démarrage : on le reprend ensuite
      setTimeout(function () { if (!regles.hidden) ouvrirRegles(); }, 0);
    }
    document.addEventListener('click', function (e) {
      if (!e.target.closest) return;
      if (e.target.closest('[data-regles]')) { e.preventDefault(); ouvrirRegles(); return; }
      if (e.target.closest('[data-regles-ok]') || e.target === regles) fermerRegles();
    });
    document.addEventListener('keydown', function (e) {
      if (!regles.hidden && e.key === 'Escape') { e.preventDefault(); fermerRegles(); }
    }, true);
    // tant qu'elle est ouverte, le focus reste dans la fenêtre (pas de saisie à l'aveugle derrière)
    document.addEventListener('focusin', function (e) {
      if (!regles.hidden && !regles.contains(e.target)) {
        var ok = regles.querySelector('[data-regles-ok]');
        if (ok) ok.focus();
      }
    });
  }
  // ?orga=1 (après la création) : le bandeau est affiché, le paramètre quitte la barre d'adresse
  var p = new URLSearchParams(location.search);
  if (p.has('orga')) {
    p.delete('orga');
    var q = p.toString().replace(/=(?=&|$)/g, '');   // paramètres sans valeur gardés tels quels
    try { history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash); } catch (e) { /* tant pis */ }
  }
})();

// Bouton « remonter en haut » (moteurs « noms » et « territoires ») ; molette sur toute la zone de la carte : jamais
// pour la page (sinon, au zoom minimal ou à côté du dessin, la colonne de gauche défilait).
(function () {
  var b = document.getElementById('haut-btn');
  if (b) {
    var maj = function () { b.hidden = window.scrollY < 300; };
    window.addEventListener('scroll', maj, { passive: true });
    window.addEventListener('resize', maj);
    b.addEventListener('click', function () {
      var doux = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: doux ? 'smooth' : 'auto' });
    });
    maj();
  }
  document.querySelectorAll('.zone-carte, .map-pane').forEach(function (z) {
    z.addEventListener('wheel', function (e) {
      if (window.matchMedia('(min-width: 821px)').matches) e.preventDefault();
    }, { passive: false });
  });
})();

// « Mes parties » (noyau/vues/parties.php) : chaque partie ouverte ici (joueur ou organisateur, pas la vue spectateur)
// est inscrite dans localStorage cartes_parties { u: chemin, j: jeu, t: titre, d: dernière ouverture (ms) }, commun à
// tous les jeux du site ; le bouton [data-mes-parties] les liste, la plus récemment ouverte d'abord.
(function () {
  var fen = document.getElementById('mes-parties');
  if (!fen) return;
  var CLE = 'cartes_parties', MAX = 60;
  var ici = location.pathname.replace(/\/+$/, '');
  function lire() {
    try { var l = JSON.parse(localStorage.getItem(CLE) || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; }
  }
  function ecrire(l) {
    try { localStorage.setItem(CLE, JSON.stringify(l.slice(0, MAX))); } catch (e) { /* stockage indisponible */ }
  }
  function titre() {
    var i = document.getElementById('game-title');
    if (i) return i.value.trim();
    var h = document.getElementById('titre');
    return h && !h.classList.contains('sans-titre') ? h.textContent.trim() : '';
  }
  function inscrire() {
    var l = lire().filter(function (p) { return p && p.u !== ici; });
    l.unshift({ u: ici, j: fen.dataset.jeu, t: titre(), d: Date.now() });
    ecrire(l);
  }
  inscrire();
  // titre changé, retour sur l'onglet : la fiche suit
  document.addEventListener('visibilitychange', function () { if (!document.hidden) inscrire(); });
  ['game-title', 'titre'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('blur', function () { setTimeout(inscrire, 300); });
  });

  var liste = document.getElementById('mes-parties-liste');
  function remplir() {
    liste.textContent = '';
    var l = lire().filter(function (p) { return p && typeof p.u === 'string'; }).sort(function (a, b) { return b.d - a.d; });
    if (l.length <= 1) {
      var v = document.createElement('li');
      v.className = 'parties-vide';
      v.textContent = fen.dataset.vide;
      liste.appendChild(v);
    }
    l.forEach(function (p) {
      var li = document.createElement('li');
      if (p.u === ici) li.className = 'parties-ici';
      var a = document.createElement('a');
      a.href = p.u;
      var j = document.createElement('span'); j.className = 'parties-jeu'; j.textContent = p.j || '';
      var t = document.createElement('span'); t.className = 'parties-nom'; t.textContent = p.t || fen.dataset.sansTitre;
      a.append(j, t);
      li.appendChild(a);
      if (p.u !== ici) {
        var x = document.createElement('button');
        x.type = 'button'; x.className = 'parties-oublier'; x.textContent = '×';
        x.title = fen.dataset.oublier; x.setAttribute('aria-label', fen.dataset.oublier + ' : ' + (p.t || fen.dataset.sansTitre));
        x.addEventListener('click', function () {
          ecrire(lire().filter(function (q) { return q.u !== p.u; }));
          remplir();
        });
        li.appendChild(x);
      }
      liste.appendChild(li);
    });
  }
  // menu déroulant sous le nom du jeu (en position fixe, gardé dans la fenêtre)
  var bouton = null;
  function placer() {
    var r = bouton.getBoundingClientRect(), g = (bouton.closest('.site-ligne') || bouton).getBoundingClientRect();
    var l = Math.min(400, window.innerWidth - 16);
    fen.style.width = l + 'px';
    fen.style.left = Math.max(8, Math.min(g.left - 8, window.innerWidth - l - 8)) + 'px';   // sous toute la ligne du site
    fen.style.top = (r.bottom + 6) + 'px';
    fen.style.maxHeight = Math.max(160, window.innerHeight - r.bottom - 18) + 'px';
  }
  function ouvrir(b) {
    bouton = b;
    inscrire();
    remplir();
    fen.hidden = false;
    placer();
    b.setAttribute('aria-expanded', 'true');
    var premier = liste.querySelector('li:not(.parties-ici) a') || fen.querySelector('.parties-nouvelle');
    if (premier) premier.focus();
  }
  function fermer(rendre) {
    if (fen.hidden) return;
    fen.hidden = true;
    if (bouton) { bouton.setAttribute('aria-expanded', 'false'); if (rendre) bouton.focus(); }
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    var b = e.target.closest('[data-mes-parties]');
    if (b) { e.preventDefault(); if (fen.hidden) ouvrir(b); else fermer(false); return; }
    if (!fen.hidden && !fen.contains(e.target)) fermer(false);
  });
  document.addEventListener('keydown', function (e) {
    if (!fen.hidden && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(true); }
  }, true);
  window.addEventListener('resize', function () { if (!fen.hidden) placer(); });
  window.addEventListener('scroll', function () { if (!fen.hidden) placer(); }, { passive: true });
})();

