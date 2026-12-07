'use strict';
/*
 * SNCF en commun : ce qui est propre au jeu dans la page d'une partie (le reste : commun/partie.js).
 * Référentiel data/gares.json : noms (i, n, k, p : lieux [x, y, importance, département], l : lignes), lignes du réseau
 * ferré national, départements, régions, familles.
 */
window.Partie.lancer(function (P) {
  var T = P.T, el = P.el, S = P.S;
  var lignes = [], deps = [], regions = [], familles = [];
  var ephemere = null;   // Monte-Carlo Country Club : quête « Éphémère » (halte desservie seulement pendant le tournoi)

  /** Code d'une ligne du réseau ferré national, lisible : « 830 000 ». */
  function codeLigne(l) { return l.id.slice(0, 3) + ' ' + l.id.slice(3); }

  /** Régions traversées par une ligne, dans l'ordre. */
  function regionsLigne(l) { return l.rt.map(function (r) { return regions[r].n; }).join(' → '); }

  /** Nom d'une ligne sans indice : numéro et régions traversées (le nom complet donnerait ses gares extrêmes). */
  function nomLigne(l) { return T('ligne.nom', { code: codeLigne(l), regions: regionsLigne(l) }); }

  /** Titre d'une quête de ligne : ses deux bouts, chacun dévoilé quand sa gare est trouvée ; ligne remplie : son nom
      complet (officiel, ou fait de ses gares extrêmes). */
  function titreLigne(l) {
    if (P.complet(l.g)) return l.nl;
    var bout = function (id) { return S.actifs.has(id) ? S.nomParId.get(id).n : '???'; };
    return bout(l.a) + ' → ' + bout(l.b);
  }

  function badge(l) {
    var b = el('span', { classe: 'badge badge-ligne', title: nomLigne(l), texte: l.n });
    b.style.backgroundColor = l.c;
    b.style.color = P.contraste(l.c);
    b.style.borderColor = l.c;
    return b;
  }

  function badgeDep(code) { return el('span', { classe: 'badge badge-dep', texte: code }); }

  function nomDep(i) { return deps[i].n + ' (' + deps[i].c + ')'; }

  /** Départements (indices) des gares d'un nom. */
  function depsDuNom(n) {
    var v = [];
    n.p.forEach(function (p) { if (v.indexOf(p[3]) < 0) v.push(p[3]); });
    return v;
  }

  function garesTrouvees(actifs) {
    var n = 0;
    actifs.forEach(function (a, id) { n += S.nomParId.get(id).p.length; });
    return n;
  }

  return {
    preparer: function (ref) {
      lignes = ref.lignes;
      deps = ref.deps;
      regions = ref.regions;
      familles = ref.familles || [];
      ref.noms.forEach(function (n) { if (n.n === 'Monte-Carlo Country Club') ephemere = n.i; });
      var total = 0;
      ref.noms.forEach(function (n) { total += n.p.length; });
      this.compteurs = [
        { id: 'gares', total: total, valeur: garesTrouvees },
        { id: 'deps', total: deps.filter(function (d) { return d.g.length; }).length,
          valeur: function () { return deps.filter(function (d) { return P.complet(d.g); }).length; } },
        { id: 'lignes', total: lignes.length, valeur: function () { return lignes.filter(function (l) { return P.complet(l.g); }).length; } }
      ];
    },

    messageOk: function (n) {
      return T('msg.ok', { nom: n.n }) + ' — ' + (n.p.length > 1 ? T('msg.gares', { n: n.p.length }) : '')
        + depsDuNom(n).map(nomDep).join(', ');
    },

    infos: function (n) {
      return el('span', { classe: 'badges' }, [el('span', { classe: 'dep', texte: depsDuNom(n).map(nomDep).join(', ') })]
        .concat(n.l.map(function (i) { return badge(lignes[i]); })));
    },

    infobulle: function (n, b) {
      b.appendChild(el('span', { classe: 'petit', texte: depsDuNom(n).map(nomDep).join(', ') }));
      if (n.l.length) b.appendChild(el('span', { classe: 'badges' }, n.l.map(function (i) { return badge(lignes[i]); })));
    },

    tris: {
      lignes: function (x, y) { return (y.n.l.length - x.n.l.length) || x.n.n.localeCompare(y.n.n, 'fr'); }
    },

    filtres: [
      { id: 'zone',  // '' (tout), 'rN' (région N) ou 'dN' (département N)
        remplir: function (s) {
          s.appendChild(el('option', { value: '', texte: T('toute_france') }));
          regions.forEach(function (r, ri) {
            if (!r.g.length) return;
            var g = el('optgroup', { label: r.n });
            g.appendChild(el('option', { value: 'r' + ri, texte: T('toute_region', { region: r.n }) }));
            deps.forEach(function (d, di) {
              if (d.r === ri && d.g.length) g.appendChild(el('option', { value: 'd' + di, texte: nomDep(di) }));
            });
            s.appendChild(g);
          });
        },
        garde: function (n, zone) {
          var i = Number(zone.slice(1));
          return n.p.some(function (p) { return zone[0] === 'd' ? p[3] === i : deps[p[3]].r === i; });
        } },
      { id: 'ligne',
        remplir: function (s) {
          s.appendChild(el('option', { value: '', texte: T('toutes_lignes') }));
          regions.forEach(function (r, ri) {
            var g = el('optgroup', { label: r.n });
            lignes.forEach(function (l, i) {
              if (l.r === ri) g.appendChild(el('option', { value: String(i), texte: nomLigne(l) }));
            });
            if (g.children.length) s.appendChild(g);
          });
          s.hidden = !lignes.length;
        },
        garde: function (n, v) { return n.l.indexOf(Number(v)) >= 0; } }
    ],

    colonnes: ['gares', 'deps'],
    statsNom: function (s, n) {
      s.gares += n.p.length;
      if (!s.d) s.d = new Set();
      n.p.forEach(function (x) { s.d.add(x[3]); });
    },
    statsFin: function (s) { s.deps = s.d ? s.d.size : 0; },

    sections: [{ id: 'region' }, { id: 'dep', replie: true }, { id: 'ligne', replie: true }, { id: 'famille' }],

    /** Quêtes : régions, départements, lignes du réseau ferré national, familles de noms. Région, département, ligne :
        la carte ne garde que leurs gares (la ligne en couleur, le département ou la région entourés) ; familles : non. */
    quetes: function () {
      var q = [];
      regions.forEach(function (r, i) {
        if (r.g.length) q.push({ cle: 'r' + r.c, section: 'region', titre: r.n, region: i, tous: r.g,
          focus: { region: i, ids: new Set(r.g) }, epique: T('epique.region') });
      });
      // départements classés par numéro (2A et 2B entre 19 et 21, outre-mer à la fin)
      var rang = function (c) { return c === '2A' ? 20.1 : c === '2B' ? 20.2 : Number(c); };
      deps.map(function (d, i) { return i; }).sort(function (x, y) { return rang(deps[x].c) - rang(deps[y].c); }).forEach(function (i) {
        var d = deps[i];
        if (d.g.length) q.push({ cle: 'd' + d.c, section: 'dep', titre: nomDep(i), court: d.n, region: d.r, tous: d.g,
          marque: function () { return badgeDep(d.c); }, focus: { dep: i, ids: new Set(d.g) }, epique: T('epique.dep') });
      });
      lignes.forEach(function (l, i) {
        q.push({ cle: 'l' + l.id, section: 'ligne', titre: titreLigne(l), sous: regionsLigne(l),
          detail: T('ligne.detail', { code: codeLigne(l) }) + (P.complet(l.g) && !l.o ? T('ligne.derivee') : ''),
          region: l.r, tous: l.g, couleur: l.c, marque: function () { return badge(l); },
          focus: { ligne: i, ids: new Set(l.g) }, epique: T('epique.ligne') });
      });
      familles.forEach(function (f) {
        q.push({ cle: 'f' + f.id, section: 'famille', titre: T('fam.' + f.id), detail: T('fam.' + f.id + '.d'), tous: f.g,
          focus: null, epique: T('epique.famille') });
      });
      // le nom de la gare n'est donné qu'à la fin, en sous-titre de l'annonce
      if (ephemere !== null) {
        q.push({ cle: 'fephemere', section: 'famille', titre: T('fam.ephemere'), detail: T('fam.ephemere.d'),
          tous: [ephemere], focus: null, epique: T('epique.ephemere'), epiqueSous: 'Monte Carlo Country Club' });
      }
      return q;
    },

    filtreQuetes: {
      remplir: function (s) {
        s.appendChild(el('option', { value: '', texte: T('quetes.toutes_regions') }));
        regions.forEach(function (r, i) {
          if (r.g.length) s.appendChild(el('option', { value: String(i), texte: r.n }));
        });
      },
      garde: function (x, v) { return x.section === 'famille' || x.region === Number(v); },
      deplier: ['dep', 'ligne']
    },

    epique: 'toujours'
  };
});
