'use strict';
/*
 * Restaurants en commun : ce qui est propre au jeu dans la page d'une partie (le reste : commun/partie.js).
 * Référentiel data/restaurants.json (outils/build.py) : noms (i, n, k : clés de saisie, p : lieux [x, y,
 * arrondissement, type, cuisines?]), arrondissements, types, cuisines, familles (g : noms), chaînes.
 */
window.Partie.lancer(function (P) {
  var T = P.T, el = P.el, S = P.S;
  var TYPES = ['restaurant', 'fast_food', 'cafe', 'bar', 'boulangerie', 'patisserie', 'glacier', 'chocolatier'];
  var arrs = [], types = [], cuisines = [], familles = [], chaines = [], grandes = [], adresses = [];
  var estChaine = new Set(), familleDe = new Map();   // id de nom → indices de ses familles

  /** Après normaliser() (commun/partie.js) : « & » = « et », tout ce qui n'est ni lettre ni chiffre est ignoré ;
      mêmes règles que nettoyer() dans outils/build.py. */
  function cle(k) {
    return k.replace(/&/g, ' et ').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
  }

  /** Clé sans l'article du début : « le comptoir » → « comptoir ». */
  function sansArticle(k) { return k.replace(/^(le|la|les|l) (?=.)/, ''); }

  /** Texte traduit, avec une forme générale si la forme propre au nombre manque (« arr.2 », sinon « arr.n »). */
  function T2(k, n) { var s = T(k + '.' + n, { n: n }); return s === k + '.' + n ? T(k + '.n', { n: n }) : s; }
  function arrCourt(i) { return T2('arr', arrs[i].c); }
  function arrLong(i) { return T2('arr.long', arrs[i].c); }

  function uniques(n, j) {
    var v = [];
    n.p.forEach(function (p) { if (v.indexOf(p[j]) < 0) v.push(p[j]); });
    return v.sort(function (a, b) { return a - b; });
  }

  /** « Bar, Café · 11e, 12e » ; au-delà de quatre arrondissements : leur nombre. */
  function resume(n) {
    var a = uniques(n, 2), t = uniques(n, 3);
    var ta = a.length > 4 ? T('arrs', { n: a.length }) : a.map(arrCourt).join(', ');
    return t.map(function (x) { return T('type.' + TYPES[x]); }).join(', ') + ' · ' + ta;
  }

  return {
    preparer: function (ref) {
      arrs = ref.arrs;
      types = ref.types;
      cuisines = ref.cuisines;
      familles = ref.familles;
      chaines = ref.chaines;
      grandes = ref.grandes;
      adresses = ref.quetes || [];   // quêtes faites à la main : bouillons, étoilés Michelin (outils/build.py)
      chaines.forEach(function (i) { estChaine.add(i); });
      familles.forEach(function (f, k) {
        f.g.forEach(function (i) { if (!familleDe.has(i)) familleDe.set(i, []); familleDe.get(i).push(k); });
      });
      var total = 0;
      ref.noms.forEach(function (n) { total += n.p.length; });
      this.compteurs = [
        { id: 'lieux', total: total, valeur: function (actifs) {
          var v = 0;
          actifs.forEach(function (a, id) { v += S.nomParId.get(id).p.length; });
          return v;
        } },
        { id: 'noms', total: ref.noms.length, valeur: function (actifs) { return actifs.size; } },
        { id: 'chaines', total: chaines.length, valeur: function (actifs) {
          var v = 0;
          actifs.forEach(function (a, id) { if (estChaine.has(id)) v++; });
          return v;
        } }
      ];
    },

    chercher: function (k) {
      var c = cle(k);
      var id = S.cles.get(c);
      return id !== undefined ? id : S.cles.get(sansArticle(c));
    },

    messageOk: function (n) {
      return T('msg.ok', { nom: n.n }) + ' — ' + (n.p.length > 1 ? T('msg.lieux', { n: P.nombre(n.p.length) }) + ' : ' : '')
        + resume(n);
    },

    infos: function (n) {
      return el('span', { classe: 'badges' }, [
        n.p.length > 1 ? el('span', { classe: 'altitude', texte: T('lieux', { n: P.nombre(n.p.length) }) }) : null,
        el('span', { classe: 'dep', texte: resume(n) })
      ]);
    },

    infobulle: function (n, b) {
      b.appendChild(el('span', { classe: 'petit', texte: (n.p.length > 1 ? T('lieux', { n: P.nombre(n.p.length) }) + ' · ' : '') + resume(n) }));
    },

    tris: {
      lieux: function (x, y) { return (y.n.p.length - x.n.p.length) || x.n.n.localeCompare(y.n.n, 'fr'); }
    },

    filtres: [
      { id: 'arr',
        remplir: function (s) {
          s.appendChild(el('option', { value: '', texte: T('partout') }));
          arrs.forEach(function (a, i) { s.appendChild(el('option', { value: String(i), texte: arrLong(i) })); });
        },
        garde: function (n, v) { var i = Number(v); return n.p.some(function (p) { return p[2] === i; }); } },
      { id: 'type',
        remplir: function (s) {
          s.appendChild(el('option', { value: '', texte: T('tous_types') }));
          TYPES.forEach(function (t, i) { s.appendChild(el('option', { value: String(i), texte: T('types.' + t) })); });
        },
        garde: function (n, v) { var i = Number(v); return n.p.some(function (p) { return p[3] === i; }); } }
    ],

    colonnes: ['noms', 'lieux'],
    statsNom: function (s, n) {   // s.noms est déjà compté par commun/partie.js
      s.lieux += n.p.length;
    },

    sections: [{ id: 'chaine' }, { id: 'adresses' }, { id: 'arr' }, { id: 'type' }, { id: 'cuisine' }, { id: 'famille' }],

    /** Quêtes : chaînes et adresses (bouillons, étoilés Michelin) ; la carte ne bouge pas. */
    quetes: function () {
      return adresses.map(function (q) {
        return { cle: q.id, section: 'adresses', titre: T('adr.' + q.id),
          detail: T(q.id.indexOf('michelin') === 0 ? 'adr.michelin.d' : 'adr.' + q.id + '.d'), tous: q.g, focus: null,
          epique: T('epique.adresses') };
      }).concat([
        { cle: 'grandes', section: 'chaine', titre: T('chaine.grandes'), detail: T('chaine.grandes.d', { n: grandes.length }),
          tous: grandes, focus: null, epique: T('epique.chaine') },
        { cle: 'chaines', section: 'chaine', titre: T('chaine.toutes'), detail: T('chaine.toutes.d'), tous: chaines,
          focus: null, epique: T('epique.chaine') }
      ]);
    },

    /** Palmarès des joueurs (5 premiers) : lieux trouvés par arrondissement, type et cuisine (celle du lieu dans
        OpenStreetMap), noms trouvés par famille. */
    palmares: {
      categories: function () {
        var c = [];
        arrs.forEach(function (a, i) {
          c.push({ cle: 'a' + i, section: 'arr', titre: arrLong(i), detail: T('arr.p'), unite: 'pts.lieux' });
        });
        types.forEach(function (t, i) {
          c.push({ cle: 't' + i, section: 'type', titre: T('types.' + t.id), detail: T('type.p'), unite: 'pts.lieux' });
        });
        cuisines.forEach(function (x, i) {
          c.push({ cle: 'c' + i, section: 'cuisine', titre: T('cuisine.' + x.id), detail: T('cuisine.p'), unite: 'pts.lieux' });
        });
        familles.forEach(function (f, i) {
          c.push({ cle: 'f' + i, section: 'famille', titre: T('fam.' + f.id), sous: T('fam.' + f.id + '.s'), unite: 'pts.noms' });
        });
        return c;
      },
      compter: function (n, ajouter) {
        n.p.forEach(function (p) {
          ajouter('a' + p[2], 1);
          ajouter('t' + p[3], 1);
          if (p[4]) p[4].forEach(function (c) { ajouter('c' + c, 1); });
        });
        (familleDe.get(n.i) || []).forEach(function (f) { ajouter('f' + f, 1); });
      }
    },

    epique: 'toujours'
  };
});
