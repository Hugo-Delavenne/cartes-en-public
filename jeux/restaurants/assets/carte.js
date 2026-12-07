'use strict';
/*
 * Restaurants en commun : dessin de la carte dans un <canvas>, zoom et déplacement.
 *
 * Coordonnées : mètres (projection équirectangulaire locale, y vers le bas ; voir outils/build.py), en entiers.
 * Fond (data/carte.json) : arrondissements, voies d'eau, espaces verts, en Path2D dessinés avec une transformation.
 * Bâti : les îlots seulement (ce qui est entre les rues, tiré du cadastre), simplifiés de loin, plus fins de près ; pas
 * les bâtiments un par un. Ce fond est peint en tuiles d'image de 256 pixels par niveau de zoom
 * (2^z pixels par mètre), faites une fois et gardées : chaque tuile ne trace que les polygones qui la touchent (index
 * par carrés de 250 m). Lieux et noms dessinés par-dessus en pixels, avec des pastilles toutes faites. Le reste
 * (gestes, animation d'arrivée, étiquettes) est repris de la carte de SNCF en commun.
 */
(function () {
  var CLAIR = {
    dehors: '#e9e7e2', terre: '#f8f6f1', terreFocus: '#ffffff', bati: '#ddd7cc', eau: '#b4d2ec', vert: '#d6e8c6',
    limArr: '#a8a092',
    vide: '#7d756a', videBord: '#ffffff', anneauGare: '#ffffff', ombreGare: 'rgba(23,33,44,0.5)', cerne: '#17212c',
    texte: '#17212c', halo: 'rgba(255,255,255,0.92)', echelle: '#3d4855'
  };
  var SOMBRE = {
    dehors: '#0d1218', terre: '#18202a', terreFocus: '#202a36', bati: '#2a3441', eau: '#1d3a55', vert: '#1f3226',
    limArr: '#5a6676',
    vide: '#5d6876', videBord: '#18202a', anneauGare: '#e6ebf1', ombreGare: 'rgba(0,0,0,0.7)', cerne: '#e6ebf1',
    texte: '#e6ebf1', halo: 'rgba(15,21,28,0.9)', echelle: '#c3ccd6'
  };
  var C = CLAIR;
  var MQ_SOMBRE = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var ZOOM_MAX = 40;
  var LOIN_M = 7.5;         // vue d'ensemble : image de la ville à 7,5 m par pixel, tant que l'écran est moins fin
  var VIDE_M = 8;           // lieux pas trouvés montrés à moins de 8 m par pixel CSS
  var MARGE = 0.2;          // cache des lieux : marge autour de la vue (part de la plus grande dimension)
  var T = 256;              // tuiles du fond : côté en pixels de l'écran (physiques)
  var SOUS = 250;           // index spatial des polygones : carrés de 250 m
  var ZMIN = -3, ZMAX = 4;  // niveaux des tuiles : 2^z pixels par mètre
  var MAX_TUILES = 220;     // tuiles gardées en mémoire (256 Ko chacune)
  var ZOOM_NOMS = 7;        // à partir de ce zoom, les noms des lieux trouvés s'écrivent
  var RAYON_TROUVE = [0, 3.2];

  /**
   * Toile hors écran et image figée. Avec OffscreenCanvas, figer() en tire une ImageBitmap : une vraie image, prête,
   * que le navigateur copie sans rien redessiner ni relire (une toile ordinaire peut garder son dessin en liste
   * d'opérations et la rejouer à chaque copie, et la relire avec getImageData la sort de la carte graphique).
   */
  var HORS_ECRAN = typeof OffscreenCanvas !== 'undefined' && !!OffscreenCanvas.prototype.transferToImageBitmap;
  function toile(l, h) {
    if (HORS_ECRAN) {
      try {
        var o = new OffscreenCanvas(l, h);
        if (o.getContext('2d')) return o;
      } catch (e) { /* toile ordinaire */ }
    }
    var c = document.createElement('canvas');
    c.width = l; c.height = h;
    return c;
  }
  function figer(t) {
    return t.transferToImageBitmap ? t.transferToImageBitmap() : t;
  }

  /** Anneau en deltas [x0, y0, dx1, dy1, …] → ajouté au chemin. */
  function anneau(chemin, a) {
    var x = a[0], y = a[1];
    chemin.moveTo(x, y);
    for (var i = 2; i < a.length; i += 2) {
      x += a[i]; y += a[i + 1];
      chemin.lineTo(x, y);
    }
    chemin.closePath();
  }

  function chemin(anneaux) {
    var p = new Path2D();
    anneaux.forEach(function (a) { if (a) anneau(p, a); });
    return p;
  }

  /**
   * Index spatial de polygones (anneaux en deltas) par carrés de S mètres : un anneau est rangé dans chaque carré que
   * touche son emprise. chemin() en fait un Path2D pour une zone, chaque anneau une seule fois.
   */
  function Grille(S) { this.S = S; this.c = new Map(); }
  Grille.prototype.ajouter = function (a, k) {
    if (!a) return;
    var x = a[0], y = a[1], x0 = x, x1 = x, y0 = y, y1 = y;
    for (var n = 2; n < a.length; n += 2) {
      x += a[n]; y += a[n + 1];
      if (x < x0) x0 = x; else if (x > x1) x1 = x;
      if (y < y0) y0 = y; else if (y > y1) y1 = y;
    }
    var r = { a: a, b: [x0, y0, x1, y1], k: k }, S = this.S;
    for (var i = Math.floor(x0 / S); i <= Math.floor(x1 / S); i++) {
      for (var j = Math.floor(y0 / S); j <= Math.floor(y1 / S); j++) {
        var cle = i + '_' + j, l = this.c.get(cle);
        if (!l) this.c.set(cle, l = []);
        l.push(r);
      }
    }
  };
  /** Path2D des anneaux qui touchent [x0, y0, x1, y1] (et que garder(k) accepte), ou null. */
  Grille.prototype.chemin = function (x0, y0, x1, y1, garder) {
    var S = this.S, vus = new Set(), p = null;
    for (var i = Math.floor(x0 / S); i <= Math.floor(x1 / S); i++) {
      for (var j = Math.floor(y0 / S); j <= Math.floor(y1 / S); j++) {
        var l = this.c.get(i + '_' + j);
        if (!l) continue;
        for (var n = 0; n < l.length; n++) {
          var r = l[n];
          if (vus.has(r)) continue;
          vus.add(r);
          var b = r.b;
          if (b[0] > x1 || b[2] < x0 || b[1] > y1 || b[3] < y0) continue;
          if (garder && !garder(r.k)) continue;
          if (!p) p = new Path2D();
          anneau(p, r.a);
        }
      }
    }
    return p;
  };

  function Carte(canvas, carte, ref) {
    var self = this;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.E = carte.echelle;
    this.km = carte.km;
    this.cadre = carte.cadre;
    this.version = carte.version || '';
    this.base = carte.base || '';
    this.arrs = ref.arrs;
    this.trouves = new Map();      // id du nom -> couleur
    this.surbrillance = new Set(); // ids entourés
    this.arrivees = new Map();     // id -> { t0, c } : nom qui vient d'être trouvé (animation)
    this.focus = null;             // quête ouverte (voir focaliser)
    this.onSurvol = null;          // function (id ou null, x, y)
    this.onClic = null;            // function (id)

    this.arrChemin = carte.arrs.map(chemin);
    this.limites = new Path2D();
    this.arrChemin.forEach(function (p) { self.limites.addPath(p); });
    this.eau = chemin(carte.eau);
    this.vert = chemin(carte.vert);

    // îlots : simplifiés (vue d'ensemble), fins par case d'un kilomètre
    this.ilotsLoin = chemin(carte.ilots_loin);
    this.ilotsDonnees = carte.ilots;  // 'I_J' -> anneaux des îlots fins de la case
    this.ilotsRanges = new Set();     // cases dont les îlots sont dans la grille
    this.case = carte.case;
    // index spatiaux pour les tuiles
    this.gVert = new Grille(SOUS);
    carte.vert.forEach(function (a) { self.gVert.ajouter(a); });
    this.gEau = new Grille(SOUS);
    carte.eau.forEach(function (a) { self.gEau.ajouter(a); });
    this.gIlots = new Grille(SOUS);   // îlots fins, rangés case par case au premier besoin
    this.tuiles = new Map();          // 'z|i|j' -> { img, z, i, j } ; ordre d'insertion = du plus ancien au plus récent

    // lieux : une entrée par lieu (un nom peut en avoir plusieurs)
    this.lieux = [];
    ref.noms.forEach(function (n) {
      n.p.forEach(function (p) {
        self.lieux.push({ id: n.i, nom: n.n, x: p[0], y: p[1], arr: p[2], type: p[3], cu: p[4] || null, poids: 1 });
      });
    });
    this.gLieux = new Map();      // lieux par carrés de 500 m
    this.lieux.forEach(function (l) {
      var k = Math.floor(l.x / 500) + '_' + Math.floor(l.y / 500);
      if (!self.gLieux.has(k)) self.gLieux.set(k, []);
      self.gLieux.get(k).push(l);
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
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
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

  /** Quête ouverte : le lieu en fait-il partie ? (un lieu du même nom dans un autre arrondissement, non) */
  Carte.prototype.dansFocus = function (l) {
    var f = this.focus;
    if (!f) return true;
    if (!f.ids.has(l.id)) return false;
    if (f.arr !== undefined) return l.arr === f.arr;
    if (f.type !== undefined) return l.type === f.type;
    if (f.cuisine !== undefined) return !!l.cu && l.cu.indexOf(f.cuisine) >= 0;
    return true;
  };

  /** Lieux d'un nom ; quête ouverte : seulement ceux de la quête (tous si aucun n'en fait partie). */
  Carte.prototype.lieuxDe = function (id) {
    var tous = this.lieuxParId.get(id) || [], self = this;
    if (!this.focus) return tous;
    var dedans = tous.filter(function (l) { return self.dansFocus(l); });
    return dedans.length ? dedans : tous;
  };

  /** Centre la carte sur un nom (son lieu le plus proche du centre) s'il n'est pas nettement dans le cadre ; assez
      loin dans la vue d'ensemble, la carte zoome pour qu'on voie la rue. */
  Carte.prototype.centrerSur = function (id, toujours) {
    var l = this.lieuxDe(id);
    if (!l.length) return;
    var self = this, mx = this.w * 0.1, my = this.h * 0.1;
    var dedans = l.some(function (p) {
      var s = self.ecran(p.x, p.y);
      return s[0] > mx && s[0] < self.w - mx && s[1] > my && s[1] < self.h - my;
    });
    if (dedans && !toujours) return;
    var cx = (this.w / 2 - this.tx) / this.m, cy = (this.h / 2 - this.ty) / this.m;
    var best = l.slice().sort(function (a, b) {
      return Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy);
    })[0];
    var m = toujours ? Math.max(this.m, this.m0 * 6) : this.m;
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

  /**
   * Cases de détail visibles (bâtiments et petits espaces verts d'un kilomètre de côté) : chargées une fois (pas
   * pendant un geste ou une animation, qui traverseraient tout Paris), puis la carte se redessine. Renvoie [données ou
   * null si pas encore là].
   */
  /** Vue d'ensemble : îlots simplifiés, grands espaces verts et eau peints une fois pour toutes dans une image de
      LOIN_M m par pixel (refaite si le thème change), copiée tant que l'écran n'est pas plus fin qu'elle. */
  Carte.prototype._fondLoin = function () {
    if (this._loin && this._loin[0] === C) return this._loin[1];
    var c = this.cadre, cv = toile(Math.ceil((c[2] - c[0]) / LOIN_M), Math.ceil((c[3] - c[1]) / LOIN_M));
    var x = cv.getContext('2d');
    x.setTransform(1 / LOIN_M, 0, 0, 1 / LOIN_M, -c[0] / LOIN_M, -c[1] / LOIN_M);
    x.fillStyle = C.bati;
    x.fill(this.ilotsLoin);
    x.fillStyle = C.vert;
    x.fill(this.vert);
    x.save();
    x.clip(this.limites);   // eau : seulement dans Paris (pas la Seine hors des limites)
    x.fillStyle = C.eau;
    x.fill(this.eau);
    x.restore();
    var img = figer(cv);
    this._loin = [C, img];
    return img;
  };

  /** Îlots fins de la case cle rangés dans la grille (une fois). */
  Carte.prototype._rangerIlots = function (cle) {
    if (this.ilotsRanges.has(cle)) return;
    this.ilotsRanges.add(cle);
    var g = this.gIlots;
    (this.ilotsDonnees[cle] || []).forEach(function (a) { g.ajouter(a, cle); });
  };

  /** Clés des cases d'un kilomètre qui touchent [x0, y0, x1, y1]. */
  Carte.prototype._casesDe = function (x0, y0, x1, y1) {
    var K = this.case, out = [];
    for (var i = Math.floor(x0 / K); i <= Math.floor(x1 / K); i++) {
      for (var j = Math.floor(y0 / K); j <= Math.floor(y1 / K); j++) out.push(i + '_' + j);
    }
    return out;
  };

  /** Ce dont dépendent les tuiles : thème et arrondissement éclairé. */
  Carte.prototype._cleTuiles = function () {
    return (C === SOMBRE ? 's' : 'c') + (this.focus && this.focus.arr !== undefined ? this.focus.arr : '');
  };

  /**
   * Tuile (z, i, j) du fond : T × T pixels à 2^z pixels par mètre, du point (i, j) × T / 2^z. Terre, îlots,
   * espaces verts, eau. Seuls les polygones qui la touchent sont tracés (grilles).
   */
  Carte.prototype._peindreTuile = function (z, i, j) {
    var s = Math.pow(2, z), W = T / s, x0 = i * W, y0 = j * W, x1 = x0 + W, y1 = y0 + W, self = this;
    var mg = 3 / s, bx0 = x0 - mg, by0 = y0 - mg, bx1 = x1 + mg, by1 = y1 + mg;
    var cv = HORS_ECRAN && this._toileTuile ? this._toileTuile : (this._toileTuile = toile(T, T));
    var c = cv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = C.dehors;
    c.fillRect(0, 0, T, T);
    c.setTransform(s, 0, 0, s, -x0 * s, -y0 * s);
    c.fillStyle = C.terre;
    this.arrChemin.forEach(function (p) { c.fill(p); });
    var f = this.focus;
    if (f && f.arr !== undefined) { c.fillStyle = C.terreFocus; c.fill(this.arrChemin[f.arr]); }
    this._casesDe(bx0, by0, bx1, by1).forEach(function (cle) { self._rangerIlots(cle); });
    var p = this.gIlots.chemin(bx0, by0, bx1, by1);
    if (p) { c.fillStyle = C.bati; c.fill(p); }
    c.fillStyle = C.vert;
    p = this.gVert.chemin(bx0, by0, bx1, by1);
    if (p) c.fill(p);
    p = this.gEau.chemin(bx0, by0, bx1, by1);
    if (p) {   // eau : seulement dans Paris (pas la Seine hors des limites)
      c.save();
      c.clip(this.limites);
      c.fillStyle = C.eau;
      c.fill(p);
      c.restore();
    }
    var img = figer(cv);
    if (!HORS_ECRAN) this._toileTuile = null;  // toile ordinaire : gardée comme image, la suivante en prend une neuve
    var k = z + '|' + i + '|' + j;
    this.tuiles.set(k, { img: img, z: z, i: i, j: j });
    while (this.tuiles.size > MAX_TUILES) {
      var vieille = this.tuiles.keys().next().value, t = this.tuiles.get(vieille);
      if (t.img.close) t.img.close();
      this.tuiles.delete(vieille);
    }
  };

  /** Tuile en cache (remise en tête de l'ordre d'usage), ou undefined. */
  Carte.prototype._tuile = function (z, i, j) {
    var k = z + '|' + i + '|' + j, t = this.tuiles.get(k);
    if (t) { this.tuiles.delete(k); this.tuiles.set(k, t); }
    return t;
  };

  /**
   * Fond de la carte dans this.ctx (pixels physiques). Dézoomée : terre et image d'ensemble. Sinon : tuiles du niveau
   * le plus proche de l'écran, faites au fil des images (budget de temps) ; en attendant, celles d'un niveau voisin, ou
   * l'image d'ensemble. Renvoie true s'il manque des tuiles.
   */
  Carte.prototype._fond = function (rapide) {
    var ctx = this.ctx, d = this.dpr, m = this.m, md = m * d, self = this, c = this.cadre;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = C.dehors;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    var ensemble = function () {
      ctx.setTransform(md, 0, 0, md, d * self.tx, d * self.ty);
      ctx.fillStyle = C.terre;
      self.arrChemin.forEach(function (p) { ctx.fill(p); });
      var f = self.focus;
      if (f && f.arr !== undefined) { ctx.fillStyle = C.terreFocus; ctx.fill(self.arrChemin[f.arr]); }
      var loin = self._fondLoin();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(loin, c[0], c[1], loin.width * LOIN_M, loin.height * LOIN_M);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    };
    if (md * LOIN_M < 1) { ensemble(); return false; }

    var cle = this._cleTuiles();
    if (this._cleT !== cle) {
      this.tuiles.forEach(function (t) { if (t.img.close) t.img.close(); });
      this.tuiles.clear();
      this._cleT = cle;
    }
    var z = Math.max(ZMIN, Math.min(ZMAX, Math.round(Math.log(md) / Math.LN2)));
    var W = T / Math.pow(2, z);
    var wx0 = Math.max(c[0], -this.tx / m), wy0 = Math.max(c[1], -this.ty / m);
    var wx1 = Math.min(c[2], (this.w - this.tx) / m), wy1 = Math.min(c[3], (this.h - this.ty) / m);
    if (wx1 <= wx0 || wy1 <= wy0) return false;
    var i0 = Math.floor(wx0 / W), i1 = Math.floor(wx1 / W), j0 = Math.floor(wy0 / W), j1 = Math.floor(wy1 / W);
    var ccx = (i0 + i1) / 2, ccy = (j0 + j1) / 2;
    var manquent = [], la = [];
    for (var i = i0; i <= i1; i++) {
      for (var j = j0; j <= j1; j++) {
        var t = this._tuile(z, i, j);
        if (t) la.push(t); else manquent.push([i, j]);
      }
    }
    // tuiles manquantes, du centre vers les bords, tant que le budget le permet (au moins une)
    manquent.sort(function (a, b) { return Math.hypot(a[0] - ccx, a[1] - ccy) - Math.hypot(b[0] - ccx, b[1] - ccy); });
    var t0 = performance.now(), budget = rapide ? 6 : 24, nMax = rapide ? 3 : 24, n = 0;
    while (manquent.length && (n === 0 || (n < nMax && performance.now() - t0 < budget))) {
      var q = manquent.shift();
      this._peindreTuile(z, q[0], q[1]);
      la.push(this.tuiles.get(z + '|' + q[0] + '|' + q[1]));
      n++;
    }
    var placer = function (t) {
      var Wt = T / Math.pow(2, t.z);
      var X0 = Math.round((t.i * Wt * m + self.tx) * d), Y0 = Math.round((t.j * Wt * m + self.ty) * d);
      var X1 = Math.round(((t.i + 1) * Wt * m + self.tx) * d), Y1 = Math.round(((t.j + 1) * Wt * m + self.ty) * d);
      ctx.drawImage(t.img, X0, Y0, X1 - X0, Y1 - Y0);
    };
    ctx.imageSmoothingEnabled = true;
    if (manquent.length) {
      // en attendant : image d'ensemble, puis tuiles d'un niveau voisin déjà faites
      ensemble();
      var deja = new Set();
      manquent.forEach(function (q) {
        for (var dz = 1; dz <= 3; dz++) {
          var f = Math.pow(2, dz), ip = Math.floor(q[0] / f), jp = Math.floor(q[1] / f), kp = (z - dz) + '|' + ip + '|' + jp;
          var tp = self.tuiles.get(kp);
          if (tp) { if (!deja.has(kp)) { deja.add(kp); placer(tp); } return; }
        }
        for (var a = 0; a < 2; a++) {
          for (var b = 0; b < 2; b++) {
            var tf = self.tuiles.get((z + 1) + '|' + (2 * q[0] + a) + '|' + (2 * q[1] + b));
            if (tf) placer(tf);
          }
        }
      });
    }
    la.forEach(placer);
    return manquent.length > 0;
  };

  /** Ce qui est au-dessus du fond (limites, lieux, noms), sur fond transparent : voir _dessinerMaintenant. */
  Carte.prototype._peindre = function (rapide) {
    var ctx = this.ctx, d = this.dpr, m = this.m, z = this.zoom(), self = this;
    var s = Math.min(2.4, Math.pow(Math.max(z, 1), 0.33)); // épaisseurs : croissent moins vite que le zoom
    var px = 1 / m;
    var focus = this.focus;
    ctx.setTransform(d * m, 0, 0, d * m, d * this.tx, d * this.ty);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = C.limArr;
    ctx.lineWidth = 1.1 * s * px;
    ctx.stroke(this.limites);
    if (focus && focus.arr !== undefined) {
      ctx.strokeStyle = C.cerne;
      ctx.lineWidth = 1.8 * px;
      ctx.stroke(this.arrChemin[focus.arr]);
    }

    ctx.setTransform(d, 0, 0, d, 0, 0);

    // lieux
    var trouves = this.trouves, w = this.w, h = this.h, marge = 30;
    var visibles = [], sansVides = m < 1 / VIDE_M;
    var gi0 = Math.floor((-marge - this.tx) / m / 500), gi1 = Math.floor((w + marge - this.tx) / m / 500);
    var gj0 = Math.floor((-marge - this.ty) / m / 500), gj1 = Math.floor((h + marge - this.ty) / m / 500);
    for (var gi = gi0; gi <= gi1; gi++) {
      for (var gj = gj0; gj <= gj1; gj++) {
        var gl = this.gLieux.get(gi + '_' + gj);
        if (!gl) continue;
        for (var i = 0; i < gl.length; i++) {
          var l = gl[i];
          if (sansVides && !trouves.has(l.id)) continue;
          var x = l.x * m + this.tx, y = l.y * m + this.ty;
          if (x < -marge || x > w + marge || y < -marge || y > h + marge) continue;
          if (focus && !this.dansFocus(l)) continue;  // quête ouverte : seulement ses lieux
          visibles.push([l, x, y]);
        }
      }
    }
    // lieux pas trouvés : petits carrés dans la vue d'ensemble (18 000 points), puis pastilles cerclées ; lieux trouvés :
    // pastilles à la couleur du joueur. Chaque pastille est une petite image faite une fois (_pastille) et copiée :
    // bien plus rapide que des milliers de cercles.
    // Dézoomée (plus de VIDE_M m par pixel), la carte ne montre pas les lieux pas encore trouvés : ils apparaissent en
    // zoomant.
    var rv = Math.round(4 * Math.min(3.2, 0.75 + 0.55 * Math.log(Math.max(z, 1)) / Math.LN2)) / 4;
    if (m < 1 / VIDE_M) {
      // rien
    } else if (rv < 2.2) {
      ctx.fillStyle = C.vide;
      ctx.beginPath();
      visibles.forEach(function (v) {
        if (!trouves.has(v[0].id)) ctx.rect(v[1] - rv, v[2] - rv, 2 * rv, 2 * rv);
      });
      ctx.fill();
    } else {
      var pv = this._pastille('v', rv, function (c, r) {
        c.beginPath();
        c.arc(0, 0, r, 0, 2 * Math.PI);
        c.fillStyle = C.vide;
        c.fill();
        c.strokeStyle = C.videBord;
        c.lineWidth = 0.8;
        c.stroke();
      }, rv + 1);
      visibles.forEach(function (v) {
        if (!trouves.has(v[0].id)) ctx.drawImage(pv.c, v[1] - pv.R, v[2] - pv.R, 2 * pv.R, 2 * pv.R);
      });
    }
    var trouvesVus = visibles.filter(function (v) { return trouves.has(v[0].id); });
    var st = this._st(), r = Math.round(4 * RAYON_TROUVE[1] * st) / 4, self2 = this, parCouleur = new Map();
    trouvesVus.forEach(function (v) {
      var coul = trouves.get(v[0].id);
      var pt = parCouleur.get(coul);
      if (!pt) parCouleur.set(coul, pt = self2._pastille('t' + coul, r, function (c, r) {
        c.globalAlpha = 0.22;
        c.fillStyle = coul;
        c.beginPath();
        c.arc(0, 0, r * 2.1, 0, 2 * Math.PI);
        c.fill();
        c.globalAlpha = 1;
        c.beginPath();
        c.arc(0, 0, r + 1.2 * st, 0, 2 * Math.PI);
        c.fillStyle = C.ombreGare;
        c.fill();
        c.beginPath();
        c.arc(0, 0, r + 0.7 * st, 0, 2 * Math.PI);
        c.fillStyle = C.anneauGare;
        c.fill();
        c.beginPath();
        c.arc(0, 0, r - 0.5 * st, 0, 2 * Math.PI);
        c.fillStyle = coul;
        c.fill();
      }, r * 2.1 + 1));
      ctx.drawImage(pt.c, v[1] - pt.R, v[2] - pt.R, 2 * pt.R, 2 * pt.R);
    });
    if (!rapide && z >= ZOOM_NOMS) this._etiquettes(trouvesVus, st);
  };

  /** Petite image d'une pastille (rayon r, dessinée par f(ctx, r) autour de 0, 0 ; R : demi-côté de l'image), gardée
      tant que le thème, la résolution et le rayon ne changent pas. */
  Carte.prototype._pastille = function (cle, r, f, R) {
    var d = this.dpr, k = cle + '|' + r.toFixed(2) + '|' + d + '|' + (C === SOMBRE ? 1 : 0);
    if (!this._pastilles) this._pastilles = new Map();
    var p = this._pastilles.get(k);
    if (p) return p;
    if (this._pastilles.size > 400) this._pastilles.clear();
    R = Math.ceil(R);
    var c = toile(2 * R * d, 2 * R * d);
    var x = c.getContext('2d');
    x.setTransform(d, 0, 0, d, R * d, R * d);
    f(x, r);
    p = { c: figer(c), R: R };
    this._pastilles.set(k, p);
    return p;
  };

  /** Échelle des pastilles et des noms. */
  Carte.prototype._st = function () {
    var z = this.zoom(), s = Math.min(2.4, Math.pow(Math.max(z, 1), 0.33));
    return Math.min(s, 1.7) * (z < 1.5 ? 0.75 : 1);
  };

  /** Ce dont dépend l'image de la scène (hors position de la vue) : thème, taille, quête ouverte, lieux trouvés et
      leurs couleurs. */
  Carte.prototype._cleScene = function () {
    var h = this.trouves.size;
    this.trouves.forEach(function (c, id) {
      h = (Math.imul(h, 31) + id * 7 + c.charCodeAt(1) * 3 + c.charCodeAt(3) * 5 + c.charCodeAt(5)) | 0;
    });
    return [C === SOMBRE ? 1 : 0, this.w, this.h, this.dpr, this._versionFocus || 0, h].join(',');
  };

  /** Dessine la scène dans le cache, une marge autour de la vue (pour les gestes). */
  Carte.prototype._rendreCache = function (rapide, cle) {
    var M = Math.round(MARGE * Math.max(this.w, this.h));
    var cw = this.w + 2 * M, ch = this.h + 2 * M, d = this.dpr;
    var L = Math.round(cw * d), H = Math.round(ch * d);
    if (!this._toile || this._toile.width !== L || this._toile.height !== H) this._toile = toile(L, H);
    var cv = this._toile;
    var t0 = performance.now();
    var sauve = [this.ctx, this.w, this.h, this.tx, this.ty];
    this.ctx = cv.getContext('2d');
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, L, H);
    this.w = cw; this.h = ch; this.tx += M; this.ty += M;
    try {
      this._peindre(rapide);
    } finally {
      this.ctx = sauve[0]; this.w = sauve[1]; this.h = sauve[2]; this.tx = sauve[3]; this.ty = sauve[4];
    }
    if (this._cache && this._cache.close && this._cache !== cv) this._cache.close();
    this._cache = figer(cv);
    this._vueCache = { cle: cle, m: this.m, tx: this.tx, ty: this.ty, rapide: rapide, M: M, cw: cw, ch: ch,
      t: performance.now(), cout: performance.now() - t0 };
  };

  /**
   * Dessin de la carte. Le fond vient de tuiles d'image faites une fois (_fond). Les lieux et les noms sont dessinés
   * par-dessus à chaque image, ou, si c'est trop lent, peints dans un cache (toile hors écran, avec une marge) déplacé
   * et agrandi pendant les gestes. Puis : lieux entourés, arrivées, échelle.
   */
  Carte.prototype._dessinerMaintenant = function (rapide) {
    C = MQ_SOMBRE && MQ_SOMBRE.matches ? SOMBRE : CLAIR;
    // Dézoomée, la carte ne peut pas bouger : un glissement vertical au doigt fait défiler la page.
    var geste = this.m <= this.m0 * 1.001 ? 'pan-y' : 'none';
    if (this._geste !== geste) { this._geste = geste; this.canvas.style.touchAction = geste; }
    var ctx = this.ctx, d = this.dpr, self = this;
    var manque = this._fond(rapide);
    // lieux et noms : dessinés directement tant que ça coûte peu (le cas courant) ; sinon, via un cache
    if (!(this._coutDirect > 40)) {
      var t0 = performance.now();
      this._peindre(rapide);
      var dt = performance.now() - t0;
      this._coutDirect = this._coutDirect === undefined ? dt : 0.7 * this._coutDirect + 0.3 * dt;
      this._vueCache = null;
    } else {
      var cle = this._cleScene(), V = this._vueCache;
      var memeScene = V && V.cle === cle;
      var memeVue = memeScene && V.m === this.m && V.tx === this.tx && V.ty === this.ty;
      if (!memeScene || (!rapide && (!memeVue || V.rapide))) {
        this._rendreCache(rapide, cle);
      } else if (rapide && !memeVue) {
        // geste : le cache suffit tant qu'il couvre la vue à peu près à la bonne échelle ; sinon, nouvelle image
        // rapide (sans noms), au plus toutes les 250 ms
        var kk = this.m / V.m;
        var x0 = (V.tx - V.M) * kk + this.tx - V.tx * kk, y0 = (V.ty - V.M) * kk + this.ty - V.ty * kk;
        var couvre = kk > 0.7 && kk < 1.4 && x0 <= 0 && y0 <= 0 && x0 + V.cw * kk >= this.w && y0 + V.ch * kk >= this.h;
        if (!couvre && performance.now() - V.t > 250) this._rendreCache(true, cle);
      }
      V = this._vueCache;
      var k = this.m / V.m;
      ctx.setTransform(d * k, 0, 0, d * k, d * (this.tx - V.tx * k), d * (this.ty - V.ty * k));
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this._cache, -V.M, -V.M, V.cw, V.ch);
      // coût direct réévalué de temps en temps (la vue a pu changer)
      if (!rapide && performance.now() - (this._essaiDirect || 0) > 3000) { this._essaiDirect = performance.now(); this._coutDirect = undefined; }
    }
    ctx.setTransform(d, 0, 0, d, 0, 0);
    if (manque) this.demander(this._rapide);

    var st = this._st();
    // lieux entourés (survol de la liste, quête dépliée…)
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
    if (this.arrivees.size) this._arrivees(performance.now(), st, reduit());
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
   * Quête ouverte : focus = { ids: Set des noms de la quête, et arr, type ou cuisine (indices) }, ou null. Seuls les
   * lieux de la quête restent ; un arrondissement est éclairé et cerné. cadrer : la vue englobe la quête.
   */
  Carte.prototype.focaliser = function (focus, cadrer) {
    this.focus = focus;
    this._versionFocus = (this._versionFocus || 0) + 1;
    if (focus && cadrer) {
      if (focus.arr !== undefined) this.cadrerSurBoite(this.arrs[focus.arr].b);
      else this.cadrerSur(focus.ids);
    }
    this.demander();
  };

  /** Vue qui englobe tous les lieux (de la quête ouverte) de ces noms. */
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
      // étiquette (une seule, au premier lieu)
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

  /** Noms des lieux trouvés, sans chevauchement, les plus courts d'abord. */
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
