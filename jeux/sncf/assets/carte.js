'use strict';
/*
 * SNCF en commun : dessin de la carte dans un <canvas>, zoom et déplacement.
 *
 * Coordonnées : unités de la carte du site des communes (≈ 1,365 km) multipliées par carte.echelle, en entiers,
 * y vers le bas (voir outils/build.py). Fond (départements, régions, côtes) et voies sont des Path2D en coordonnées
 * de carte, dessinés avec une transformation ; les gares et les noms sont dessinés en pixels.
 */
(function () {
  // Couleurs : thème clair et thème sombre (suivent le réglage du système). Mêmes tons que le site des communes.
  var CLAIR = {
    mer: '#e1e8ef', terre: '#f6f8fa', terreFocus: '#ffffff', limDep: '#cfd6de', limReg: '#a9b4c1',
    cote: '#9eb0c3', voie: '#8a95a2', lisere: '#ffffff',
    gareVide: '#ffffff', gareBord: '#6b7785', anneauGare: '#ffffff', ombreGare: 'rgba(23,33,44,0.5)', cerne: '#17212c',
    texte: '#17212c', halo: 'rgba(255,255,255,0.92)', echelle: '#3d4855'
  };
  var SOMBRE = {
    mer: '#0b1117', terre: '#18202a', terreFocus: '#202a36', limDep: '#2b3542', limReg: '#465365',
    cote: '#3b4d61', voie: '#6f7c8b', lisere: '#18202a',
    gareVide: '#2a3441', gareBord: '#9aa6b4', anneauGare: '#e6ebf1', ombreGare: 'rgba(0,0,0,0.7)', cerne: '#e6ebf1',
    texte: '#e6ebf1', halo: 'rgba(15,21,28,0.9)', echelle: '#c3ccd6'
  };
  var C = CLAIR;
  var MQ_SOMBRE = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var ZOOM_MAX = 64;
  var ZOOM_NOMS = 2.4;      // à partir de ce zoom, les noms des gares trouvées s'écrivent
  var ZOOM_DETAIL = 3;      // voies détaillées
  var RAYON_VIDE = [0, 1.35, 1.75, 2.2];  // gare pas trouvée, selon son importance (segment DRG : C, B, A)
  var RAYON_TROUVE = [0, 3.2, 3.7, 4.3];

  /** Arc en deltas [x0, y0, dx1, dy1, …] → points, multipliés par k. */
  function arc(a, k) {
    var x = a[0], y = a[1], pts = [[x * k, y * k]];
    for (var i = 2; i < a.length; i += 2) {
      x += a[i]; y += a[i + 1];
      pts.push([x * k, y * k]);
    }
    return pts;
  }

  function polyligne(chemin, pts, fermer) {
    if (!pts.length) return;
    chemin.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) chemin.lineTo(pts[i][0], pts[i][1]);
    if (fermer) chemin.closePath();
  }

  /** Anneau d'arcs (indices, ~i = arc parcouru à l'envers) → points. */
  function anneau(arcs, idx) {
    var pts = [];
    idx.forEach(function (i) {
      var seg = i >= 0 ? arcs[i] : arcs[~i].slice().reverse();
      pts = pts.concat(pts.length ? seg.slice(1) : seg);
    });
    return pts;
  }

  function Carte(canvas, carte, gares) {
    var self = this;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.E = carte.echelle;
    this.km = carte.km;
    this.cadre = carte.cadre;
    this.version = carte.version || '';
    this.noms = gares.noms;
    this.lignes = gares.lignes;
    this.deps = gares.deps;
    this.trouves = new Map();      // id du nom -> couleur
    this.surbrillance = new Set(); // ids entourés
    this.arrivees = new Map();     // id -> { t0, c } : nom qui vient d'être trouvé (animation)
    this.focus = null;             // quête ouverte (voir focaliser)
    this.onSurvol = null;          // function (id ou null, x, y)
    this.onClic = null;            // function (id)

    // fond : départements (remplissage, contour d'une quête) et limites typées
    var f = carte.fond;
    var arcs = f.a.map(function (a) { return arc(a, 1); });
    this.limites = [new Path2D(), new Path2D(), new Path2D()];  // départements, régions, côtes et frontières
    arcs.forEach(function (pts, i) { polyligne(self.limites[f.t[i]], pts, false); });
    this.depChemin = new Map();
    f.d.forEach(function (d) {
      var p = new Path2D();
      d.r.forEach(function (r) { polyligne(p, anneau(arcs, r), true); });
      self.depChemin.set(d.c, p);
    });
    this.depRegion = this.deps.map(function (d) { return d.r; });

    // voies : tous les tracés (deux niveaux de détail), et chaque ligne des quêtes à part
    this.voies = [new Path2D(), new Path2D()];
    this.voieLigne = new Map();
    var indexLigne = new Map(this.lignes.map(function (l, i) { return [l.id, i]; }));
    Object.keys(carte.traits).forEach(function (code) {
      var t = carte.traits[code], i = indexLigne.get(code);
      var propre = i !== undefined ? [new Path2D(), new Path2D()] : null;
      [0, 1].forEach(function (k) {
        t[k].forEach(function (a) {
          var pts = arc(a, 1);
          polyligne(self.voies[k], pts, false);
          if (propre) polyligne(propre[k], pts, false);
        });
      });
      if (propre) self.voieLigne.set(i, propre);
    });

    // lieux : une entrée par gare (un nom peut avoir plusieurs gares)
    this.lieux = [];
    this.noms.forEach(function (n) {
      n.p.forEach(function (p, k) {
        self.lieux.push({ id: n.i, nom: n.n, x: p[0], y: p[1], poids: p[2] || 1, dep: p[3],
          lg: n.pl ? n.pl[k] : n.l });
      });
    });
    this.lieuxParId = new Map();
    this.lieux.forEach(function (l) {
      if (!self.lieuxParId.has(l.id)) self.lieuxParId.set(l.id, []);
      self.lieuxParId.get(l.id).push(l);
    });

    this.m = 1; this.tx = 0; this.ty = 0; this.m0 = 1;
    this.w = 0; this.h = 0; this.dpr = 1;
    this._enAttente = false;
    this._rapide = false;
    this._finGeste = null;
    this._dimensionner();
    this.vueEnsemble(false);
    this._gestes();
    if (MQ_SOMBRE) {
      var changer = function () { self.demander(); };
      if (MQ_SOMBRE.addEventListener) MQ_SOMBRE.addEventListener('change', changer);
      else if (MQ_SOMBRE.addListener) MQ_SOMBRE.addListener(changer);
    }
    if (window.ResizeObserver) {
      new ResizeObserver(function () { self._dimensionner(true); }).observe(canvas.parentElement);
    } else {
      window.addEventListener('resize', function () { self._dimensionner(true); });
    }
  }

  Carte.prototype._dimensionner = function (garderCentre) {
    var r = this.canvas.parentElement.getBoundingClientRect();
    var w = Math.max(50, Math.round(r.width)), h = Math.max(50, Math.round(r.height));
    var cx = (this.w / 2 - this.tx) / this.m, cy = (this.h / 2 - this.ty) / this.m;
    var auZoomInitial = Math.abs(this.m / this.m0 - 1) < 1e-6;
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.w = w; this.h = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this._calculerM0();
    if (garderCentre) {
      if (auZoomInitial) { this.vueEnsemble(false); return; }
      this.tx = w / 2 - cx * this.m;
      this.ty = h / 2 - cy * this.m;
      this._borner();
    }
    this.demander();
  };

  Carte.prototype._calculerM0 = function () {
    var c = this.cadre, marge = 0.03;
    var lw = (c[2] - c[0]) * (1 + 2 * marge), lh = (c[3] - c[1]) * (1 + 2 * marge);
    this.m0 = Math.min(this.w / lw, this.h / lh);
  };

  Carte.prototype.vueEnsemble = function (anime) {
    var c = this.cadre;
    var m = this.m0;
    var tx = this.w / 2 - (c[0] + c[2]) / 2 * m, ty = this.h / 2 - (c[1] + c[3]) / 2 * m;
    this._allerA(m, tx, ty, anime);
  };

  Carte.prototype.zoom = function () { return this.m / this.m0; };

  Carte.prototype._allerA = function (m, tx, ty, anime) {
    var self = this;
    if (!anime) {
      this.m = m; this.tx = tx; this.ty = ty;
      this._borner();
      this.demander();
      return;
    }
    var b = this._bornes(m, tx, ty);
    tx = b[0]; ty = b[1];
    var d = { m: this.m, tx: this.tx, ty: this.ty }, t0 = performance.now(), duree = 420;
    if (reduit()) { this._allerA(m, tx, ty, false); return; }
    function pas(t) {
      var u = Math.min(1, (t - t0) / duree);
      var v = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      // interpolation en échelle logarithmique pour le zoom ; le point au centre se déplace linéairement
      var mm = Math.exp(Math.log(d.m) + (Math.log(m) - Math.log(d.m)) * v);
      var c0x = (self.w / 2 - d.tx) / d.m, c0y = (self.h / 2 - d.ty) / d.m;
      var c1x = (self.w / 2 - tx) / m, c1y = (self.h / 2 - ty) / m;
      var cx = c0x + (c1x - c0x) * v, cy = c0y + (c1y - c0y) * v;
      self.m = mm; self.tx = self.w / 2 - cx * mm; self.ty = self.h / 2 - cy * mm;
      self._dessinerMaintenant(u < 1);
      if (u < 1) requestAnimationFrame(pas); else { self._borner(); self.demander(); }
    }
    requestAnimationFrame(pas);
  };

  /** La caméra reste sur la carte : le centre de la vue ne peut pas s'éloigner du cadre au point d'en montrer le
      bord à l'intérieur de l'écran ; si la vue est plus grande que le cadre, elle est centrée. */
  Carte.prototype._bornes = function (m, tx, ty) {
    var c = this.cadre, mg = 0.03;
    var lx = (c[2] - c[0]) * mg, ly = (c[3] - c[1]) * mg;
    var x0 = c[0] - lx, x1 = c[2] + lx, y0 = c[1] - ly, y1 = c[3] + ly;
    var vw = this.w / m, vh = this.h / m;
    var cx = (this.w / 2 - tx) / m, cy = (this.h / 2 - ty) / m;
    cx = vw >= x1 - x0 ? (x0 + x1) / 2 : Math.max(x0 + vw / 2, Math.min(x1 - vw / 2, cx));
    cy = vh >= y1 - y0 ? (y0 + y1) / 2 : Math.max(y0 + vh / 2, Math.min(y1 - vh / 2, cy));
    return [this.w / 2 - cx * m, this.h / 2 - cy * m];
  };

  Carte.prototype._borner = function () {
    var b = this._bornes(this.m, this.tx, this.ty);
    this.tx = b[0];
    this.ty = b[1];
  };

  Carte.prototype.zoomerAutour = function (px, py, f, anime) {
    var m = Math.max(this.m0, Math.min(this.m0 * ZOOM_MAX, this.m * f));
    var g = m / this.m;
    this._allerA(m, px - (px - this.tx) * g, py - (py - this.ty) * g, anime);
  };

  Carte.prototype.zoomer = function (f) { this.zoomerAutour(this.w / 2, this.h / 2, f, true); };

  Carte.prototype.ecran = function (x, y) { return [x * this.m + this.tx, y * this.m + this.ty]; };

  /** Quête ouverte : l'endroit en fait-il partie ? (une gare homonyme loin de la ligne ou du département, non) */
  Carte.prototype.dansFocus = function (l) {
    var f = this.focus;
    if (!f) return true;
    if (!f.ids.has(l.id)) return false;
    if (f.ligne !== undefined) return !l.lg || l.lg.indexOf(f.ligne) >= 0;
    if (f.dep !== undefined) return l.dep === f.dep;
    if (f.region !== undefined) return this.depRegion[l.dep] === f.region;
    return true;
  };

  /** Gares d'un nom ; quête ouverte : seulement celles de la quête (toutes si aucune n'en fait partie). */
  Carte.prototype.lieuxDe = function (id) {
    var tous = this.lieuxParId.get(id) || [], self = this;
    if (!this.focus) return tous;
    var dedans = tous.filter(function (l) { return self.dansFocus(l); });
    return dedans.length ? dedans : tous;
  };

  /** Centre la carte sur un nom (sa gare la plus importante) s'il n'est pas nettement dans le cadre. Assez loin
      dans la vue d'ensemble, la carte zoome un peu pour qu'on voie où est la gare. */
  Carte.prototype.centrerSur = function (id, toujours) {
    var l = this.lieuxDe(id);
    if (!l.length) return;
    var self = this, mx = this.w * 0.1, my = this.h * 0.1;
    var dedans = l.some(function (p) {
      var s = self.ecran(p.x, p.y);
      return s[0] > mx && s[0] < self.w - mx && s[1] > my && s[1] < self.h - my;
    });
    if (dedans && !toujours) return;
    var best = l.slice().sort(function (a, b) { return b.poids - a.poids; })[0];
    var m = toujours ? Math.max(this.m, this.m0 * 3) : this.m;
    this._allerA(m, this.w / 2 - best.x * m, this.h / 2 - best.y * m, true);
  };

  var DUREE_ARRIVEE = 3000;
  function reduit() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }

  /** Un nom vient d'être trouvé : la pastille surgit, des ondes partent et le nom s'affiche un moment. */
  Carte.prototype.onde = function (id, couleur) {
    var self = this;
    if (!this.lieuxParId.has(id)) return;
    var vide = this.arrivees.size === 0;
    this.arrivees.set(id, { t0: performance.now(), c: couleur });
    if (!vide) return;
    var anim = function () {
      var t = performance.now();
      self.arrivees.forEach(function (a, k) { if (t - a.t0 > DUREE_ARRIVEE) self.arrivees.delete(k); });
      self._dessinerMaintenant(self._rapide);
      if (self.arrivees.size) requestAnimationFrame(anim);
    };
    requestAnimationFrame(anim);
  };

  /** Agrandissement de la pastille pendant l'arrivée : surgit avec un rebond (0 → 1). */
  function surgir(u) {
    if (u >= 1) return 1;
    if (u <= 0) return 0;
    var c = 2.4, v = u - 1;
    return Math.max(0, 1 + (c + 1) * v * v * v + c * v * v);
  }

  Carte.prototype.demander = function (rapide) {
    var self = this;
    this._rapide = !!rapide;
    if (this._enAttente) return;
    this._enAttente = true;
    requestAnimationFrame(function () {
      self._enAttente = false;
      self._dessinerMaintenant(self._rapide);
    });
  };

  /* ------------------------------------------------------------------ dessin */

  Carte.prototype._dessinerMaintenant = function (rapide) {
    C = MQ_SOMBRE && MQ_SOMBRE.matches ? SOMBRE : CLAIR;
    // Dézoomée, la carte ne peut pas bouger : un glissement vertical au doigt fait défiler la page.
    var geste = this.m <= this.m0 * 1.001 ? 'pan-y' : 'none';
    if (this._geste !== geste) { this._geste = geste; this.canvas.style.touchAction = geste; }
    var ctx = this.ctx, d = this.dpr, m = this.m, z = this.zoom(), self = this;
    var s = Math.min(2.4, Math.pow(Math.max(z, 1), 0.33)); // épaisseurs : croissent moins vite que le zoom
    var px = 1 / m;
    var focus = this.focus;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.fillStyle = C.mer;
    ctx.fillRect(0, 0, this.w, this.h);

    ctx.setTransform(d * m, 0, 0, d * m, d * this.tx, d * this.ty);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.fillStyle = C.terre;
    this.depChemin.forEach(function (p) { ctx.fill(p, 'evenodd'); });

    // départements de la quête ouverte : fond plus clair
    var depsFocus = [];
    if (focus && (focus.dep !== undefined || focus.region !== undefined)) {
      this.deps.forEach(function (dp, i) {
        if (i === focus.dep || (focus.region !== undefined && dp.r === focus.region)) depsFocus.push(dp.c);
      });
      ctx.fillStyle = C.terreFocus;
      depsFocus.forEach(function (c) { var p = self.depChemin.get(c); if (p) ctx.fill(p, 'evenodd'); });
    }

    ctx.strokeStyle = C.limDep;
    ctx.lineWidth = 0.9 * s * px;
    ctx.stroke(this.limites[0]);
    ctx.strokeStyle = C.limReg;
    ctx.lineWidth = 1.3 * s * px;
    ctx.stroke(this.limites[1]);
    ctx.strokeStyle = C.cote;
    ctx.lineWidth = 1.0 * s * px;
    ctx.stroke(this.limites[2]);

    // voies
    var lod = z >= ZOOM_DETAIL ? 1 : 0;
    if (focus) ctx.globalAlpha = 0.35;
    ctx.strokeStyle = C.voie;
    ctx.lineWidth = 0.9 * s * px;
    ctx.stroke(this.voies[lod]);
    ctx.globalAlpha = 1;
    if (focus && focus.ligne !== undefined) {
      var vl = this.voieLigne.get(focus.ligne);
      if (vl) {
        ctx.strokeStyle = C.lisere;
        ctx.lineWidth = 4.2 * s * px;
        ctx.stroke(vl[lod]);
        ctx.strokeStyle = this.lignes[focus.ligne].c;
        ctx.lineWidth = 2.6 * s * px;
        ctx.stroke(vl[lod]);
      }
    }
    // contour des départements de la quête ouverte
    if (depsFocus.length) {
      ctx.strokeStyle = C.cerne;
      ctx.lineWidth = 1.8 * px;
      depsFocus.forEach(function (c) { var p = self.depChemin.get(c); if (p) ctx.stroke(p); });
    }

    ctx.setTransform(d, 0, 0, d, 0, 0);

    // gares
    var trouves = this.trouves, w = this.w, h = this.h, marge = 30;
    var visibles = [];
    for (var i = 0; i < this.lieux.length; i++) {
      var l = this.lieux[i];
      var x = l.x * m + this.tx, y = l.y * m + this.ty;
      if (x < -marge || x > w + marge || y < -marge || y > h + marge) continue;
      if (focus && !this.dansFocus(l)) continue;  // quête ouverte : seulement ses gares
      visibles.push([l, x, y]);
    }
    // points des gares pas trouvées : plus petits quand toute la France tient dans un petit écran
    var sv = Math.min(s, 1.9) * Math.max(0.55, Math.min(1, this.m0 * this.E / 1.1));
    ctx.fillStyle = C.gareVide;
    ctx.strokeStyle = C.gareBord;
    ctx.lineWidth = 0.75 * Math.min(s, 1.5);
    // un seul chemin par taille de point : beaucoup plus rapide que 2 400 tracés séparés
    [1, 2, 3].forEach(function (poids) {
      var r = RAYON_VIDE[poids] * sv;
      ctx.beginPath();
      visibles.forEach(function (v) {
        if (v[0].poids !== poids || trouves.has(v[0].id)) return;
        ctx.moveTo(v[1] + r, v[2]);
        ctx.arc(v[1], v[2], r, 0, 2 * Math.PI);
      });
      ctx.fill();
      ctx.stroke();
    });
    var trouvesVus = visibles.filter(function (v) { return trouves.has(v[0].id); });
    var t = performance.now(), arrivees = this.arrivees, calme = reduit();
    var echelle = function (id) {
      var a = arrivees.get(id);
      return a && !calme ? surgir((t - a.t0) / 650) : 1;
    };
    var st = Math.min(s, 1.7);
    // les noms qui arrivent sont dessinés en dernier, par-dessus les autres
    trouvesVus.sort(function (a, b) { return (arrivees.has(a[0].id) ? 1 : 0) - (arrivees.has(b[0].id) ? 1 : 0); });
    trouvesVus.forEach(function (v) {
      var r = RAYON_TROUVE[v[0].poids] * st * echelle(v[0].id);
      if (r <= 0) return;
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = trouves.get(v[0].id);
      ctx.beginPath();
      ctx.arc(v[1], v[2], r * 2.1, 0, 2 * Math.PI);
      ctx.fill();
      ctx.globalAlpha = 1;
    });
    trouvesVus.forEach(function (v) {
      var r = RAYON_TROUVE[v[0].poids] * st * echelle(v[0].id);
      if (r <= 0.5 * st) return;
      ctx.beginPath();
      ctx.arc(v[1], v[2], r + 1.2 * st, 0, 2 * Math.PI);
      ctx.fillStyle = C.ombreGare;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(v[1], v[2], r + 0.7 * st, 0, 2 * Math.PI);
      ctx.fillStyle = C.anneauGare;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(v[1], v[2], r - 0.5 * st, 0, 2 * Math.PI);
      ctx.fillStyle = trouves.get(v[0].id);
      ctx.fill();
    });

    // gares entourées (survol de la liste, quête dépliée…)
    if (this.surbrillance.size) {
      ctx.strokeStyle = C.cerne;
      ctx.lineWidth = 2;
      this.surbrillance.forEach(function (id) {
        self.lieuxDe(id).forEach(function (l) {
          var p = self.ecran(l.x, l.y);
          ctx.beginPath();
          ctx.arc(p[0], p[1], 9 + 2 * st, 0, 2 * Math.PI);
          ctx.stroke();
        });
      });
    }

    // arrivées : éclair, ondes, puis le nom dans une étiquette à la couleur du joueur
    if (arrivees.size) this._arrivees(t, st, calme);

    if (!rapide && z >= ZOOM_NOMS) {
      this._etiquettes(trouvesVus.filter(function (v) { return !arrivees.has(v[0].id); }), st);
    }
    this._barreEchelle();
  };

  /** Barre d'échelle en bas à gauche (longueur ronde : 1, 2 ou 5 × 10^n km). */
  Carte.prototype._barreEchelle = function () {
    var ctx = this.ctx, kmParPx = this.km / this.E / this.m;
    var maxi = 110 * kmParPx, p10 = Math.pow(10, Math.floor(Math.log(maxi) / Math.LN10));
    var L = [5, 2, 1].map(function (k) { return k * p10; }).filter(function (v) { return v <= maxi; })[0] || p10;
    var lw = L / kmParPx, x0 = 12, y0 = this.h - 14;
    var texte = L >= 1 ? L + ' km' : Math.round(L * 1000) + ' m';
    ctx.font = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';
    ctx.strokeStyle = C.halo;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x0, y0 - 5); ctx.lineTo(x0, y0); ctx.lineTo(x0 + lw, y0); ctx.lineTo(x0 + lw, y0 - 5);
    ctx.stroke();
    ctx.strokeText(texte, x0 + 4, y0 - 3);
    ctx.strokeStyle = C.echelle;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = C.echelle;
    ctx.fillText(texte, x0 + 4, y0 - 3);
    ctx.lineCap = 'round';
  };

  /**
   * Quête ouverte : focus = { ids: Set des noms de la quête, et ligne (indice), dep (indice) ou region (indice) },
   * ou null. Les voies passent en retrait, seules les gares de la quête restent. cadrer : la vue englobe la quête.
   */
  Carte.prototype.focaliser = function (focus, cadrer) {
    this.focus = focus;
    if (focus && cadrer) {
      if (focus.dep !== undefined || focus.region !== undefined) {
        var boites = this.deps.filter(function (d, i) {
          return d.b && (i === focus.dep || (focus.region !== undefined && d.r === focus.region));
        }).map(function (d) { return d.b; });
        this.cadrerSurBoite([
          Math.min.apply(null, boites.map(function (b) { return b[0]; })),
          Math.min.apply(null, boites.map(function (b) { return b[1]; })),
          Math.max.apply(null, boites.map(function (b) { return b[2]; })),
          Math.max.apply(null, boites.map(function (b) { return b[3]; }))]);
      } else {
        this.cadrerSur(focus.ids);
      }
    }
    this.demander();
  };

  /** Vue qui englobe toutes les gares (de la quête ouverte) de ces noms. */
  Carte.prototype.cadrerSur = function (ids) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, self = this;
    ids.forEach(function (id) {
      self.lieuxDe(id).forEach(function (l) {
        x0 = Math.min(x0, l.x); x1 = Math.max(x1, l.x); y0 = Math.min(y0, l.y); y1 = Math.max(y1, l.y);
      });
    });
    if (isFinite(x0)) this.cadrerSurBoite([x0, y0, x1, y1]);
  };

  Carte.prototype.cadrerSurBoite = function (b) {
    if (!isFinite(b[0])) return;
    var marge = 40;
    var m = Math.min((this.w - 2 * marge) / Math.max(b[2] - b[0], 1e-9), (this.h - 2 * marge) / Math.max(b[3] - b[1], 1e-9));
    m = Math.max(this.m0, Math.min(this.m0 * 24, m));
    this._allerA(m, this.w / 2 - (b[0] + b[2]) / 2 * m, this.h / 2 - (b[1] + b[3]) / 2 * m, true);
  };

  Carte.prototype._arrivees = function (t, s, calme) {
    var ctx = this.ctx, self = this;
    this.arrivees.forEach(function (a, id) {
      var dt = t - a.t0;
      var lieux = self.lieuxDe(id);
      lieux.forEach(function (l) {
        var p = self.ecran(l.x, l.y);
        if (!calme) {
          if (dt < 350) {  // éclair
            ctx.globalAlpha = 0.85 * (1 - dt / 350);
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(p[0], p[1], 6 + 18 * dt / 350, 0, 2 * Math.PI);
            ctx.fill();
          }
          for (var k = 0; k < 3; k++) {  // trois ondes successives
            var u = (dt - k * 260) / 1500;
            if (u <= 0 || u >= 1) continue;
            var e = 1 - Math.pow(1 - u, 3);
            ctx.globalAlpha = 0.75 * (1 - u);
            ctx.strokeStyle = a.c;
            ctx.lineWidth = 4.5 * (1 - u) + 1;
            ctx.beginPath();
            ctx.arc(p[0], p[1], 6 + 64 * e, 0, 2 * Math.PI);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }
      });
      // étiquette (une seule, à la gare la plus importante)
      var best = lieux.slice().sort(function (x, y) { return y.poids - x.poids; })[0];
      if (!best) return;
      var p = self.ecran(best.x, best.y);
      var apparition = calme ? 1 : Math.min(1, Math.max(0, (dt - 150) / 300));
      var disparition = Math.min(1, Math.max(0, (DUREE_ARRIVEE - dt) / 450));
      var alpha = Math.min(apparition, disparition);
      if (alpha <= 0) return;
      var monte = calme ? 0 : 8 * (1 - surgir(apparition));
      ctx.font = '700 13px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      var nom = best.nom, lw = ctx.measureText(nom).width, hw = lw / 2 + 9, hh = 11;
      var r0 = RAYON_TROUVE[best.poids] * s;
      var cx = Math.max(hw + 4, Math.min(self.w - hw - 4, p[0]));
      var cy = p[1] - r0 - 10 - hh + monte;
      if (cy - hh < 4) cy = p[1] + r0 + 10 + hh - monte;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      arrondi(ctx, cx - hw, cy - hh + 2, 2 * hw, 2 * hh, hh);
      ctx.fill();
      ctx.fillStyle = a.c;
      arrondi(ctx, cx - hw, cy - hh, 2 * hw, 2 * hh, hh);
      ctx.fill();
      ctx.fillStyle = contraste(a.c);
      ctx.fillText(nom, cx - lw / 2, cy + 0.5);
      ctx.globalAlpha = 1;
    });
  };

  function arrondi(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function contraste(hex) {
    var r = parseInt(hex.substr(1, 2), 16), g = parseInt(hex.substr(3, 2), 16), b = parseInt(hex.substr(5, 2), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) > 165 ? '#17212c' : '#ffffff';
  }

  /** Noms des gares trouvées, sans chevauchement, les plus importantes d'abord. */
  Carte.prototype._etiquettes = function (vus, s) {
    var ctx = this.ctx, w = this.w, h = this.h;
    var taille = Math.round(Math.min(13, 10 + (s - 1) * 2.5));
    ctx.font = '600 ' + taille + 'px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    var cases = new Map(), CASE = 64;
    function cle(i, j) { return i + ',' + j; }
    function libre(r) {
      for (var i = Math.floor(r[0] / CASE); i <= Math.floor(r[2] / CASE); i++) {
        for (var j = Math.floor(r[1] / CASE); j <= Math.floor(r[3] / CASE); j++) {
          var l = cases.get(cle(i, j));
          if (!l) continue;
          for (var k = 0; k < l.length; k++) {
            var o = l[k];
            if (r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1]) return false;
          }
        }
      }
      return true;
    }
    function poser(r) {
      for (var i = Math.floor(r[0] / CASE); i <= Math.floor(r[2] / CASE); i++) {
        for (var j = Math.floor(r[1] / CASE); j <= Math.floor(r[3] / CASE); j++) {
          var k = cle(i, j);
          if (!cases.has(k)) cases.set(k, []);
          cases.get(k).push(r);
        }
      }
    }
    // les pastilles elles-mêmes ne doivent pas être recouvertes
    vus.forEach(function (v) {
      var r = RAYON_TROUVE[v[0].poids] * s + 1.5;
      poser([v[1] - r, v[2] - r, v[1] + r, v[2] + r]);
    });
    var ordre = vus.slice().sort(function (a, b) { return (b[0].poids - a[0].poids) || (a[0].nom.length - b[0].nom.length); });
    ordre.forEach(function (v) {
      var r = RAYON_TROUVE[v[0].poids] * s + 3;
      var lw = ctx.measureText(v[0].nom).width, lh = taille + 2;
      var essais = [
        [v[1] + r, v[2] - lh / 2],
        [v[1] - r - lw, v[2] - lh / 2],
        [v[1] - lw / 2, v[2] - r - lh],
        [v[1] - lw / 2, v[2] + r]
      ];
      for (var k = 0; k < essais.length; k++) {
        var e = essais[k];
        var rect = [e[0] - 1, e[1], e[0] + lw + 1, e[1] + lh];
        if (rect[0] < 2 || rect[2] > w - 2 || rect[1] < 2 || rect[3] > h - 30) continue;
        if (!libre(rect)) continue;
        poser(rect);
        ctx.lineWidth = 3;
        ctx.strokeStyle = C.halo;
        ctx.strokeText(v[0].nom, e[0], e[1] + lh / 2);
        ctx.fillStyle = C.texte;
        ctx.fillText(v[0].nom, e[0], e[1] + lh / 2);
        break;
      }
    });
  };

  /* ------------------------------------------------------------------ gestes */

  Carte.prototype._gestes = function () {
    var self = this, c = this.canvas;
    var pointeurs = new Map(), pince = null, deplace = 0, depart = null;

    function pos(e) {
      var r = c.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    }
    function enGeste() {
      self._rapide = true;
      clearTimeout(self._finGeste);
    }
    function finGeste() {
      clearTimeout(self._finGeste);
      self._finGeste = setTimeout(function () { self._borner(); self.demander(false); }, 140);
    }
    function initPince() {
      var p = Array.from(pointeurs.values());
      pince = {
        d: Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) || 1,
        mx: (p[0][0] + p[1][0]) / 2, my: (p[0][1] + p[1][1]) / 2,
        m: self.m, tx: self.tx, ty: self.ty
      };
    }

    c.addEventListener('pointerdown', function (e) {
      if (e.button !== undefined && e.button > 0) return;
      c.setPointerCapture(e.pointerId);
      pointeurs.set(e.pointerId, pos(e));
      deplace = 0;
      depart = pos(e);
      if (pointeurs.size === 2) initPince();
      if (self.onSurvol) self.onSurvol(null);
      c.classList.add('glisse');
    });
    c.addEventListener('pointermove', function (e) {
      var p = pos(e);
      if (!pointeurs.has(e.pointerId)) {
        if (e.pointerType === 'mouse') self._survol(p[0], p[1]);
        return;
      }
      var avant = pointeurs.get(e.pointerId);
      pointeurs.set(e.pointerId, p);
      enGeste();
      if (pointeurs.size === 1) {
        deplace += Math.abs(p[0] - avant[0]) + Math.abs(p[1] - avant[1]);
        self.tx += p[0] - avant[0];
        self.ty += p[1] - avant[1];
        self._borner();
        self.demander(true);
      } else if (pointeurs.size === 2 && pince) {
        deplace += 10;
        var q = Array.from(pointeurs.values());
        var d = Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]) || 1;
        var mx = (q[0][0] + q[1][0]) / 2, my = (q[0][1] + q[1][1]) / 2;
        var m = Math.max(self.m0, Math.min(self.m0 * ZOOM_MAX, pince.m * d / pince.d));
        // le point de la carte sous le milieu initial reste sous le milieu actuel
        var cx = (pince.mx - pince.tx) / pince.m, cy = (pince.my - pince.ty) / pince.m;
        self.m = m;
        self.tx = mx - cx * m;
        self.ty = my - cy * m;
        self._borner();
        self.demander(true);
      }
    });
    function fin(e) {
      if (!pointeurs.has(e.pointerId)) return;
      pointeurs.delete(e.pointerId);
      if (pointeurs.size < 2) pince = null;
      if (pointeurs.size === 0) {
        c.classList.remove('glisse');
        finGeste();
        if (deplace < 6 && e.type === 'pointerup' && depart) {
          var id = self.lieuSous(depart[0], depart[1], e.pointerType === 'mouse' ? 9 : 16);
          if (id !== null && self.onClic) self.onClic(id);
        }
      }
    }
    c.addEventListener('pointerup', fin);
    c.addEventListener('pointercancel', fin);
    c.addEventListener('pointerleave', function (e) {
      if (e.pointerType === 'mouse' && self.onSurvol) self.onSurvol(null);
    });
    c.addEventListener('wheel', function (e) {
      e.preventDefault();
      var p = pos(e);
      var dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      enGeste();
      self.zoomerAutour(p[0], p[1], Math.exp(-dy * 0.0022), false);
      self._rapide = true;
      finGeste();
    }, { passive: false });
    c.addEventListener('dblclick', function (e) {
      var p = pos(e);
      self.zoomerAutour(p[0], p[1], 2, true);
    });
  };

  /** Nom trouvé le plus proche du point (en pixels), ou null. */
  Carte.prototype.lieuSous = function (x, y, rayon) {
    var best = null, bd = rayon * rayon, self = this;
    this.lieux.forEach(function (l) {
      if (!self.trouves.has(l.id)) return;
      if (!self.dansFocus(l)) return;
      var p = self.ecran(l.x, l.y);
      var d = (p[0] - x) * (p[0] - x) + (p[1] - y) * (p[1] - y);
      if (d < bd) { bd = d; best = l.id; }
    });
    return best;
  };

  Carte.prototype._survol = function (x, y) {
    if (!this.onSurvol) return;
    var id = this.lieuSous(x, y, 9);
    this.canvas.classList.toggle('sur-gare', id !== null);
    this.onSurvol(id, x, y);
  };

  window.Carte = Carte;
})();
