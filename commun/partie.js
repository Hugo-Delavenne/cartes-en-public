'use strict';
/*
 * Cartes en commun : page d'une partie des jeux à moteur « noms » (Stations, SNCF, Sommets…).
 *
 * Ce fichier fait tout ce qui est commun : synchronisation (GET /JETON/etat toutes les 2 s), saisie, limite de noms
 * (limite par heure ou réserve), liste, joueurs, quêtes, couleur, pseudo, « Autre appareil », titre, annonce épique,
 * rejeu, plein écran, langue, rechargement quand le site change de version. Vue spectateur (CONFIG.spectateur) :
 * GET /s/SPECTATEUR/etat, qui donne les noms trouvés et leur joueur sans dates ; ni saisie, ni liste des noms, ni
 * rejeu, et aucun nom affiché (infobulle, quêtes, étiquettes de la carte). Chaque jeu lui donne, par Partie.lancer(fabrique), une description de ce qui lui est
 * propre (jeux/<jeu>/assets/jeu.js) ; la carte est dessinée par jeux/<jeu>/assets/carte.js (window.Carte).
 *
 * Description d'un jeu (objet renvoyé par la fabrique, qui reçoit les outils P ci-dessous) :
 *   preparer(ref)          référentiel chargé (data/…) : le jeu garde ses listes (lignes, départements…)
 *   compteurs              [{ id, total, valeur(actifs) }] : #nb-<id> et #nb-<id>-total ; le premier compte aussi
 *                          dans le rejeu (texte rejeu.compte)
 *   chercher(cle)          identifiant du nom tapé (cle normalisée), ou undefined ; défaut : clés du référentiel
 *   messageOk(n)           message après un nom validé
 *   infos(n)               éléments sous le nom dans la liste (span.badges)
 *   infobulle(n, boite)    contenu de l'infobulle de la carte, sous le nom
 *   tris                   { valeur: comparateur(x, y) } en plus de recentes, anciennes, alpha (x = { n, a, p })
 *   filtres                [{ id, remplir(select), garde(n, valeur) }] : select #filtre-<id>, rempli une fois
 *   colonnes               clés du classement (th button[data-tri]) ; statsNom(s, n) les remplit, statsFin(s) facultatif
 *   sections               [{ id, replie }] : sections de l'onglet Quêtes (titres T('section.<id>'))
 *   quetes()               [{ cle, section, titre, court, sous, detail, marque(), couleur, tous, focus, epique }]
 *                          focus : objet passé à carte.focaliser (null : la quête ne touche pas à la carte) ;
 *                          epique : titre de l'annonce épique quand la quête est remplie (null : pas d'annonce)
 *   filtreQuetes           facultatif : { remplir(select), garde(quete, valeur), deplier: [sections] }
 *   palmares               facultatif : { categories() [{ cle, section, titre, detail, sous, unite }], compter(n, ajouter) }
 *                          (sous : précision affichée en petit sous le titre ; detail : infobulle du titre)
 *                          palmarès des joueurs, vue « Palmarès » de l'onglet Quêtes (réglage palmares de jeu.php),
 *                          les 5 premiers par catégorie, rangés par section (J.sections) ; compter(n,
 *                          ajouter) appelle ajouter(cle, points) pour chaque catégorie où le nom n compte ;
 *                          unite : clé de texte du score (T(unite, { n }))
 *   epique                 'toujours' (annonce pour tous) ou 'option' (case à cocher, gardée dans le navigateur)
 *
 * Contrat de la carte (new Carte(canvas, fond, ref)) : trouves (Map id → couleur), surbrillance (Set), demander(),
 * centrerSur(id, toujours), onde(id, couleur), focaliser(focus, cadrer), zoomer(f), vueEnsemble(anime),
 * onClic(id), onSurvol(id, x, y). fond.version : « ?v=N » ; fond.base : adresse du dossier du jeu.
 */
(function () {
  var CONFIG = JSON.parse(document.getElementById('config').textContent);
  var JETON = CONFIG.jeton;
  var SPECTATEUR = CONFIG.spectateur || null;
  var LOCALE = CONFIG.locale;
  var VARIANTE = CONFIG.variante || '';
  var TITRE_REJEU = document.getElementById('rejeu').title;

  /** Texte traduit (lang/*.php, clés « js ») ; {x} est remplacé par p.x. « cle@variante » l'emporte sur « cle ». */
  function T(cle, p) {
    var s = VARIANTE ? CONFIG.t[cle + '@' + VARIANTE] : undefined;
    if (s === undefined) s = CONFIG.t[cle];
    if (s === undefined) s = cle;
    if (p) Object.keys(p).forEach(function (k) { s = s.split('{' + k + '}').join(String(p[k])); });
    return s;
  }
  /* 32 couleurs de joueurs (PALETTE_SIZE dans noyau/moteur.php). */
  var PALETTE = [
    '#e03131', '#1971c2', '#2f9e44', '#f08c00', '#9c36b5', '#0c8599', '#d6336c', '#5c940d',
    '#364fc7', '#e8590c', '#862e9c', '#087f5b', '#c2255c', '#1864ab', '#a61e4d', '#66a80f',
    '#5f3dc4', '#d9480f', '#0b7285', '#495057', '#b08900', '#7048e8', '#c92a2a', '#2b8a3e',
    '#ae3ec9', '#1098ad', '#f76707', '#4263eb', '#74b816', '#e64980', '#8d6e63', '#212529'
  ];
  var GRIS = '#8a939e';

  var S = {
    ref: null, cles: new Map(), nomParId: new Map(),
    rev: 0, evenements: [], actifs: new Map(),
    joueurs: new Map(), ordreJoueurs: new Map(), moi: null,
    mode: 'heure', limite: 0, plafond: 0, nuit: 0, creuses: [0, 0, 'Europe/Paris'], debut: 0, heure: 0, decalage: 0,
    titre: '', filtreJoueur: null, survolJoueur: null, rejeu: null,
    quetesFaites: null, triClassement: null,
    ouvertes: new Set(), envoi: false, pret: false, epique: true,
    filtreQuetes: '', replies: new Set(),  // filtre et sections repliées de l'onglet Quêtes
    sourceCerne: null,   // liste dont le survol entoure des lieux (voir survolCerne)
    signatureListe: null, signatureJoueurs: null, signatureQuetes: null, signaturePalmares: null  // contenu affiché des listes
  };
  var J = null;  // description du jeu

  var $ = function (id) { return document.getElementById(id); };

  /* ------------------------------------------------------------------ outils */

  /** Règles de outils/commun.py des jeux : casse, accents, tirets, apostrophes, points et parenthèses ignorés ;
      « St » / « Ste » = « Saint » / « Sainte ». */
  function normaliser(s) {
    s = String(s).replace(/œ/g, 'oe').replace(/Œ/g, 'Oe').replace(/æ/g, 'ae').replace(/Æ/g, 'Ae');
    s = s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
    s = s.replace(/[​‌‍﻿]/g, '');
    s = s.replace(/[-‐‑–—'’`./,()]/g, ' ');
    s = s.replace(/\s+/g, ' ').trim();
    s = s.replace(/(^| )st(?= |$)/g, '$1saint').replace(/(^| )ste(?= |$)/g, '$1sainte');
    return s;
  }
  window.cartesNormaliser = normaliser; // pour les tests

  function el(tag, attrs, enfants) {
    var e = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'texte') e.textContent = v;
        else if (k === 'classe') e.className = v;
        else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
        else e.setAttribute(k, v === true ? '' : v);
      });
    }
    (enfants || []).forEach(function (c) {
      if (c === null || c === undefined) return;
      e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return e;
  }

  /** Nombre lisible ; l'espace fine insécable (U+202F) du français devient une espace insécable : Barlow n'a pas ce
      signe. */
  function nombre(n) { return n.toLocaleString(LOCALE).replace(/\u202f/g, '\u00a0'); }

  function maintenant() { return Date.now() / 1000 + S.decalage; }

  function heureLocale(t) {
    return new Date(t * 1000).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
  }

  function quand(t) {
    var d = new Date(t * 1000), auj = new Date();
    if (d.toDateString() === auj.toDateString()) return T('a_heure', { heure: heureLocale(t) });
    return T('le_date', { date: d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' }), heure: heureLocale(t) });
  }

  function heureCourte(t) {
    var d = new Date(t * 1000);
    if (d.toDateString() === new Date().toDateString()) return heureLocale(t);
    return d.toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit' });
  }

  function contraste(hex) {
    var r = parseInt(hex.substr(1, 2), 16), g = parseInt(hex.substr(3, 2), 16), b = parseInt(hex.substr(5, 2), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) > 165 ? '#17212c' : '#ffffff';
  }

  function puce(couleur) {
    var p = el('span', { classe: 'puce' });
    p.style.backgroundColor = couleur;
    return p;
  }

  function complet(ids) {
    for (var i = 0; i < ids.length; i++) if (!S.actifs.has(ids[i])) return false;
    return ids.length > 0;
  }

  function etendre(a, b) {
    Object.keys(b).forEach(function (k) { a[k] = b[k]; });
    return a;
  }

  /* ------------------------------------------------------------------ joueurs */

  function resoudre(id) {
    for (var i = 0; i < 20; i++) {
      var j = S.joueurs.get(id);
      if (!j || j.m === null) return id;
      id = j.m;
    }
    return id;
  }

  function nomJoueur(id) {
    var j = S.joueurs.get(id);
    if (j && j.p) return j.p;
    return T('joueur_n', { n: S.ordreJoueurs.get(id) || '?' });
  }

  function couleurJoueur(id) {
    var j = S.joueurs.get(id);
    return j && j.c !== null && j.c < PALETTE.length ? PALETTE[j.c] : GRIS;
  }

  function moiId() { return S.moi ? S.moi.id : null; }

  /* ------------------------------------------------------------------ état */

  function appliquer(evs) {
    evs.forEach(function (e) {
      S.rev = Math.max(S.rev, e[0]);
      if (!S.nomParId.has(e[2])) return;  // nom retiré du jeu (voir le README du jeu)
      S.evenements.push(e);
      if (e[1] === 1) S.actifs.set(e[2], { p: e[3], t: e[4], e: e[0] });
      else S.actifs.delete(e[2]);
    });
  }

  function proprietaire(id) {
    var a = S.actifs.get(id);
    return a ? resoudre(a.p) : null;
  }

  /** Vue spectateur : l'état entier à chaque fois (noms trouvés et leur joueur), sans dates ni événements. */
  function synchroSpectateur() {
    if (S.synchroEnCours) return S.synchroEnCours;
    var p = fetch('/s/' + SPECTATEUR + '/etat?jeu=' + encodeURIComponent(CONFIG.jeu), { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        verifierVersion(d.version);
        S.decalage = d.maintenant - Date.now() / 1000;
        S.joueurs = new Map();
        S.ordreJoueurs = new Map();
        d.joueurs.forEach(function (j, i) { S.joueurs.set(j.id, j); S.ordreJoueurs.set(j.id, i + 1); });
        if (d.titre !== S.titre) {
          S.titre = d.titre;
          afficherTitre();
        }
        var actifs = new Map();
        d.actifs.forEach(function (a) {
          if (S.nomParId.has(a[0])) actifs.set(a[0], { p: a[1], t: null, e: 0 });
        });
        S.actifs = actifs;
        S.synchroEnCours = null;
        S.pret = true;
        rendre();
      })
      .catch(function (err) {
        S.synchroEnCours = null;
        if (window.console) console.warn('synchro', err);
      });
    S.synchroEnCours = p;
    return p;
  }

  /*
   * Nouvelle version du site (fichiers communs ou du jeu) : la page se recharge d'elle-même à un moment calme (onglet
   * caché, ou rien dans le champ de saisie ni d'autre champ en cours d'édition) ; sinon un bandeau propose de le faire.
   */
  var versionNouvelle = false;
  function verifierVersion(v) {
    if (!v || v === CONFIG.versionPage || versionNouvelle === 'recharge') return;
    versionNouvelle = true;
    var actif = document.activeElement, tag = actif && actif.tagName;
    var occupe = !document.hidden && (S.envoi || (tag === 'INPUT' && actif.value !== '') || tag === 'TEXTAREA');
    if (!occupe) {
      versionNouvelle = 'recharge';
      location.reload();
      return;
    }
    if (!$('bandeau-version')) {
      var b = el('div', { classe: 'bandeau-version', id: 'bandeau-version', role: 'status' }, [
        el('span', { texte: T('version.nouvelle') }),
        el('button', { type: 'button', texte: T('version.recharger'), onclick: function () { location.reload(); } })
      ]);
      document.body.appendChild(b);
    }
  }

  function synchro() {
    if (SPECTATEUR) return synchroSpectateur();
    if (S.synchroEnCours) return S.synchroEnCours;
    var p = fetch('/' + JETON + '/etat?apres=' + S.rev, { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        verifierVersion(d.version);
        S.decalage = d.maintenant - Date.now() / 1000;
        S.joueurs = new Map();
        S.ordreJoueurs = new Map();
        d.joueurs.forEach(function (j, i) { S.joueurs.set(j.id, j); S.ordreJoueurs.set(j.id, i + 1); });
        S.moi = d.moi;
        S.mode = d.mode;
        S.limite = d.limite;
        S.plafond = d.plafond;
        S.nuit = d.nuit;
        S.creuses = d.heures_creuses;
        S.debut = d.debut;
        S.heure = d.heure;
        S.ouverture = d.ouverture || null;
        if (d.titre !== S.titre) {
          S.titre = d.titre;
          afficherTitre();
        }
        var nouveaux = d.evenements;
        var avant = S.pret;
        appliquer(nouveaux);
        if (avant) {
          // petite animation pour les noms ajoutés par les autres
          nouveaux.forEach(function (e) {
            if (e[1] === 1 && S.nomParId.has(e[2]) && resoudre(e[3]) !== moiId()) S.carte.onde(e[2], couleurJoueur(resoudre(e[3])));
          });
        }
        S.synchroEnCours = null;
        if (d.suite) return synchro();
        S.pret = true;
        rendre();
      })
      .catch(function (err) {
        S.synchroEnCours = null;
        if (window.console) console.warn('synchro', err);
      });
    S.synchroEnCours = p;
    return p;
  }

  function poster(action, donnees) {
    return fetch('/' + JETON + '/' + action, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(donnees)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        return { ok: r.ok, statut: r.status, d: d };
      });
    }).catch(function () {
      return { ok: false, statut: 0, d: { erreur: T('msg.connexion') } };
    });
  }

  /* ------------------------------------------------------------------ carte */

  function majCarte() {
    if (!S.carte) return;
    var t = new Map();
    var actifs = S.rejeu ? S.rejeu.actifs : S.actifs;
    var filtre = S.survolJoueur !== null ? S.survolJoueur : S.filtreJoueur;
    actifs.forEach(function (a, id) {
      var p = resoudre(a.p);
      if (filtre !== null && p !== filtre) return;
      t.set(id, couleurJoueur(p));
    });
    S.carte.trouves = t;
    S.carte.demander();
  }

  /** Entoure des lieux sur la carte. `source` : la liste dont le survol ou le focus a demandé le cerne
      ('liste', 'quetes'), pour pouvoir l'effacer quand cette liste est reconstruite. */
  function surligner(ids, source) {
    S.carte.surbrillance = new Set(ids);
    S.sourceCerne = ids.length ? (source || null) : null;
    S.carte.demander();
  }

  /*
   * Survol des listes (noms, quêtes, classement). Quand une liste est reconstruite, l'élément retiré ne
   * reçoit jamais mouseleave ni blur, et le navigateur envoie mouseenter au nouvel élément qui se retrouve
   * sous une souris immobile : en tête de la liste, c'est le nom qu'on vient d'entrer, qui restait entouré.
   * Le survol ne part donc que d'un vrai déplacement (mousemove), et il est effacé quand sa liste est
   * reconstruite. Les listes ne sont reconstruites que si leur contenu a changé.
   */
  function oublierCerne(source) {
    if (S.sourceCerne === source) surligner([]);
  }

  function survolCerne(ids, source) {
    return {
      onmousemove: function () {
        if (S.sourceCerne !== source || S.carte.surbrillance.size !== ids.length ||
            !ids.every(function (i) { return S.carte.surbrillance.has(i); })) surligner(ids, source);
      },
      onmouseleave: function () { oublierCerne(source); },
      onfocus: function () { surligner(ids, source); },
      onblur: function () { oublierCerne(source); }
    };
  }

  /* ------------------------------------------------------------------ rendu */

  var rendreDemande = false;
  function rendre() {
    if (rendreDemande) return;
    rendreDemande = true;
    requestAnimationFrame(function () {
      rendreDemande = false;
      rendreCompteurs();
      rendreQuota();
      rendreListe();
      rendreJoueurs();
      rendreQuetes();
      majCarte();
    });
  }

  function rendreCompteurs() {
    J.compteurs.forEach(function (c) { $('nb-' + c.id).textContent = nombre(c.valeur(S.actifs)); });
    $('nb-onglet-liste').textContent = nombre(S.actifs.size);
  }

  /* ---- limite de noms : réserve, ou limite par heure (cas particulier : réserve maximale = gain, pas de nuit) */

  /** Heure (0 à 23) de l'heure pleine t (unix) dans le fuseau des heures creuses ; mise en cache. */
  var heuresFuseau = new Map(), formatFuseau = null;
  function heureDuFuseau(t) {
    if (!heuresFuseau.has(t)) {
      if (!formatFuseau) {
        formatFuseau = new Intl.DateTimeFormat('en-GB', { timeZone: S.creuses[2], hour: '2-digit', hourCycle: 'h23' });
      }
      var part = formatFuseau.formatToParts(new Date(t * 1000)).filter(function (x) { return x.type === 'hour'; })[0];
      heuresFuseau.set(t, Number(part.value) % 24);
    }
    return heuresFuseau.get(t);
  }

  /** Noms regagnés à l'heure pleine t (unix), comme hour_gain() dans noyau/moteur.php. */
  function gainA(t) {
    var a = S.creuses[0], b = S.creuses[1];
    if (a === b) return S.limite;
    var h = heureDuFuseau(t);
    var nuit = a > b ? (h >= a || h < b) : (h >= a && h < b);
    return nuit ? S.nuit : S.limite;
  }

  function plafond() { return Math.max(S.plafond, S.limite); }

  /**
   * Réserve de noms du joueur de l'appareil, comme name_credit() dans noyau/moteur.php : le gain par heure la
   * première heure de la partie, puis à chaque heure pleine min(plafond, reste + gain de cette heure, plus petit la
   * nuit) ; chaque nom ajouté en retire un. Infinity : pas de limite.
   */
  function reserve() {
    if (!(S.limite > 0)) return Infinity;
    var max = plafond(), parHeure = new Map();
    if (S.moi) {
      var moi = S.moi.id;
      S.evenements.forEach(function (e) {
        if (e[1] !== 1 || resoudre(e[3]) !== moi) return;
        var h = Math.max(S.debut, e[4] - e[4] % 3600);
        parHeure.set(h, (parHeure.get(h) || 0) + 1);
      });
    }
    function avancer(r, de, a) {
      for (var t = de + 3600; t <= a && r < max; t += 3600) r = Math.min(max, r + gainA(t));
      return r;
    }
    var r = Math.min(max, S.limite), cur = S.debut;
    Array.from(parHeure.keys()).sort(function (a, b) { return a - b; }).forEach(function (h) {
      r = Math.max(0, avancer(r, cur, h) - parHeure.get(h));
      cur = h;
    });
    var t = maintenant();
    return avancer(r, cur, t - t % 3600);
  }

  /** Prochaine heure pleine qui rapporte des noms : { t, gain } (gain : ce que la réserve gagnera vraiment). */
  function prochaineRecharge(reste) {
    var t0 = maintenant(), t = t0 - t0 % 3600 + 3600;
    for (var k = 0; k < 48 && gainA(t) <= 0; k++) t += 3600;
    return { t: t, gain: Math.min(plafond(), reste + gainA(t)) - reste };
  }

  function quotaAtteint() {
    return reserve() <= 0;
  }

  /** Partie à ouverture programmée pas encore ouverte : secondes avant l'ouverture (heure du serveur), sinon 0. */
  function avantOuverture() {
    return S.ouverture ? Math.max(0, Math.ceil(S.ouverture - maintenant())) : 0;
  }
  function compteARebours(s) {
    var deux = function (n) { return (n < 10 ? '0' : '') + n; };
    var j = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    return (j > 0 ? j + ' ' + T(j > 1 ? 'ouverture.jours' : 'ouverture.jour') + ' ' : '') + deux(h) + ':' + deux(m) + ':' + deux(s % 60);
  }
  var minuteurOuverture = null;

  function rendreQuota() {
    if (SPECTATEUR) return;
    var q = $('quota');
    clearTimeout(minuteurOuverture);
    var attente = avantOuverture();
    if (attente > 0) {
      // champ fermé jusqu'à l'ouverture ; compte à rebours chaque seconde, puis synchronisation à l'heure dite
      var d = new Date(S.ouverture * 1000), auj = new Date();
      fermerSaisie(true, null, d.toDateString() === auj.toDateString()
        ? T('ouverture.saisie_heure', { heure: heureLocale(S.ouverture) })
        : T('ouverture.saisie_date', { date: d.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }),
          heure: heureLocale(S.ouverture) }));
      q.removeAttribute('title');
      q.textContent = T('ouverture.quota', { compte: compteARebours(attente) });
      minuteurOuverture = setTimeout(attente <= 1 ? function () { synchro(); rendreQuota(); } : rendreQuota,
        attente <= 1 ? 1200 : 1000 - (maintenant() * 1000) % 1000 + 20);
      return;
    }
    var reste = reserve();
    if (reste === Infinity) { fermerSaisie(false); q.textContent = ''; q.removeAttribute('title'); return; }
    var max = plafond(), p = prochaineRecharge(reste);
    fermerSaisie(reste <= 0, p);
    // limite atteinte : le champ grisé le dit déjà
    if (S.mode === 'heure') {
      q.removeAttribute('title');
      q.textContent = reste <= 0 ? '' : T(reste === 1 ? 'quota.heure.1' : 'quota.heure.n',
        { n: reste, heure: heureLocale(p.t), limite: S.limite });
      return;
    }
    q.title = T('quota.regle', { jour: S.limite, nuit: S.nuit, debut: S.creuses[0], fin: S.creuses[1], plafond: max });
    if (reste <= 0) q.textContent = '';
    else if (reste >= max) q.textContent = T('quota.plein', { n: reste });
    else q.textContent = T(reste === 1 ? 'quota.reste.1' : 'quota.reste.n',
      { n: reste, gain: p.gain, heure: heureLocale(p.t), plafond: max });
  }

  /** Message de limite atteinte : « +15 noms à 14:00 », ou « 10 noms par heure, prochain nom à 14:00 ». */
  function messageLimite() {
    var p = prochaineRecharge(0);
    message(T(S.mode === 'heure' ? 'msg.heure' : 'msg.limite', { gain: p.gain, heure: heureLocale(p.t), limite: S.limite }), 'erreur');
  }

  /** Limite atteinte : le champ est grisé et désactivé jusqu'à la prochaine heure qui rapporte des noms. */
  function fermerSaisie(ferme, p, texte) {
    var f = $('saisie'), c = $('champ');
    if (!f.dataset.placeholder) f.dataset.placeholder = c.placeholder;
    if (ferme && !c.disabled && document.activeElement === c) c.blur();
    f.classList.toggle('ferme', ferme);
    c.disabled = ferme;
    c.placeholder = !ferme ? f.dataset.placeholder : texte
      || T(S.mode === 'heure' ? 'saisie.heure' : 'saisie.limite', { gain: p.gain, heure: heureLocale(p.t) });
    if (ferme) c.value = '';
  }

  /* ---- liste */

  var TRIS = {
    recentes: function (x, y) { return y.a.e - x.a.e; },
    anciennes: function (x, y) { return x.a.e - y.a.e; },
    alpha: function (x, y) { return x.n.n.localeCompare(y.n.n, 'fr'); },
    longueur: function (x, y) { return (y.n.n.length - x.n.n.length) || x.n.n.localeCompare(y.n.n, 'fr'); }
  };

  function rendreListe() {
    if (SPECTATEUR) { $('nb-onglet-liste').textContent = ''; return; }
    var tri = $('tri').value, fj = $('filtre-joueur').value;
    remplirFiltres();
    var valeurs = J.filtres.map(function (f) { return $('filtre-' + f.id).value; });
    var lignes = [];
    S.actifs.forEach(function (a, id) {
      var n = S.nomParId.get(id), p = resoudre(a.p);
      for (var i = 0; i < J.filtres.length; i++) {
        if (valeurs[i] !== '' && !J.filtres[i].garde(n, valeurs[i])) return;
      }
      if (fj !== '' && p !== Number(fj)) return;
      lignes.push({ n: n, a: a, p: p });
    });
    lignes.sort(J.tris[tri] || TRIS[tri] || TRIS.recentes);
    var moi = moiId();
    var signature = JSON.stringify([new Date().toDateString(), moi, !!S.rejeu, lignes.map(function (x) {
      return [x.n.i, x.a.t, x.p === moi, nomJoueur(x.p), couleurJoueur(x.p)];
    })]);
    $('liste-vide').hidden = lignes.length > 0;
    $('liste-vide').textContent = S.actifs.size ? T('liste.vide_filtre') : T('liste.vide');
    if (signature === S.signatureListe) return;
    S.signatureListe = signature;
    var ol = $('liste');
    var focus = ol.contains(document.activeElement) ? document.activeElement.closest('li') : null;
    var focusId = focus ? focus.getAttribute('data-id') : null;
    oublierCerne('liste');
    ol.textContent = '';
    var frag = document.createDocumentFragment();
    lignes.forEach(function (x) {
      var droite = el('span', { classe: 'droite' }, [
        el('span', { classe: 'qui', title: nomJoueur(x.p) }, [puce(couleurJoueur(x.p)), el('span', { classe: 'qui-nom', texte: nomJoueur(x.p) })]),
        el('time', { texte: heureCourte(x.a.t), title: quand(x.a.t) })
      ]);
      if (x.p === moi && !S.rejeu) {
        droite.appendChild(el('button', {
          type: 'button', classe: 'retirer', title: T('retirer'), 'aria-label': T('retirer_aria', { nom: x.n.n }), texte: '×',
          onclick: function (ev) { ev.stopPropagation(); retirer(x.n.i); }
        }));
      }
      var li = el('li', etendre({
        'data-id': x.n.i, tabindex: '0',
        onclick: function () { S.carte.centrerSur(x.n.i, true); },
        onkeydown: function (ev) { if (ev.key === 'Enter') S.carte.centrerSur(x.n.i, true); }
      }, survolCerne([x.n.i], 'liste')), [el('span', { classe: 'nom', texte: x.n.n }), J.infos(x.n), droite]);
      frag.appendChild(li);
    });
    ol.appendChild(frag);
    // le focus clavier reste sur le même nom
    if (focusId !== null) {
      var cible = ol.querySelector('li[data-id="' + focusId + '"]');
      if (cible) cible.focus({ preventScroll: true });
    }
  }

  var filtresRemplis = null;
  function remplirFiltres() {
    // filtres du jeu : une seule fois
    J.filtres.forEach(function (f) {
      var s = $('filtre-' + f.id);
      if (!s.options.length) f.remplir(s);
    });
    var sj = $('filtre-joueur');
    var visibles = joueursVisibles();
    var cle = visibles.map(function (j) { return j + ':' + nomJoueur(j); }).join('|');
    if (cle === filtresRemplis) return;
    filtresRemplis = cle;
    var val = sj.value;
    sj.textContent = '';
    sj.appendChild(el('option', { value: '', texte: T('tous_joueurs') }));
    visibles.forEach(function (j) { sj.appendChild(el('option', { value: String(j), texte: nomJoueur(j) })); });
    sj.value = visibles.indexOf(Number(val)) >= 0 ? val : '';
  }

  /** Joueurs (après fusion) qui ont au moins un nom, plus le joueur de cet appareil. */
  function joueursVisibles() {
    var v = new Set();
    S.actifs.forEach(function (a) { v.add(resoudre(a.p)); });
    if (S.moi) v.add(S.moi.id);
    return Array.from(v).sort(function (a, b) { return a - b; });
  }

  /* ---- joueurs */

  function statsJoueurs() {
    var st = new Map();
    joueursVisibles().forEach(function (j) {
      var s = { id: j, noms: 0, premier: Infinity };
      J.colonnes.forEach(function (c) { s[c] = 0; });
      st.set(j, s);
    });
    S.actifs.forEach(function (a, id) {
      var s = st.get(resoudre(a.p));
      s.noms++;
      J.statsNom(s, S.nomParId.get(id));
      s.premier = Math.min(s.premier, a.e);
    });
    if (J.statsFin) st.forEach(J.statsFin);
    return Array.from(st.values());
  }

  function rendreJoueurs() {
    var moi = moiId();
    // mon bloc
    var champ = $('pseudo');
    var jm = moi !== null ? S.joueurs.get(moi) : null;
    if (window.cartesFavicon) window.cartesFavicon(jm && jm.c !== null ? couleurJoueur(moi) : null);   // punaise à ma couleur
    if (document.activeElement !== champ) {
      champ.value = jm && jm.p ? jm.p : '';
      champ.placeholder = moi !== null ? nomJoueur(moi) : champ.getAttribute('aria-label');
    }
    var pastille = $('ma-couleur');
    pastille.style.backgroundColor = jm && jm.c !== null ? couleurJoueur(moi) : 'transparent';
    pastille.classList.toggle('vide', !(jm && jm.c !== null));
    rendreNuancier();
    if (S.moi) {
      $('mon-code').textContent = S.moi.code;
      var lien = location.origin + '/' + JETON + '?code=' + S.moi.code;
      $('mon-lien').textContent = lien;
      $('mon-lien').href = lien;
    } else {
      $('mon-code').textContent = T('pas_de_code');
      $('mon-lien').textContent = '—';
      $('mon-lien').removeAttribute('href');
    }

    var st = statsJoueurs().filter(function (s) { return s.noms > 0 || s.id === moi; });
    $('nb-onglet-joueurs').textContent = nombre(st.length);
    var cle = S.triClassement, c0 = J.colonnes[0];
    st.sort(function (a, b) {
      return (b[cle] - a[cle]) || (b[c0] - a[c0]) || (a.premier - b.premier);
    });
    var signature = JSON.stringify([moi, S.filtreJoueur, cle, st.map(function (s) {
      return [s.id].concat(J.colonnes.map(function (c) { return s[c]; }), [nomJoueur(s.id), couleurJoueur(s.id)]);
    })]);
    if (signature === S.signatureJoueurs) { rendrePastille(); return; }
    S.signatureJoueurs = signature;
    var tb = $('classement');
    var focus = tb.contains(document.activeElement) ? document.activeElement.getAttribute('data-id') : null;
    if (S.survolJoueur !== null) { S.survolJoueur = null; majCarte(); }
    tb.textContent = '';
    st.forEach(function (s, i) {
      var survoler = function () { if (S.survolJoueur !== s.id) { S.survolJoueur = s.id; majCarte(); } };
      var quitter = function () { if (S.survolJoueur === s.id) { S.survolJoueur = null; majCarte(); } };
      var tr = el('tr', {
        tabindex: '0', 'data-id': s.id,
        classe: (s.id === moi ? 'connecte ' : '') + (S.filtreJoueur === s.id ? 'filtre' : ''),
        onmousemove: survoler,
        onmouseleave: quitter,
        onclick: function () { basculerFiltre(s.id); },
        onkeydown: function (ev) { if (ev.key === 'Enter') basculerFiltre(s.id); }
      }, [
        el('td', { classe: 'rang', texte: String(i + 1) }),
        el('td', { classe: 'joueur' }, [el('span', { classe: 'joueur-contenu' }, [puce(couleurJoueur(s.id)),
          el('span', { texte: nomJoueur(s.id) + (s.id === moi ? T('vous_suffixe') : '') })])])
      ].concat(J.colonnes.map(function (c) { return el('td', { classe: 'nb', texte: nombre(s[c]) }); })));
      tb.appendChild(tr);
    });
    if (focus !== null) {
      var cible = tb.querySelector('tr[data-id="' + focus + '"]');
      if (cible) cible.focus({ preventScroll: true });
    }
    rendrePastille();
  }

  function basculerFiltre(id) {
    S.filtreJoueur = S.filtreJoueur === id ? null : id;
    S.survolJoueur = null;
    rendreJoueurs();
    majCarte();
  }

  function rendrePastille() {
    var p = $('pastille-filtre');
    if (S.filtreJoueur === null) { p.hidden = true; return; }
    p.hidden = false;
    $('pastille-puce').style.backgroundColor = couleurJoueur(S.filtreJoueur);
    $('pastille-texte').textContent = T('seulement', { joueur: nomJoueur(S.filtreJoueur) });
  }

  function rendreNuancier() {
    var n = $('nuancier');
    var moi = moiId();
    var prises = new Map();
    var proprietaires = new Set();
    S.actifs.forEach(function (a) { proprietaires.add(resoudre(a.p)); });
    joueursVisibles().forEach(function (j) {
      var c = S.joueurs.get(j) ? S.joueurs.get(j).c : null;
      if (c !== null && j !== moi && proprietaires.has(j)) prises.set(c, j);
    });
    var mienne = moi !== null && S.joueurs.get(moi) ? S.joueurs.get(moi).c : null;
    if (!n.children.length) {
      PALETTE.forEach(function (c, i) {
        var b = el('button', { type: 'button', classe: 'nuance', role: 'radio', 'data-c': String(i),
          onclick: function () { choisirCouleur(i); } });
        b.style.backgroundColor = c;
        n.appendChild(b);
      });
    }
    Array.prototype.forEach.call(n.children, function (b, i) {
      var prise = prises.has(i);
      b.disabled = prise;
      b.setAttribute('aria-checked', i === mienne ? 'true' : 'false');
      b.title = prise ? T('couleur.prise', { joueur: nomJoueur(prises.get(i)) }) : T(i === mienne ? 'couleur.mienne' : 'couleur.choisir');
    });
  }

  /* ---- quêtes */

  function etatQuetes() {
    var q = J.quetes();
    q.forEach(function (x) {
      x.total = x.tous.length;
      x.ids = x.tous.filter(function (id) { return S.actifs.has(id); });
    });
    return q;
  }

  function rendreQuetes() {
    var q = etatQuetes();
    var faites = new Set(q.filter(function (x) { return x.total > 0 && x.ids.length === x.total; }).map(function (x) { return x.cle; }));
    if (S.quetesFaites !== null && !S.rejeu) {
      q.forEach(function (x) {
        if (faites.has(x.cle) && !S.quetesFaites.has(x.cle)) {
          notifier(T('quete.accomplie', { quete: x.titre }));
          if (x.epique && (J.epique !== 'option' || S.epique)) annonceEpique(x.epique, x.epiqueSous || x.titre);
        }
      });
    }
    S.quetesFaites = faites;
    $('nb-quetes').textContent = nombre(faites.size);
    var fq = $('quetes-filtre');
    if (J.filtreQuetes && fq && !fq.options.length) J.filtreQuetes.remplir(fq);

    var rf = S.filtreQuetes;
    var visibles = q.filter(function (x) { return rf === '' || !J.filtreQuetes || J.filtreQuetes.garde(x, rf); });
    rendrePalmaresVue();
    var signature = JSON.stringify([rf, Array.from(S.replies), visibles.map(function (x) {
      return S.ouvertes.has(x.cle)
        ? [x.cle, x.titre, x.ids.map(function (id) { return [id, couleurJoueur(proprietaire(id))]; })]
        : [x.titre, x.ids.length];
    })]);
    if (signature === S.signatureQuetes) return;
    S.signatureQuetes = signature;
    var box = $('quetes');
    var focus = box.contains(document.activeElement) ? document.activeElement : null;
    var focusCle = focus ? focus.getAttribute('data-cle') : null;
    oublierCerne('quetes');
    box.textContent = '';
    J.sections.forEach(function (sec) {
      var items = visibles.filter(function (x) { return x.section === sec.id; });
      if (!items.length) return;
      var nb = items.filter(function (x) { return faites.has(x.cle); }).length;
      var replie = S.replies.has(sec.id);
      box.appendChild(el('h3', {}, [el('button', {
        type: 'button', classe: 'section-quetes', 'data-cle': 's-' + sec.id, 'aria-expanded': replie ? 'false' : 'true',
        onclick: function () {
          if (S.replies.has(sec.id)) S.replies.delete(sec.id); else S.replies.add(sec.id);
          rendreQuetes();
        }
      }, [el('span', { classe: 'fleche', texte: replie ? '▸' : '▾' }), T('section.' + sec.id) + ' ',
        el('span', { classe: 'petit', texte: nb + ' / ' + items.length })])]));
      if (replie) return;
      var ul = el('ul', { classe: 'quetes' });
      items.forEach(function (x) {
        var fait = faites.has(x.cle);
        var barre = el('span', { classe: 'barre' }, [el('span', { classe: 'avance' })]);
        barre.firstChild.style.width = (100 * x.ids.length / Math.max(1, x.total)) + '%';
        if (x.couleur) barre.firstChild.style.backgroundColor = x.couleur;
        var tete = el('button', {
          type: 'button', classe: 'quete-tete', 'data-cle': x.cle, 'aria-expanded': S.ouvertes.has(x.cle) ? 'true' : 'false',
          onclick: function () { ouvrirQuete(S.ouvertes.has(x.cle) ? null : x.cle); }
        }, [
          x.marque ? x.marque() : null,
          el('span', { classe: 'quete-titre', texte: x.court || x.titre, title: x.detail || null }),
          x.sous ? el('span', { classe: 'quete-sous', texte: x.sous }) : null,
          el('span', { classe: 'quete-compte', texte: (fait ? '✓ ' : '') + x.ids.length + ' / ' + x.total }),
          barre
        ]);
        var li = el('li', { classe: fait ? 'faite' : '' }, [tete]);
        if (S.ouvertes.has(x.cle) && SPECTATEUR) {
          if (x.detail) li.appendChild(el('div', { classe: 'quete-noms' }, [el('p', { classe: 'petit', texte: x.detail.charAt(0).toUpperCase() + x.detail.slice(1) + '.' })]));
        } else if (S.ouvertes.has(x.cle)) {
          var noms = x.ids.map(function (id) { return S.nomParId.get(id); })
            .sort(function (a, b) { return a.n.localeCompare(b.n, 'fr'); });
          var det = el('div', { classe: 'quete-noms' }, noms.length ? noms.map(function (n) {
            return el('button', etendre({
              type: 'button', classe: 'quete-nom',
              onclick: function () { S.carte.centrerSur(n.i, true); }
            }, survolCerne([n.i], 'quetes')), [puce(couleurJoueur(proprietaire(n.i))), n.n]);
          }) : [el('span', { classe: 'petit', texte: T('quete.aucun') })]);
          if (x.detail) det.insertBefore(el('p', { classe: 'petit', texte: x.detail.charAt(0).toUpperCase() + x.detail.slice(1) + '.' }), det.firstChild);
          li.appendChild(det);
        }
        ul.appendChild(li);
      });
      box.appendChild(ul);
    });
    if (focusCle !== null) {
      var cible = box.querySelector('[data-cle="' + focusCle + '"]');
      if (cible) cible.focus({ preventScroll: true });
    }
  }

  /* ---- palmarès : pour chaque catégorie du jeu, les joueurs qui y ont le plus de points (5 premiers) */

  var PALMARES_TOP = 5;
  function etatPalmares() {
    if (!J.palmares) return [];
    var cats = J.palmares.categories();
    var points = new Map();   // cle → Map joueur → points
    cats.forEach(function (c) { points.set(c.cle, new Map()); });
    S.actifs.forEach(function (a, id) {
      var n = S.nomParId.get(id), p = proprietaire(id);
      if (!n || p === null) return;
      J.palmares.compter(n, function (cle, v) {
        var m = points.get(cle);
        if (m) m.set(p, (m.get(p) || 0) + v);
      });
    });
    cats.forEach(function (c) {
      var rangs = [];
      points.get(c.cle).forEach(function (v, p) { if (v > 0) rangs.push({ p: p, v: v }); });
      rangs.sort(function (x, y) { return (y.v - x.v) || nomJoueur(x.p).localeCompare(nomJoueur(y.p), LOCALE); });
      c.top = rangs.slice(0, PALMARES_TOP);
    });
    return cats;
  }

  /** Score avec son unité : T(cle + '.1') pour 1 s'il existe (« 1 lieu »), sinon T(cle) (« 12 lieux »). */
  function unite(cle, v) {
    var un = T(cle + '.1', { n: nombre(v) });
    return v === 1 && un !== cle + '.1' ? un : T(cle, { n: nombre(v) });
  }

  /** Vue Palmarès de l'onglet Quêtes (#palmares) : recalculée seulement quand elle est affichée. */
  function rendrePalmaresVue() {
    var box = $('palmares');
    if (!box || box.hidden || $('panneau-quetes').hidden) return;
    var palm = etatPalmares();
    var signature = JSON.stringify([Array.from(S.replies), moiId(), palm.map(function (c) {
      return S.replies.has('p-' + c.section) ? c.cle : [c.cle, c.top.map(function (r) { return [r.p, r.v, nomJoueur(r.p), couleurJoueur(r.p)]; })];
    })]);
    if (signature === S.signaturePalmares) return;
    S.signaturePalmares = signature;
    box.textContent = '';
    J.sections.forEach(function (sec) {
      var cats = palm.filter(function (c) { return c.section === sec.id; });
      if (!cats.length) return;
      var cle = 'p-' + sec.id, replie = S.replies.has(cle);
      box.appendChild(el('h3', {}, [el('button', {
        type: 'button', classe: 'section-quetes', 'data-cle': cle, 'aria-expanded': replie ? 'false' : 'true',
        onclick: function () {
          if (S.replies.has(cle)) S.replies.delete(cle); else S.replies.add(cle);
          rendrePalmaresVue();
          var b = box.querySelector('[data-cle="' + cle + '"]');
          if (b) b.focus({ preventScroll: true });
        }
      }, [el('span', { classe: 'fleche', texte: replie ? '▸' : '▾' }), T('section.' + sec.id) + ' ',
        el('span', { classe: 'petit', texte: String(cats.length) })])]));
      if (!replie) box.appendChild(rendrePalmares(cats));
    });
  }

  function rendrePalmares(cats) {
    var moi = moiId();
    return el('div', { classe: 'palmares' }, cats.map(function (c) {
      var corps = c.top.length ? el('ol', { classe: 'palmares-top' }, c.top.map(function (r, k) {
        return el('li', { classe: r.p === moi ? 'moi' : '' }, [
          el('span', { classe: 'rang', texte: String(k + 1) }), puce(couleurJoueur(r.p)),
          el('span', { classe: 'palmares-nom', texte: nomJoueur(r.p) + (r.p === moi ? ' (' + T('vous') + ')' : '') }),
          el('span', { classe: 'palmares-score', texte: unite(c.unite, r.v) })
        ]);
      })) : el('p', { classe: 'petit palmares-vide', texte: T('palmares.personne') });
      return el('section', { classe: 'palmares-cat' }, [
        el('h4', { texte: c.titre, title: c.detail || null }),
        c.sous ? el('p', { classe: 'palmares-sous', texte: c.sous }) : null, corps
      ]);
    }));
  }

  /**
   * Une seule quête ouverte à la fois (cle, ou null pour fermer). Une quête qui a un focus (ligne, département,
   * vallée…) : la carte ne garde que ses lieux et se cadre dessus, avec une pastille en haut à gauche. Les familles de
   * noms n'en ont pas : montrer où sont leurs lieux donnerait la réponse.
   */
  function ouvrirQuete(cle) {
    S.ouvertes = new Set(cle === null ? [] : [cle]);
    oublierCerne('quetes');
    rendreQuetes();
    var x = cle === null ? null : etatQuetes().find(function (y) { return y.cle === cle; });
    var focus = x && x.focus ? x.focus : null;
    S.carte.focaliser(focus, true);
    $('pastille-quete').hidden = !focus;
    if (!focus) return;
    var tete = $('pastille-quete-tete');
    tete.textContent = '';
    if (x.marque) tete.appendChild(x.marque());
    tete.appendChild(document.createTextNode(x.court || x.titre));
  }

  /* ------------------------------------------------------------------ actions */

  function message(texte, type) {
    var m = $('message');
    m.textContent = texte;
    m.className = 'message ' + (type || '');
  }

  function secouer() {
    var f = $('saisie');
    f.classList.remove('secoue');
    void f.offsetWidth;
    f.classList.add('secoue');
  }

  function soumettre(ev) {
    ev.preventDefault();
    if (S.envoi || !S.pret) return;
    var champ = $('champ'), brut = champ.value.trim();
    var k = normaliser(brut);
    if (!k) return;
    var id = J.chercher ? J.chercher(k) : S.cles.get(k);
    if (id === undefined) {
      message(T('msg.inconnu', { nom: brut }), 'erreur');
      secouer();
      champ.select();
      return;
    }
    var n = S.nomParId.get(id), a = S.actifs.get(id);
    if (a) {
      var p = resoudre(a.p);
      message(T('msg.deja', { nom: n.n, joueur: p === moiId() ? T('vous') : nomJoueur(p), quand: quand(a.t) }), 'info');
      S.carte.centrerSur(id);
      clignoter(id);
      champ.select();
      return;
    }
    if (quotaAtteint()) {
      messageLimite();
      secouer();
      return;
    }
    S.envoi = true;
    poster('ajouter', { nom: id }).then(function (r) {
      S.envoi = false;
      if (r.ok) {
        champ.value = '';
        message(J.messageOk(n), 'ok');
        return synchro().then(function () {
          S.carte.centrerSur(id);
          S.carte.onde(id, couleurJoueur(moiId()));
        });
      }
      if (r.statut === 409 && r.d.joueur) {
        return synchro().then(function () {
          message(T('msg.deja', { nom: n.n, joueur: nomJoueur(r.d.joueur), quand: quand(r.d.quand) }), 'info');
        });
      }
      if (r.statut === 429) {
        messageLimite();
        secouer();
        return synchro();
      }
      message(r.d.erreur || T('msg.erreur'), 'erreur');
    });
  }

  function clignoter(id) {
    surligner([id]);
    setTimeout(function () { if (S.carte.surbrillance.has(id)) surligner([]); }, 1600);
  }

  function retirer(id) {
    var n = S.nomParId.get(id);
    poster('retirer', { nom: id }).then(function (r) {
      if (r.ok) {
        message(T('msg.retire', { nom: n.n }), 'info');
        synchro();
      } else {
        message(r.d.erreur || T('msg.erreur'), 'erreur');
      }
    });
  }

  function choisirCouleur(i) {
    basculerPanneau('nuancier', false);
    poster('joueur', { couleur: i }).then(function (r) {
      if (!r.ok) message(r.d.erreur || T('msg.erreur'), 'erreur');
      synchro();
    });
  }

  function changerPseudo() {
    var champ = $('pseudo');
    var j = moiId() !== null ? S.joueurs.get(moiId()) : null;
    var actuel = j && j.p ? j.p : '';
    var v = champ.value.trim();
    if (v === actuel) return;
    poster('joueur', { pseudo: v }).then(function (r) {
      if (!r.ok) {
        message(r.d.erreur || T('msg.erreur'), 'erreur');
        champ.value = actuel;
      }
      synchro();
    });
  }

  function afficherTitre() {
    $('titre').textContent = S.titre || CONFIG.sansTitre;
    $('titre').classList.toggle('sans-titre', !S.titre);
    document.title = S.titre ? S.titre + ' — ' + CONFIG.site : CONFIG.site;
  }

  function editerTitre() {
    if (SPECTATEUR) return;
    var f = $('titre-form'), c = $('titre-champ');
    c.value = S.titre;
    $('titre').hidden = true;
    f.hidden = false;
    c.focus();
    c.select();
  }

  function finirTitre(garder) {
    var f = $('titre-form'), c = $('titre-champ');
    if (f.hidden) return;
    f.hidden = true;
    $('titre').hidden = false;
    var v = c.value.trim();
    if (!garder || v === S.titre) return;
    S.titre = v;
    afficherTitre();
    poster('titre', { titre: v }).then(function (r) {
      if (!r.ok) message(r.d.erreur || T('msg.erreur'), 'erreur');
      synchro();
    });
  }

  function reprendre(code) {
    var mesNoms = 0, moi = moiId();
    S.actifs.forEach(function (a) { if (resoudre(a.p) === moi) mesNoms++; });
    if (S.moi && S.moi.code === code.toUpperCase()) {
      message(T('msg.meme_code'), 'info');
      return Promise.resolve();
    }
    if (mesNoms > 0 && !window.confirm(T('msg.confirmer_fusion', { n: mesNoms }))) {
      return Promise.resolve();
    }
    return poster('code', { code: code }).then(function (r) {
      if (!r.ok) {
        message(r.d.erreur || T('msg.erreur'), 'erreur');
        return;
      }
      message(T('msg.repris'), 'ok');
      $('code-champ').value = '';
      return synchro();
    });
  }

  /*
   * Annonce épique, quand un défi est rempli (par n'importe quel joueur) : à la manière de la mort d'un boss dans
   * Dark Souls, une bande sombre traverse l'écran et le titre (« LIGNE REMPLIE »…) s'affiche en grand, doré, en
   * grossissant lentement, puis tout s'efface. Plusieurs défis remplis d'un coup passent l'un après l'autre.
   * Selon le jeu : pour tout le monde, ou en option (case en bas de l'onglet Quêtes, gardée dans le navigateur).
   */
  var DUREE_EPIQUE = 5600;
  var fileEpique = [], epiqueEnCours = false;
  var CLE_EPIQUE = 'cartes_epique_' + CONFIG.jeu;

  function lireOptionEpique() {
    // activée par défaut : seul un « 0 » enregistré (case décochée) la coupe
    try { return window.localStorage.getItem(CLE_EPIQUE) !== '0'; } catch (e) { return true; }
  }

  function ecrireOptionEpique(oui) {
    try { window.localStorage.setItem(CLE_EPIQUE, oui ? '1' : '0'); } catch (e) { /* stockage indisponible */ }
  }

  function annonceEpique(titre, sousTitre) {
    fileEpique.push([titre, sousTitre]);
    if (!epiqueEnCours) epiqueSuivante();
  }

  function epiqueSuivante() {
    var s = fileEpique.shift();
    if (s === undefined) { epiqueEnCours = false; return; }
    epiqueEnCours = true;
    var o = $('epique');
    $('epique-texte').textContent = s[0];
    $('epique-halo').textContent = s[0];
    $('epique-sous').textContent = s[1];
    o.hidden = false;
    o.classList.remove('joue');
    void o.offsetWidth;  // relance l'animation
    o.classList.add('joue');
    setTimeout(function () {
      o.classList.remove('joue');
      o.hidden = true;
      setTimeout(epiqueSuivante, 300);
    }, DUREE_EPIQUE);
  }

  function notifier(texte) {
    var n = el('div', { classe: 'notification', texte: texte });
    $('notifications').appendChild(n);
    setTimeout(function () { n.classList.add('sort'); }, 3600);
    setTimeout(function () { n.remove(); }, 4200);
  }

  /** Ouvre ou ferme le nuancier ou le panneau « Autre appareil » (un seul à la fois). */
  function basculerPanneau(id, ouvrir) {
    var boutons = { nuancier: 'ma-couleur', appareil: 'bouton-appareil' };
    Object.keys(boutons).forEach(function (k) {
      var o = k === id ? (ouvrir === undefined ? $(k).hidden : ouvrir) : false;
      $(k).hidden = !o;
      $(boutons[k]).setAttribute('aria-expanded', o ? 'true' : 'false');
    });
  }

  /* ---- rejeu */

  function rejouer() {
    if (S.rejeu) { arreterRejeu(); return; }
    var evs = S.evenements.slice();
    if (!evs.length) return;
    var duree = Math.min(60000, Math.max(5000, evs.length * 110));
    S.rejeu = { evs: evs, i: 0, actifs: new Map(), t0: performance.now(), duree: duree };
    $('rejeu').classList.add('en-cours');
    $('rejeu').title = T('rejeu.arreter');
    $('rejeu').setAttribute('aria-label', T('rejeu.arreter'));
    $('pastille-rejeu').hidden = false;
    $('barre-rejeu').hidden = false;
    var pas = function () {
      var r = S.rejeu;
      if (!r) return;
      var u = Math.min(1, (performance.now() - r.t0) / r.duree);
      var cible = Math.round(u * r.evs.length);
      while (r.i < cible) {
        var e = r.evs[r.i++];
        if (e[1] === 1) r.actifs.set(e[2], { p: e[3], t: e[4], e: e[0] });
        else r.actifs.delete(e[2]);
      }
      var dernier = r.evs[Math.max(0, r.i - 1)];
      $('pastille-rejeu').textContent = T('rejeu.compte', { date: new Date(dernier[4] * 1000).toLocaleString(LOCALE,
        { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), n: nombre(J.compteurs[0].valeur(r.actifs)) });
      $('barre-rejeu-avance').style.width = (100 * u) + '%';
      majCarte();
      if (u < 1) requestAnimationFrame(pas);
      else setTimeout(function () { if (S.rejeu === r) arreterRejeu(); }, 1500);
    };
    requestAnimationFrame(pas);
  }

  function arreterRejeu() {
    S.rejeu = null;
    $('rejeu').classList.remove('en-cours');
    $('rejeu').title = TITRE_REJEU;
    $('rejeu').setAttribute('aria-label', TITRE_REJEU);
    $('pastille-rejeu').hidden = true;
    $('barre-rejeu').hidden = true;
    rendre();
  }

  /* ---- plein écran */

  function basculerPleinEcran() {
    var b = document.body;
    if (b.classList.contains('plein-ecran')) {
      b.classList.remove('plein-ecran');
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen();
    } else {
      b.classList.add('plein-ecran');
      var d = document.documentElement;
      if (d.requestFullscreen) d.requestFullscreen().catch(function () {});
    }
    $('plein-ecran').setAttribute('aria-pressed', b.classList.contains('plein-ecran') ? 'true' : 'false');
  }

  /* ------------------------------------------------------------------ démarrage */

  function installer() {
    $('saisie').addEventListener('submit', soumettre);
    ['tri', 'filtre-joueur'].concat(J.filtres.map(function (f) { return 'filtre-' + f.id; }))
      .forEach(function (id) { $(id).addEventListener('change', rendreListe); });
    // vue Quêtes ou Palmarès de l'onglet Quêtes
    document.querySelectorAll('input[name="vue-quetes"]').forEach(function (r) {
      r.addEventListener('change', function () {
        var palm = this.value === 'palmares';
        $('palmares').hidden = !palm;
        $('quetes').hidden = palm;
        if ($('quetes-filtre')) $('quetes-filtre').hidden = palm;
        if (palm && S.ouvertes.size) ouvrirQuete(null);
        S.signaturePalmares = null;
        rendreQuetes();
      });
    });
    if ($('quetes-filtre')) {
      $('quetes-filtre').addEventListener('change', function () {
        S.filtreQuetes = this.value;
        if (S.filtreQuetes !== '') (J.filtreQuetes.deplier || []).forEach(function (s) { S.replies.delete(s); });
        rendreQuetes();
      });
    }
    document.querySelectorAll('.onglets button').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('.onglets button').forEach(function (x) {
          var actif = x === b;
          x.setAttribute('aria-selected', actif ? 'true' : 'false');
          $('panneau-' + x.dataset.onglet).hidden = !actif;
        });
        if (b.dataset.onglet !== 'quetes' && S.ouvertes.size) ouvrirQuete(null);
        if (b.dataset.onglet === 'quetes') rendrePalmaresVue();   // pas recalculé tant que l'onglet est caché
      });
    });
    S.triClassement = J.colonnes[0];
    document.querySelectorAll('.classement th button').forEach(function (b) {
      b.addEventListener('click', function () {
        S.triClassement = b.dataset.tri;
        document.querySelectorAll('.classement th button').forEach(function (x) { x.classList.toggle('actif', x === b); });
        rendreJoueurs();
      });
    });
    $('ma-couleur').addEventListener('click', function () { basculerPanneau('nuancier'); });
    $('bouton-appareil').addEventListener('click', function () { basculerPanneau('appareil'); });
    document.querySelectorAll('.langue[data-langue]').forEach(function (b) {
      b.addEventListener('click', function () {
        document.cookie = 'cartes_lang=' + b.dataset.langue + '; path=/; max-age=31536000; SameSite=Lax';
        location.reload();
      });
    });
    $('pseudo').addEventListener('change', changerPseudo);
    $('pseudo').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('pseudo').blur(); } });
    $('titre').addEventListener('click', editerTitre);
    $('titre').addEventListener('keydown', function (e) { if (e.key === 'Enter') editerTitre(); });
    $('titre-form').addEventListener('submit', function (e) { e.preventDefault(); finirTitre(true); });
    $('titre-champ').addEventListener('blur', function () { finirTitre(true); });
    $('titre-champ').addEventListener('keydown', function (e) { if (e.key === 'Escape') finirTitre(false); });
    $('code-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var v = $('code-champ').value.trim();
      if (v) reprendre(v);
    });
    $('pastille-fermer').addEventListener('click', function () { basculerFiltre(S.filtreJoueur); });
    $('pastille-quete-fermer').addEventListener('click', function () { ouvrirQuete(null); });
    $('zoom-plus').addEventListener('click', function () { S.carte.zoomer(1.8); });
    $('zoom-moins').addEventListener('click', function () { S.carte.zoomer(1 / 1.8); });
    $('zoom-tout').addEventListener('click', function () { S.carte.vueEnsemble(true); });
    $('plein-ecran').addEventListener('click', basculerPleinEcran);
    $('rejeu').addEventListener('click', rejouer);
    document.addEventListener('fullscreenchange', function () {
      if (!document.fullscreenElement) {
        document.body.classList.remove('plein-ecran');
        $('plein-ecran').setAttribute('aria-pressed', 'false');
      }
    });
    if ($('opt-epique')) {
      S.epique = lireOptionEpique();
      $('opt-epique').checked = S.epique;
      $('opt-epique').addEventListener('change', function () {
        S.epique = this.checked;
        ecrireOptionEpique(S.epique);
        if (S.epique) annonceEpique(T('epique.titre'), T('epique.apercu'));  // aperçu
      });
    }

    // une frappe hors de tout champ va dans le champ de saisie
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && (!$('nuancier').hidden || !$('appareil').hidden)) {
        basculerPanneau(null);
        return;
      }
      if (e.key === 'Escape' && document.body.classList.contains('plein-ecran') && !document.fullscreenElement) {
        document.body.classList.remove('plein-ecran');
        $('plein-ecran').setAttribute('aria-pressed', 'false');
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1) return;
      var t = e.target, tag = t && t.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
      if ((tag === 'BUTTON' || tag === 'SUMMARY' || tag === 'A') && (e.key === ' ' || e.key === 'Enter')) return;
      if (tag === 'LI' || tag === 'TR') { if (e.key === ' ') return; }
      if (!$('champ').disabled) $('champ').focus();
    });

    document.addEventListener('visibilitychange', function () { if (!document.hidden) synchro(); });
    setInterval(function () { if (!document.hidden) synchro(); }, 2000);
    setInterval(rendreQuota, 30000);
  }

  function demarrer(ref, fond) {
    S.ref = ref;
    J.preparer(ref);
    ref.noms.forEach(function (n) {
      S.nomParId.set(n.i, n);
      n.k.forEach(function (k) { S.cles.set(k, n.i); });
    });
    J.compteurs.forEach(function (c) { $('nb-' + c.id + '-total').textContent = nombre(c.total); });
    (J.sections || []).forEach(function (s) { if (s.replie) S.replies.add(s.id); });

    fond.version = '?v=' + CONFIG.version;
    fond.base = CONFIG.base;
    S.carte = new window.Carte($('carte'), fond, ref);
    window.cartesCarte = S.carte; // pour les tests
    if (SPECTATEUR) {
      // aucun nom sur la carte : pas d'étiquettes des lieux trouvés ; l'infobulle ne dit que le joueur
      S.carte._etiquettes = function () {};
      S.carte.onClic = function () {};
      S.carte.onSurvol = function (id, x, y) {
        var b = $('infobulle'), a = id === null || id === undefined ? null : S.actifs.get(id);
        if (!a) { b.hidden = true; return; }
        b.textContent = '';
        b.appendChild(el('span', {}, [puce(couleurJoueur(resoudre(a.p))), ' ' + T('spectateur.trouve_par', { joueur: nomJoueur(resoudre(a.p)) })]));
        b.hidden = false;
        var w = b.offsetWidth, zone = b.parentElement.getBoundingClientRect();
        b.style.left = Math.max(4, Math.min(zone.width - w - 4, x + 12)) + 'px';
        b.style.top = Math.max(4, y - 10 - b.offsetHeight) + 'px';
      };
      $('chargement').hidden = true;
      synchro();
      return;
    }
    S.carte.onClic = function (id) {
      var li = document.querySelector('#liste li[data-id="' + id + '"]');
      if (li) {
        li.scrollIntoView({ block: 'nearest' });
        li.classList.add('eclair');
        setTimeout(function () { li.classList.remove('eclair'); }, 1200);
      }
      clignoter(id);
    };
    S.carte.onSurvol = function (id, x, y) {
      var b = $('infobulle');
      if (id === null || id === undefined) { b.hidden = true; return; }
      var n = S.nomParId.get(id), a = S.rejeu ? S.rejeu.actifs.get(id) : S.actifs.get(id);
      b.textContent = '';
      b.appendChild(el('strong', { texte: n.n }));
      J.infobulle(n, b);
      if (a) b.appendChild(el('span', { classe: 'petit', texte: T('trouve_par', { joueur: nomJoueur(resoudre(a.p)), quand: quand(a.t) }) }));
      b.hidden = false;
      var w = b.offsetWidth, zone = b.parentElement.getBoundingClientRect();
      b.style.left = Math.max(4, Math.min(zone.width - w - 4, x + 12)) + 'px';
      b.style.top = Math.max(4, y - 10 - b.offsetHeight) + 'px';
    };
    $('chargement').hidden = true;

    synchro().then(function () {
      if (CODE_URL) reprendre(CODE_URL);
    });
  }

  // lien personnel /JETON?code=XXXX-XXXX : le code quitte aussitôt la barre d'adresse (de même que ?ancien=0, retour
  // d'une recherche de joueur sur l'ancien domaine du jeu)
  var PARAMS_URL = new URLSearchParams(location.search);
  var CODE_URL = PARAMS_URL.get('code');
  if (CODE_URL !== null || PARAMS_URL.has('ancien')) history.replaceState(null, '', location.pathname);

  /** Outils donnés à la description du jeu. */
  var P = {
    CONFIG: CONFIG, S: S, T: T, $: $, el: el, nombre: nombre, puce: puce, contraste: contraste, complet: complet,
    quand: quand, heureLocale: heureLocale, resoudre: resoudre, nomJoueur: nomJoueur, couleurJoueur: couleurJoueur,
    proprietaire: proprietaire
  };

  window.Partie = {
    /** Lance la page : fabrique(P) renvoie la description du jeu (voir l'en-tête de ce fichier). */
    lancer: function (fabrique) {
      J = fabrique(P);
      J.tris = J.tris || {};
      J.filtres = J.filtres || [];
      installer();
      var v = '?v=' + CONFIG.version;
      Promise.all(CONFIG.donnees.map(function (f) {
        return fetch(CONFIG.base + 'data/' + f + v).then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + f);
          return r.json();
        });
      })).then(function (d) { demarrer(d[0], d[1]); }).catch(function (e) {
        $('chargement').textContent = T('chargement.erreur');
        if (window.console) console.error(e);
      });
    }
  };
})();
