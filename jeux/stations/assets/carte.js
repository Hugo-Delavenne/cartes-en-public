'use strict';
/*
 * Stations en commun : dessin de la carte dans un <canvas>, zoom et déplacement.
 *
 * Les coordonnées de data/carte.json et data/gares.json sont déjà projetées (loupe centrée sur Paris,
 * voir outils/loupe.py) : des entiers, y vers le bas, 10 000 = gare la plus lointaine.
 * Lignes, départements et fleuves sont des Path2D en coordonnées de carte, dessinés avec une transformation ;
 * les gares et les noms sont dessinés en pixels.
 */
(function () {
  var LARGEUR = { metro: 1.6, rer: 2.5, train: 1.9, tram: 1.25, val: 1.15, funiculaire: 1.15, cable: 1.15 };
  var ORDRE = { tram: 1, val: 1, funiculaire: 1, cable: 1, train: 2, metro: 3, rer: 4 };
  // Couleurs du fond de carte : thème clair et thème sombre (suivent le réglage du système).
  // Mêmes tons que le site des communes (gris bleutés).
  var CLAIR = {
    fond: '#eef1f4', terre: '#e6eaef', terreIdf: '#dde3ea', bordDep: '#f6f8fa', eau: '#b4cbe0',
    gareVide: '#ffffff', gareBord: '#7b8794',
    lisere: '#ffffff', anneauGare: '#ffffff', ombreGare: 'rgba(23,33,44,0.5)', cerne: '#17212c',
    texte: '#17212c', halo: 'rgba(255,255,255,0.92)'
  };
  var SOMBRE = {
    fond: '#0f151c', terre: '#18202a', terreIdf: '#1f2834', bordDep: '#0f151c', eau: '#2a4560',
    gareVide: '#2a3441', gareBord: '#95a1af',
    lisere: '#1f2834', anneauGare: '#e6ebf1', ombreGare: 'rgba(0,0,0,0.7)', cerne: '#e6ebf1',
    texte: '#e6ebf1', halo: 'rgba(15,21,28,0.9)'
  };
  var C = CLAIR;
  var MQ_SOMBRE = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var ZOOM_MAX = 40;
  var ZOOM_NOMS = 2.2;   // à partir de ce zoom, les noms des gares trouvées s'écrivent
  var ZOOM_DETAIL = 2.6; // à partir de ce zoom, tracés détaillés

  function polyligne(chemin, pts, fermer) {
    if (!pts.length) return;
    chemin.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) chemin.lineTo(pts[i][0], pts[i][1]);
    if (fermer) chemin.closePath();
  }

  function Carte(canvas, carte, gares) {
    var self = this;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.E = carte.echelle;
    this.cadre = carte.cadre;
    this.noms = gares.noms;
    this.trouves = new Map();      // id du nom -> couleur
    this.surbrillance = new Set(); // ids entourés
    this.arrivees = new Map();     // id -> { t0, c } : nom qui vient d'être trouvé (animation)
    this.focus = null;             // { ligne: id ou null, ids: Set } : quête ouverte (voir focaliser)
    this.onSurvol = null;          // function (id ou null, x, y)
    this.onClic = null;            // function (id)

    this.depIdf = new Path2D();
    this.depAutres = new Path2D();
    carte.departements.forEach(function (d) { polyligne(d.idf ? self.depIdf : self.depAutres, d.p, true); });
    this.fleuves = new Path2D();
    carte.fleuves.forEach(function (f) { polyligne(self.fleuves, f, false); });
    this.lacs = new Path2D();  // plans d'eau remplis (étang de Berre, version marseillaise)
    (carte.lacs || []).forEach(function (l) { polyligne(self.lacs, l, true); });

    // Tracés : les morceaux simples vont dans un Path2D par ligne et par niveau de détail ; les morceaux
    // décalés (lignes qui partagent des voies, voir outils/faisceaux.py) sont recalculés quand le zoom change.
    this.traits = [];
    gares.lignes.forEach(function (l) {
      var t = carte.traits[l.id];
      var f = carte.futurs[l.id];
      var e = { id: l.id, mode: l.m, couleur: l.c, ordre: ORDRE[l.m] || 1, largeur: LARGEUR[l.m] || 1.2, lod: null, futur: null };
      if (t) {
        e.lod = [0, 1].map(function (k) {
          var niv = { simple: new Path2D(), decales: [], chemins: null, entier: new Path2D() };
          t[k].forEach(function (p) {
            if (Array.isArray(p)) polyligne(niv.simple, p, false);
            else {
              niv.decales.push({ p: p.p, w: p.w || null, W: p.W || null });
              niv.entier.addPath(decale(p.p, 0)); // sans décalage : la ligne seule, en entier (focaliser)
            }
          });
          return niv;
        });
      }
      if (f) {
        e.futur = new Path2D();
        f.forEach(function (p) { polyligne(e.futur, p, false); });
      }
      self.traits.push(e);
    });
    this.traits.sort(function (a, b) { return a.ordre - b.ordre; });
    this._cleDecales = [null, null];

    // lieux : une entrée par endroit d'un nom (un nom peut avoir plusieurs endroits éloignés)
    this.lieux = [];
    // lg : lignes de l'endroit, seulement pour les noms à plusieurs endroits (sinon toutes celles du nom)
    this.noms.forEach(function (n) {
      n.p.forEach(function (p, k) {
        var lg = n.pl ? n.pl[k].map(function (i) { return gares.lignes[i].id; }) : null;
        self.lieux.push({ id: n.i, nom: n.n, x: p[0], y: p[1], nl: p[2], lg: lg });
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
    var c = this.cadre, marge = 0.04;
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
    var d = { m: this.m, tx: this.tx, ty: this.ty }, t0 = performance.now(), duree = 380;
    var reduit = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduit) { this._allerA(m, tx, ty, false); return; }
    function pas(t) {
      var u = Math.min(1, (t - t0) / duree);
      var v = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      // interpolation en échelle logarithmique pour le zoom
      var mm = Math.exp(Math.log(d.m) + (Math.log(m) - Math.log(d.m)) * v);
      // le point au centre se déplace linéairement
      var c0x = (self.w / 2 - d.tx) / d.m, c0y = (self.h / 2 - d.ty) / d.m;
      var c1x = (self.w / 2 - tx) / m, c1y = (self.h / 2 - ty) / m;
      var cx = c0x + (c1x - c0x) * v, cy = c0y + (c1y - c0y) * v;
      self.m = mm; self.tx = self.w / 2 - cx * mm; self.ty = self.h / 2 - cy * mm;
      self._dessinerMaintenant(u < 1);
      if (u < 1) requestAnimationFrame(pas); else { self._borner(); self.demander(); }
    }
    requestAnimationFrame(pas);
  };

  /**
   * La caméra reste sur la carte : le centre de la vue ne peut pas s'éloigner du cadre des gares au point
   * d'en montrer le bord à l'intérieur de l'écran ; si la vue est plus grande que le cadre, elle est centrée.
   */
  Carte.prototype._bornes = function (m, tx, ty) {
    var c = this.cadre, mg = 0.04;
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

  /** Centre la carte sur un nom (son endroit le plus desservi) s'il n'est pas nettement dans le cadre. */
  /** Quête ouverte : l'endroit fait-il partie de la quête ? (un nom homonyme loin de la ligne n'en fait pas partie) */
  Carte.prototype.dansFocus = function (l) {
    var f = this.focus;
    if (!f) return true;
    if (!f.ids.has(l.id)) return false;
    return f.ligne === null || !l.lg || l.lg.indexOf(f.ligne) >= 0;
  };

  /** Endroits d'un nom ; quête ouverte : seulement ceux de la quête (tous si aucun n'en fait partie). */
  Carte.prototype.lieuxDe = function (id) {
    var tous = this.lieuxParId.get(id) || [], self = this;
    if (!this.focus) return tous;
    var dedans = tous.filter(function (l) { return self.dansFocus(l); });
    return dedans.length ? dedans : tous;
  };

  Carte.prototype.centrerSur = function (id, toujours) {
    var l = this.lieuxDe(id);
    if (!l.length) return;
    var vus = l.filter(function (p) { return true; });
    var self = this, mx = this.w * 0.1, my = this.h * 0.1;
    var dedans = vus.some(function (p) {
      var s = self.ecran(p.x, p.y);
      return s[0] > mx && s[0] < self.w - mx && s[1] > my && s[1] < self.h - my;
    });
    if (dedans && !toujours) return;
    var best = l.slice().sort(function (a, b) { return b.nl - a.nl; })[0];
    this._allerA(this.m, this.w / 2 - best.x * this.m, this.h / 2 - best.y * this.m, true);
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

  /**
   * Morceaux décalés : chaque point porte un décalage q (centièmes de largeur de trait) vers la gauche du sens
   * des points. Le décalage est en pixels à l'écran (comme les largeurs), donc en unités de carte il vaut
   * q/100 × f avec f = s/m : les chemins sont recalculés quand f change notablement.
   */
  Carte.prototype._decaler = function (lod, f) {
    var cle = Math.round(Math.log(f) * 40);
    if (this._cleDecales[lod] === cle) return;
    this._cleDecales[lod] = cle;
    f = Math.exp(cle / 40);
    this.traits.forEach(function (t) {
      if (!t.lod) return;
      t.lod[lod].chemins = t.lod[lod].decales.map(function (d) {
        var c = { chemin: decale(d.p, f / 100), w: d.w, W: d.W, centre: null };
        if (d.W) c.centre = decale(d.p, 0);
        return c;
      });
    });
  };

  function decale(p, k) {
    var chemin = new Path2D(), n = p.length;
    for (var i = 0; i < n; i++) {
      var x = p[i][0], y = p[i][1], q = p[i][2] * k;
      if (q !== 0) {
        // normale au sommet : moyenne des normales des deux segments, allongée dans les coudes
        var ax = 0, ay = 0, bx = 0, by = 0, l;
        if (i > 0) { ax = x - p[i - 1][0]; ay = y - p[i - 1][1]; l = Math.hypot(ax, ay) || 1; ax /= l; ay /= l; }
        if (i < n - 1) { bx = p[i + 1][0] - x; by = p[i + 1][1] - y; l = Math.hypot(bx, by) || 1; bx /= l; by /= l; }
        if (i === 0) { ax = bx; ay = by; }
        if (i === n - 1) { bx = ax; by = ay; }
        var nx = -(ay + by), ny = ax + bx;
        l = Math.hypot(nx, ny);
        if (l < 1e-9) { nx = -ay; ny = ax; l = 1; }
        nx /= l; ny /= l;
        var cos = nx * -ay + ny * ax; // avec la normale du segment précédent
        var mitre = 1 / Math.max(0.5, cos);
        x += nx * q * mitre;
        y += ny * q * mitre;
      }
      if (i === 0) chemin.moveTo(x, y); else chemin.lineTo(x, y);
    }
    return chemin;
  }


  Carte.prototype._dessinerMaintenant = function (rapide) {
    C = MQ_SOMBRE && MQ_SOMBRE.matches ? SOMBRE : CLAIR;
    // Dézoomée, la carte ne peut pas bouger verticalement : un glissement vertical au doigt fait défiler la page.
    var geste = this.m <= this.m0 * 1.001 ? 'pan-y' : 'none';
    if (this._geste !== geste) { this._geste = geste; this.canvas.style.touchAction = geste; }
    var ctx = this.ctx, d = this.dpr, m = this.m, z = this.zoom();
    var s = Math.min(2.6, Math.pow(Math.max(z, 1), 0.45)); // épaisseurs : croissent moins vite que le zoom
    var px = 1 / m;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.fillStyle = C.fond;
    ctx.fillRect(0, 0, this.w, this.h);

    ctx.setTransform(d * m, 0, 0, d * m, d * this.tx, d * this.ty);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.fillStyle = C.terre;
    ctx.fill(this.depAutres);
    ctx.fillStyle = C.terreIdf;
    ctx.fill(this.depIdf);
    ctx.strokeStyle = C.bordDep;
    ctx.lineWidth = 1.2 * s * px;
    ctx.stroke(this.depAutres);
    ctx.stroke(this.depIdf);
    ctx.fillStyle = C.eau;
    ctx.fill(this.lacs);
    ctx.strokeStyle = C.eau;
    ctx.lineWidth = 3.2 * s * px;
    ctx.stroke(this.fleuves);

    // lignes : par ordre de dessin (trams… RER), liserés puis couleurs pour chaque groupe
    var lod = z >= ZOOM_DETAIL ? 1 : 0;
    this._decaler(lod, s / m);
    var focus = this.focus, seule = focus ? focus.ligne : null;
    if (focus) ctx.globalAlpha = 0.16;  // quête ouverte : le reste du réseau en retrait
    var traits = this.traits;
    for (var g0 = 0; g0 < traits.length;) {
      var g1 = g0;
      while (g1 < traits.length && traits[g1].ordre === traits[g0].ordre) g1++;
      ctx.strokeStyle = C.lisere;
      for (var a = g0; a < g1; a++) {
        var tr = traits[a];
        if (!tr.lod || tr.id === seule) continue;
        var niv = tr.lod[lod];
        ctx.lineWidth = (tr.largeur + 1.5) * s * px;
        ctx.stroke(niv.simple);
        niv.chemins.forEach(function (c) {
          if (c.W) { ctx.lineWidth = (c.W + 1.5) * s * px; ctx.stroke(c.centre); }
          else if (!c.w) { ctx.lineWidth = (tr.largeur + 1.5) * s * px; ctx.stroke(c.chemin); }
        });
      }
      for (a = g0; a < g1; a++) {
        tr = traits[a];
        if (!tr.lod || tr.id === seule) continue;
        niv = tr.lod[lod];
        ctx.strokeStyle = tr.couleur;
        ctx.lineWidth = tr.largeur * s * px;
        ctx.stroke(niv.simple);
        niv.chemins.forEach(function (c) {
          ctx.lineWidth = (c.w || tr.largeur) * s * px;
          ctx.stroke(c.chemin);
        });
      }
      g0 = g1;
    }
    this.traits.forEach(function (t) {
      if (!t.futur || t.id === seule) return;
      ctx.lineCap = 'butt';
      ctx.strokeStyle = C.lisere;
      ctx.lineWidth = 3.0 * s * px;
      ctx.stroke(t.futur);
      ctx.strokeStyle = t.couleur;
      ctx.lineWidth = 1.8 * s * px;
      ctx.setLineDash([4 * s * px, 2.6 * s * px]);
      ctx.stroke(t.futur);
      ctx.setLineDash([]);
      ctx.lineCap = 'round';
    });
    ctx.globalAlpha = 1;
    if (seule !== null) this._ligneSeule(seule, lod, s, px);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    var self = this;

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
    ctx.fillStyle = C.gareVide;
    ctx.strokeStyle = C.gareBord;
    ctx.lineWidth = 0.8 * Math.min(s, 1.6);
    visibles.forEach(function (v) {
      if (trouves.has(v[0].id)) return;
      var r = (v[0].nl > 1 ? 2.1 : 1.6) * s;
      ctx.beginPath();
      ctx.arc(v[1], v[2], r, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    });
    var trouvesVus = visibles.filter(function (v) { return trouves.has(v[0].id); });
    var t = performance.now(), arrivees = this.arrivees, calme = reduit();
    var echelle = function (id) {
      var a = arrivees.get(id);
      return a && !calme ? surgir((t - a.t0) / 650) : 1;
    };
    // les noms qui arrivent sont dessinés en dernier, par-dessus les autres
    trouvesVus.sort(function (a, b) { return (arrivees.has(a[0].id) ? 1 : 0) - (arrivees.has(b[0].id) ? 1 : 0); });
    trouvesVus.forEach(function (v) {
      var r = (v[0].nl > 1 ? 4.3 : 3.5) * s * echelle(v[0].id);
      if (r <= 0) return;
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = trouves.get(v[0].id);
      ctx.beginPath();
      ctx.arc(v[1], v[2], r * 2.1, 0, 2 * Math.PI);
      ctx.fill();
      ctx.globalAlpha = 1;
    });
    trouvesVus.forEach(function (v) {
      var r = (v[0].nl > 1 ? 4.3 : 3.5) * s * echelle(v[0].id);
      if (r <= 0.5 * s) return;
      ctx.beginPath();
      ctx.arc(v[1], v[2], r + 1.2 * s, 0, 2 * Math.PI);
      ctx.fillStyle = C.ombreGare;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(v[1], v[2], r + 0.7 * s, 0, 2 * Math.PI);
      ctx.fillStyle = C.anneauGare;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(v[1], v[2], r - 0.5 * s, 0, 2 * Math.PI);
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
          ctx.arc(p[0], p[1], 9 + 2 * s, 0, 2 * Math.PI);
          ctx.stroke();
        });
      });
    }

    // arrivées : éclair, ondes, puis le nom dans une étiquette à la couleur du joueur
    if (arrivees.size) this._arrivees(t, s, calme);

    if (!rapide && z >= ZOOM_NOMS) {
      this._etiquettes(trouvesVus.filter(function (v) { return !arrivees.has(v[0].id); }), s);
    }
  };

  /** La ligne de la quête ouverte, par-dessus le reste : en entier (sans le partage des voies), un peu épaissie. */
  Carte.prototype._ligneSeule = function (id, lod, s, px) {
    var ctx = this.ctx, tr = null;
    this.traits.forEach(function (t) { if (t.id === id) tr = t; });
    if (!tr) return;
    var l = tr.largeur * 1.35;
    if (tr.lod) {
      var niv = tr.lod[lod];
      ctx.strokeStyle = C.lisere;
      ctx.lineWidth = (l + 1.8) * s * px;
      ctx.stroke(niv.simple);
      ctx.stroke(niv.entier);
      ctx.strokeStyle = tr.couleur;
      ctx.lineWidth = l * s * px;
      ctx.stroke(niv.simple);
      ctx.stroke(niv.entier);
    }
    if (tr.futur) {
      ctx.lineCap = 'butt';
      ctx.strokeStyle = C.lisere;
      ctx.lineWidth = 3.6 * s * px;
      ctx.stroke(tr.futur);
      ctx.strokeStyle = tr.couleur;
      ctx.lineWidth = 2.4 * s * px;
      ctx.setLineDash([4 * s * px, 2.6 * s * px]);
      ctx.stroke(tr.futur);
      ctx.setLineDash([]);
      ctx.lineCap = 'round';
    }
  };

  /**
   * Quête ouverte : focus = { ligne: id de la ligne ou null, ids: Set des noms de la quête }, ou null.
   * Les autres lignes passent en retrait, seules les gares de la quête restent. cadrer : la vue englobe la quête.
   */
  Carte.prototype.focaliser = function (focus, cadrer) {
    this.focus = focus;
    if (focus && cadrer) this.cadrerSur(focus.ids);
    this.demander();
  };

  /** Vue qui englobe tous les endroits de ces noms. */
  Carte.prototype.cadrerSur = function (ids) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, self = this;
    ids.forEach(function (id) {
      self.lieuxDe(id).forEach(function (l) {
        x0 = Math.min(x0, l.x); x1 = Math.max(x1, l.x); y0 = Math.min(y0, l.y); y1 = Math.max(y1, l.y);
      });
    });
    if (!isFinite(x0)) return;
    var marge = 40;
    var m = Math.min((this.w - 2 * marge) / Math.max(x1 - x0, 1e-9), (this.h - 2 * marge) / Math.max(y1 - y0, 1e-9));
    m = Math.max(this.m0, Math.min(this.m0 * 12, m));
    this._allerA(m, this.w / 2 - (x0 + x1) / 2 * m, this.h / 2 - (y0 + y1) / 2 * m, true);
  };

  Carte.prototype._arrivees = function (t, s, calme) {
    var ctx = this.ctx, self = this;
    this.arrivees.forEach(function (a, id) {
      var dt = t - a.t0;
      var lieux = self.lieuxDe(id);
      lieux.forEach(function (l) {
        var p = self.ecran(l.x, l.y);
        if (!calme) {
          // éclair
          if (dt < 350) {
            ctx.globalAlpha = 0.85 * (1 - dt / 350);
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(p[0], p[1], 6 + 18 * dt / 350, 0, 2 * Math.PI);
            ctx.fill();
          }
          // trois ondes successives
          for (var k = 0; k < 3; k++) {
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
      // étiquette (une seule, au lieu le plus desservi)
      var best = lieux.slice().sort(function (x, y) { return y.nl - x.nl; })[0];
      if (!best) return;
      var p = self.ecran(best.x, best.y);
      var apparition = calme ? 1 : Math.min(1, Math.max(0, (dt - 150) / 300));
      var disparition = Math.min(1, Math.max(0, (DUREE_ARRIVEE - dt) / 450));
      var alpha = Math.min(apparition, disparition);
      if (alpha <= 0) return;
      var monte = calme ? 0 : 8 * (1 - surgir(apparition));
      var taille = 13;
      ctx.font = '700 ' + taille + 'px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      var nom = best.nom, lw = ctx.measureText(nom).width, hw = lw / 2 + 9, hh = 11;
      var r0 = (best.nl > 1 ? 4.3 : 3.5) * s;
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

  /** Noms des gares trouvées, sans chevauchement, les plus grandes correspondances d'abord. */
  Carte.prototype._etiquettes = function (vus, s) {
    var ctx = this.ctx, w = this.w, h = this.h;
    var taille = Math.round(Math.min(13, 10 + (s - 1) * 1.8));
    ctx.font = '600 ' + taille + 'px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';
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
      var r = (v[0].nl > 1 ? 4.3 : 3.5) * s + 1.5;
      poser([v[1] - r, v[2] - r, v[1] + r, v[2] + r]);
    });
    var ordre = vus.slice().sort(function (a, b) { return (b[0].nl - a[0].nl) || (a[0].nom.length - b[0].nom.length); });
    ordre.forEach(function (v) {
      var r = (v[0].nl > 1 ? 4.3 : 3.5) * s + 3;
      var lw = ctx.measureText(v[0].nom).width, lh = taille + 2;
      var essais = [
        [v[1] + r, v[2] - lh / 2, 'left'],
        [v[1] - r - lw, v[2] - lh / 2, 'left'],
        [v[1] - lw / 2, v[2] - r - lh, 'left'],
        [v[1] - lw / 2, v[2] + r, 'left']
      ];
      for (var k = 0; k < essais.length; k++) {
        var e = essais[k];
        var rect = [e[0] - 1, e[1], e[0] + lw + 1, e[1] + lh];
        if (rect[0] < 2 || rect[2] > w - 2 || rect[1] < 2 || rect[3] > h - 2) continue;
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
      if (pointeurs.size === 1) {
        // le doigt restant reprend le déplacement sans saut
      }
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
