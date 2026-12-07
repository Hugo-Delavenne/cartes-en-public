'use strict';
/*
 * Stations en commun : ce qui est propre au jeu dans la page d'une partie (le reste : commun/partie.js).
 * Deux réseaux (variante de la partie) : paris (data/gares.json) et marseille (data/gares-marseille.json).
 * Référentiel : noms (i, n, k, l : lignes, p : lieux, pl : lignes de chaque lieu, h : hors région, f : à venir),
 * lignes (id, n, m : mode, c : couleur, g : noms, f : à venir, nl : nom long).
 */
window.Partie.lancer(function (P) {
  var T = P.T, el = P.el, S = P.S;
  var RESEAU = P.CONFIG.variante || 'paris';
  var lignes = [];

  var MODES = RESEAU === 'marseille' ? ['metro', 'tram', 'train'] : ['metro', 'rer', 'train', 'tram', 'autres', 'gpe'];
  // Stations dont le nom commence par « Porte » mais qui n'ont rien à voir avec les portes de Paris : hors de la quête
  // Portes (elles restent des noms à trouver).
  var PORTES_HORS_PARIS = { 'Porte de Rungis': 1, "Porte de l'Essonne": 1 };
  var FAMILLES_PARIS = [
    { id: 'porte', test: function (n) { return /^Porte /.test(n.n) && !PORTES_HORS_PARIS[n.n]; } },
    { id: 'gare', test: function (n) { return /^Gare /.test(n.n); } },
    { id: 'mairie', test: function (n) { return /^Mairie /.test(n.n); } },
    { id: 'aero', test: function (n) { return /A[ée]roport|^Orly |^Terminal |^Parking P/.test(n.n); } },
    { id: 'hors', test: function (n) { return !!n.h; } },
    { id: 'futur', test: function (n) { return !!n.f; } }
  ];
  var FAMILLES_MARSEILLE = [
    { id: 'saint', test: function (n) { return /^Saint(e)?[- ]/.test(n.n); } },
    { id: 'hors', test: function (n) { return !!n.h; } },
    { id: 'futur', test: function (n) { return !!n.f; } }
  ];
  var FAMILLES = RESEAU === 'marseille' ? FAMILLES_MARSEILLE : FAMILLES_PARIS;
  var familles = [];

  function nomLigne(l) {
    if (l.nl) return l.nl;  // nom long fourni par les données (version marseillaise)
    if (l.m === 'metro') return T(l.f ? 'ligne.metro_futur' : 'ligne.metro', { n: l.n });
    if (l.m === 'rer' || l.m === 'train' || l.m === 'tram' || l.m === 'cable') return T('ligne.' + l.m, { n: l.n });
    if (l.m === 'funiculaire') return T('ligne.funiculaire');
    return l.n === 'CDG VAL' ? 'CDGVAL' : l.n;
  }

  function groupeLigne(l) {
    if (l.f) return 'gpe';
    if (l.m === 'val' || l.m === 'funiculaire' || l.m === 'cable') return 'autres';
    return l.m;
  }

  function badge(l) {
    var texte = l.m === 'funiculaire' ? 'Fun' : l.n === 'CDG VAL' ? 'CDGVAL' : l.n;
    var b = el('span', { classe: 'badge badge-' + l.m + (l.f ? ' badge-futur' : ''), title: nomLigne(l), texte: texte });
    b.style.backgroundColor = l.f ? 'transparent' : l.c;
    b.style.color = l.f ? l.c : P.contraste(l.c);
    b.style.borderColor = l.c;
    return b;
  }

  function badges(n) { return el('span', { classe: 'badges' }, n.l.map(function (i) { return badge(lignes[i]); })); }

  return {
    preparer: function (ref) {
      lignes = ref.lignes;
      familles = FAMILLES.map(function (f) {
        return { id: f.id, g: ref.noms.filter(f.test).map(function (n) { return n.i; }) };
      });
      this.compteurs = [
        { id: 'stations', total: ref.noms.length, valeur: function (actifs) { return actifs.size; } },
        { id: 'lignes', total: lignes.length, valeur: function () { return lignes.filter(function (l) { return P.complet(l.g); }).length; } }
      ];
    },

    messageOk: function (n) {
      var noms = n.l.map(function (i) { return nomLigne(lignes[i]); });
      return T('msg.ok', { nom: n.n }) + (noms.length ? ' — ' + noms.join(', ') : '') + (n.f ? T('msg.pas_ouverte') : '');
    },

    infos: badges,

    infobulle: function (n, b) { b.appendChild(badges(n)); },

    tris: {
      lignes: function (x, y) { return (y.n.l.length - x.n.l.length) || x.n.n.localeCompare(y.n.n, 'fr'); }
    },

    filtres: [
      { id: 'ligne',
        remplir: function (s) {
          s.appendChild(el('option', { value: '', texte: T('toutes_lignes') }));
          MODES.forEach(function (m) {
            var g = el('optgroup', { label: T('section.' + m) });
            lignes.forEach(function (l, i) {
              if (groupeLigne(l) === m) g.appendChild(el('option', { value: String(i), texte: nomLigne(l) }));
            });
            s.appendChild(g);
          });
        },
        garde: function (n, v) { return n.l.indexOf(Number(v)) >= 0; } }
    ],

    colonnes: ['noms', 'arrets'],
    statsNom: function (s, n) { s.arrets += n.l.length; },

    sections: MODES.concat(['famille']).map(function (m) { return { id: m }; }),

    /** Quêtes : une par ligne (la carte met les autres lignes en retrait et se cadre sur elle ; annonce épique, en
        option), plus des familles de noms (sans effet sur la carte : ce serait donner les réponses). */
    quetes: function () {
      var q = [];
      lignes.forEach(function (l) {
        q.push({ cle: 'l' + l.id, section: groupeLigne(l), titre: nomLigne(l), tous: l.g, couleur: l.c,
          marque: function () { return badge(l); }, focus: { ligne: l.id, ids: new Set(l.g) }, epique: T('epique.titre') });
      });
      familles.forEach(function (f) {
        q.push({ cle: 'f' + f.id, section: 'famille', titre: T('fam.' + f.id), detail: T('fam.' + f.id + '.d'), tous: f.g,
          focus: null, epique: null });
      });
      return q;
    },

    epique: 'option'
  };
});
