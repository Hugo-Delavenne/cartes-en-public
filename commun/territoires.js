/* Moteur « territoires » : page de jeu des jeux de communes d'un pays (Communes en commun pour la France).
 * Ce qui est propre au pays vient du jeu : réglages et textes (#territoire, tirés de jeu.php et lang/ par
 * noyau/vues/territoires.php), quêtes et familles de noms du palmarès (assets/pays.js : window.TERRITOIRE_PAYS),
 * données (data/ du jeu). Bibliothèques (d3, jsPDF, QR code, polices du PDF) : commun/lib.
 * Le navigateur garde le référentiel (data/communes.json) et transforme un nom tapé en codes de communes ;
 * le serveur garde la partie. Toutes les 2 s, la page demande les événements d'id > dernier connu.
 * Vue spectateur (body data-spectateur) : la page demande /s/SPECTATEUR/etat (mêmes événements, sans joueur de
 * l'appareil ni limite) ; ni saisie, ni liste, rejeu ou PDF, ni notification, et aucun nom de commune affiché.
 * Le serveur donne aussi la version du site : une page plus ancienne se recharge (checkVersion). */
(() => {
  'use strict';

  const body = document.body;
  const TOKEN = body.dataset.token;
  const BASE = body.dataset.base || '';   // dossier du jeu (/jeux/communes) : assets/ et data/
  const VERSION = body.dataset.v || '1';
  const PALETTE = parseInt(body.dataset.palette, 10) || 20;
  const API = `/${TOKEN}`;               // requêtes de la partie : /JETON/… (Cartes en commun)
  const SPECTATOR = body.dataset.spectateur || '';   // jeton de la vue spectateur, ou ''
  const VPAGE = body.dataset.vpage || '';            // version du site quand la page a été servie
  const LIBS = `${body.dataset.libs || '/commun/lib'}`, VLIBS = body.dataset.vlibs || '1';   // bibliothèques communes
  // pays : réglages de jeu.php et textes de lang/ (noyau/vues/territoires.php)
  const CFG = JSON.parse(document.getElementById('territoire').textContent);
  const SITE = CFG.site, T = CFG.textes;
  // Langue de la page (fr, en) : textes du moteur dans CFG.t (noyau/lang/<langue>.php, clé territoires).
  // L(clé, valeurs) : {x} remplacé par valeurs.x (nombres formatés) ; [singulier, pluriel] choisi selon valeurs.n.
  // LP : même chose en morceaux pour toast(), les valeurs en gras.
  const EN = CFG.langue === 'en', LOC = CFG.locale || 'fr-FR', TX = CFG.t || {};
  const PCT = EN ? '%' : ' %';
  // territoire.sans_chiffres (Groland) : ni population ni surface nulle part ; chaque commune compte pour 1
  const SANS = !!CFG.sansChiffres;
  const pluriel = (n) => (EN ? n !== 1 : Math.abs(n) >= 2);
  const forme = (k, v) => {
    const s = TX[k];
    if (s === undefined) return k;
    return Array.isArray(s) ? s[typeof v.n === 'number' && pluriel(v.n) ? 1 : 0] : s;
  };
  const valeur = (x) => (typeof x === 'number' ? new Intl.NumberFormat(LOC).format(x) : String(x));
  const L = (k, v = {}) => forme(k, v).replace(/\{(\w+)\}/g, (m, x) => (x in v ? valeur(v[x]) : m));
  const LP = (k, v = {}) => forme(k, v).split(/(\{\w+\})/).filter(Boolean)
    .map((t) => { const m = /^\{(\w+)\}$/.exec(t); return m && m[1] in v ? { b: valeur(v[m[1]]) } : t; });
  const HORS = new Set(CFG.horsSurface || []);   // départements dont la surface ne compte pas (outre-mer en France)
  const CODES_DEPS = CFG.codesDeps !== false;     // « Ain (01) » ; sinon le nom seul (préfectures du Japon)
  const POLL_MS = 2000;
  const REPLAY_STEP_MS = 90;     // vitesse fixe du rejeu : une saisie toutes les 90 ms
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const COLOR_NAMES = TX.couleurs || [];

  const fmt = new Intl.NumberFormat(LOC);
  const fmtPct = new Intl.NumberFormat(LOC, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const fmtTime = new Intl.DateTimeFormat(LOC, { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
  const fmtDay = new Intl.DateTimeFormat(LOC, { timeZone: 'Europe/Paris', day: 'numeric', month: 'short' });
  const fmtDayKey = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' });
  const fmtFull = new Intl.DateTimeFormat(LOC, { timeZone: 'Europe/Paris', dateStyle: 'full', timeStyle: 'medium' });
  const fmtHour = new Intl.DateTimeFormat(LOC, { timeZone: 'Europe/Paris', hour: 'numeric' });

  const fmt0 = new Intl.NumberFormat(LOC, { maximumFractionDigits: 0 });
  const fmt1 = new Intl.NumberFormat(LOC, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const fmt2 = new Intl.NumberFormat(LOC, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmt3 = new Intl.NumberFormat(LOC, { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  const fmtN = [fmt0, fmt1, fmt2, fmt3];
  // surface en hectares -> nombre de km² lisible (moins de décimales quand c'est grand)
  function km2(ha) {
    const k = ha / 100;
    return (k >= 100 ? fmt0 : k >= 10 ? fmt1 : fmt2).format(k);
  }
  // pourcentage avec assez de décimales pour départager les joueurs ; '—' si la base est nulle.
  // extra : décimales en plus (1 pour les surfaces, qui tombent trop souvent à égalité sinon)
  function pctFine(part, whole, extra = 0) {
    if (!whole) return '—';
    const v = (100 * part) / whole;
    if (v === 0) return `0${PCT}`;
    const d = (v < 1 ? 2 : 1) + extra;
    if (v < Math.pow(10, -d)) return `< ${fmtN[d].format(Math.pow(10, -d))}${PCT}`;
    return `${fmtN[d].format(v)}${PCT}`;
  }
  const AREA_EXTRA = 1;
  const areaText = (ha) => (ha === null ? L('surface_inconnue') : `${km2(ha)} km²`);

  const $ = (id) => document.getElementById(id);
  const input = $('commune-input'), form = $('sign-form'), sign = $('sign'), feedback = $('feedback'), hint = $('hint');
  const listEl = $('list'), emptyEl = $('empty'), listScroll = $('list-scroll');
  const tip = $('tip');
  const titleInput = $('game-title'), pseudoInput = $('me-pseudo'), meSwatch = $('me-swatch'), meNote = $('me-note');
  const meColorBtn = $('me-color'), paletteEl = $('palette');

  // ---------- normalisation des noms ----------
  // sans casse, accents ni ponctuation ; abréviations du pays développées, dans l'ordre de jeu.php (comme name_key()
  // dans noyau/territoires.php)
  const ABBR = (CFG.abreviations || []).map(([court, long]) => [new RegExp(`\\b${court}\\b`, 'g'), long]);
  function norm(s) {
    let k = s.toLowerCase()
      .replace(/œ/g, 'oe').replace(/æ/g, 'ae')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim();
    for (const [re, long] of ABBR) k = k.replace(re, long);
    return k;
  }
  // Pays (assets/pays.js du jeu) : quêtes, familles de noms, et éventuellement sa saisie (saisie.entree(texte) :
  // clés à chercher, dans l'ordre ; saisie.inconnu(texte) : message pour un nom qui n'est pas une commune) et son
  // affichage (affichage.modes : écritures au choix du joueur, la première par défaut ; affichage.nom(c, mode),
  // affichage.groupe(c, mode) : nom d'une commune, d'un groupe d'homonymes ; affichage.info(c) : infobulle). Sans
  // saisie propre : norm() ; sans affichage propre : le nom de la commune.
  const PAYS = window.TERRITOIRE_PAYS({ norm, langue: EN ? 'en' : 'fr' });
  const SAISIE = PAYS.saisie || null;
  const AFF = PAYS.affichage || null;
  const CLE_MODE = `territoire-noms-${CFG.jeu}`;     // écriture choisie, retenue par le navigateur
  let modeNoms = null;
  if (AFF) {
    let m = null;
    try { m = localStorage.getItem(CLE_MODE); } catch (_) { /* stockage indisponible : écriture par défaut */ }
    modeNoms = AFF.modes.some((x) => x.id === m) ? m : AFF.modes[0].id;
  }
  // Une commune a une clé (c.key : regroupe les homonymes dans la liste, compte les noms) et, s'il y en a d'autres
  // (data/communes.json, 9e colonne : kanji et lecture au Japon), d'autres clés pour la retrouver à la saisie.
  function trouver(text) {
    for (const k of (SAISIE ? SAISIE.entree(text) : [norm(text)])) if (index.has(k)) return index.get(k);
    return null;
  }
  // noms affichés (dans l'écriture choisie) ; préfecture avec ou sans code
  const nomLong = (c) => (AFF ? AFF.nom(c, modeNoms) : c.nom);
  const nomGroupe = (c) => (AFF ? AFF.groupe(c, modeNoms) : c.nom);
  const nomInfo = (c) => (AFF && AFF.info ? AFF.info(c) : nomLong(c));
  // préfecture qui porte le nom d'une commune pas encore trouvée (Hiroshima, Aomori… au Japon, si le pays le
  // demande : affichage.masquerDeps) : on n'écrit pas son nom, mais sa région et « ??? »
  const depsHomonymes = new Map();   // préfecture -> communes de même nom qu'elle
  let depsMasques = new Set();
  const depNom = (d) => (depsMasques.has(d) ? `${regions[deps[d][1]]}, ???` : deps[d][0]);
  const depCourt = (d) => (CODES_DEPS ? d : depNom(d));
  const depLong = (d) => (CODES_DEPS ? `${deps[d][0]} (${d})` : depNom(d));
  // recalcule les préfectures masquées ; vrai si elles ont changé
  function majMasques() {
    if (!depsHomonymes.size) return false;
    const m = new Set();
    for (const [d, list] of depsHomonymes) if (list.some((c) => !present.has(c.code))) m.add(d);
    if (m.size === depsMasques.size && [...m].every((d) => depsMasques.has(d))) return false;
    depsMasques = m;
    labelCache.clear();
    return true;
  }
  // groupe trouvé : son nom s'il n'a qu'une clé, sinon ce qui a été tapé (romaji qui réunit plusieurs noms)
  const nomSaisie = (group, text) => (group.every((m) => m.key === group[0].key) ? nomGroupe(group[0]) : text);

  // ---------- état ----------
  let regions = {}, deps = {};
  const byCode = new Map();      // code INSEE -> commune
  const index = new Map();       // nom normalisé -> [communes] par population décroissante
  const labelCache = new Map();  // nom normalisé -> Map(code -> région ou département)
  let TOTAL_POP = 0, TOTAL_N = 0, TOTAL_AREA = 0;
  const REG_POP = {}, REG_AREA = {};   // population et surface (qui compte) de chaque région
  let byPop = [];                      // toutes les communes, de la plus peuplée à la moins peuplée (indice)

  let players = new Map();       // id -> { id, n, color, pseudo }
  let me = null;                 // id du joueur de ce navigateur, ou null
  let gameTitle = '';
  let limit = null;              // { mode, gain, night, cap, left, next, reset, creuses } ou null (limit_info())
  let opens = null;              // ouverture programmée (ms, heure du serveur), ou null : partie ouverte
  let clockOffset = 0;           // heure serveur - heure locale (ms)
  let lastId = 0;                // dernier événement connu
  let metaLast = -1;             // « last » de la réponse dont on a appliqué joueurs et titre
  const present = new Map();     // code -> { eid, t, p }
  const journal = [];            // événements d'ajout et de retrait, dans l'ordre
  const pendingRemovals = new Set();
  let totalPop = 0, totalArea = 0;
  let booted = false;

  const rows = new Map();         // code -> ligne de la liste
  const byKey = new Map();        // nom normalisé -> Set(codes présents)
  const groupEls = new Map();     // nom normalisé -> bloc des homonymes (tri par date)
  const openGroups = new Set();   // blocs dépliés
  const dirtyKeys = new Set();    // noms dont le bloc est à remettre à jour
  let sortMode = 'recent';

  // ---------- démarrage ----------
  Promise.all([
    fetch(`${BASE}/data/communes.json?v=${VERSION}`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    fetch(`${BASE}/data/carte.json?v=${VERSION}`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
  ]).then(([data, carte]) => {
    regions = data.regions; deps = data.deps;
    for (const [code, nom, dep, pop, x, y, area, alt, cles] of data.communes) {
      const c = { code, nom, dep, reg: deps[dep][1], pop, x: x / 10, y: y / 10, key: cles ? cles[0] : norm(nom), area: area ?? null };
      if (alt) c.alt = alt;
      // surface qui compte dans le jeu : hors des départements hors_surface de jeu.php (en France : la métropole,
      // Corse comprise ; l'outre-mer vaut 0)
      c.surf = !HORS.has(dep);
      c.i = byCode.size;                       // rang dans communes.json (et voisins.json)
      c.score = SANS ? 1 : c.surf ? c.area || 0 : 0;
      TOTAL_AREA += c.score;
      REG_POP[c.reg] = (REG_POP[c.reg] || 0) + pop;
      REG_AREA[c.reg] = (REG_AREA[c.reg] || 0) + c.score;
      byCode.set(code, c);
      if (!cles) {
        if (!index.has(c.key)) index.set(c.key, []);
        index.get(c.key).push(c);
      } else {
        for (const k of cles) {
          if (!index.has(k)) index.set(k, []);
          index.get(k).push(c);
        }
      }
      TOTAL_POP += pop;
    }
    for (const g of index.values()) g.sort((a, b) => b.pop - a.pop || a.code.localeCompare(b.code));
    byPop = [...byCode.values()].sort((a, b) => b.pop - a.pop);
    TOTAL_N = byCode.size;
    if (AFF && AFF.masquerDeps) {
      for (const d of Object.keys(deps)) { const g = trouver(deps[d][0]); if (g) depsHomonymes.set(d, g); }
      majMasques();
    }
    buildMap(carte);
    buildDepFilter();
    buildPalette();
    return poll();
  }).then(() => {
    if (SPECTATOR) return;
    input.disabled = false;
    input.placeholder = L('saisie');
    updateQuota();
    claimFromLink();
    if (window.matchMedia('(min-width: 861px)').matches) input.focus({ preventScroll: true });
  }).catch((err) => {
    input.placeholder = L('indisponible');
    setFeedback('err', L('err.chargement', { msg: esc(err.message) }));
  });

  // ---------- réseau ----------
  async function getState() {
    const r = SPECTATOR
      ? await fetch(`/s/${SPECTATOR}/etat?jeu=${CFG.jeu}&apres=${lastId}`, { cache: 'no-store' })
      : await fetch(`${API}/etat?apres=${lastId}`, { credentials: 'same-origin', cache: 'no-store' });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || L('erreur_n', { n: String(r.status) }));
    return data;
  }
  async function post(action, payload) {
    let r;
    try {
      r = await fetch(`${API}/${action}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({ apres: lastId }, payload)),
      });
    } catch (_) {
      throw new Error(L('connexion'));
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      poll();
      throw new Error(data.error || L('erreur_n', { n: String(r.status) }));
    }
    applyState(data);
    return data;
  }

  let pollTimer = null, polling = false, pollAgain = false;
  async function poll() {
    clearTimeout(pollTimer);
    if (polling) { pollAgain = true; return; }
    polling = true;
    try {
      let more = true;
      while (more) {
        const s = await getState();
        applyState(s);
        more = s.more;
      }
      if (!booted) {
        flushDots();
        booted = true;
        if (depsHomonymes.size) { majMasques(); for (const [code, li] of rows) fillRow(li, code); }
        renderList();
        updateStats(true);
        scheduleQuests();          // après l'affichage : les quêtes ne retardent pas la saisie
      }
      setNet(true);
    } catch (err) {
      setNet(false);
      if (!booted) { polling = false; throw err; }
    }
    polling = false;
    if (pollAgain) { pollAgain = false; return poll(); }
    schedulePoll();
  }
  function schedulePoll() {
    clearTimeout(pollTimer);
    if (!document.hidden) pollTimer = setTimeout(poll, POLL_MS);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && booted) poll(); });
  function setNet(ok) { $('net').hidden = ok; }

  // ---------- application de l'état reçu ----------
  // Nouvelle version du site : rechargement à un moment calme (onglet caché, ou rien en cours de saisie), sinon un
  // bandeau le propose.
  let versionSeen = false;
  function checkVersion(v) {
    if (!v || !VPAGE || v === VPAGE || versionSeen) return;
    const el = document.activeElement;
    const busy = !document.hidden && el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.value !== ''
      && !el.readOnly && el.type !== 'radio';
    if (!busy) { versionSeen = true; location.reload(); return; }
    if ($('bandeau-version')) return;
    const b = document.createElement('div');
    b.className = 'bandeau-version';
    b.id = 'bandeau-version';
    b.setAttribute('role', 'status');
    const t = document.createElement('span');
    t.textContent = L('version');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = L('recharger');
    btn.addEventListener('click', () => location.reload());
    b.append(t, btn);
    document.body.appendChild(b);
  }

  function applyState(s) {
    checkVersion(s.version);
    clockOffset = s.now - Date.now();
    let metaChanged = false;
    if (s.last >= metaLast) {
      metaLast = s.last;
      metaChanged = applyMeta(s);
    }
    const live = booted;
    const othersAdds = [];   // pour les notifications : [{ p, t, codes }]
    let changed = false;
    for (const ev of s.events) {
      if (ev.id <= lastId) continue;
      lastId = ev.id;
      journal.push(ev);
      changed = true;
      if (ev.k === 'a') {
        addEntry(ev, live);
        if (live && ev.p !== me && !SPECTATOR) {   // vue spectateur : pas de notification (elle nomme la commune)
          const g = othersAdds[othersAdds.length - 1];
          if (g && g.p === ev.p && g.t === ev.t) g.codes.push(ev.c);
          else othersAdds.push({ p: ev.p, t: ev.t, codes: [ev.c] });
        }
      } else {
        const mine = pendingRemovals.delete(ev.c);
        removeEntry(ev.c, live);
        if (live && !mine && !SPECTATOR) {
          const c = byCode.get(ev.c);
          if (c) toast(null, [L('toast.retiree', { nom: nomLong(c), dep: depCourt(c.dep) })]);
        }
      }
    }
    lastId = Math.max(lastId, s.last);
    if (dirtyKeys.size) flushItems(live);
    for (const g of othersAdds) {
      const c = byCode.get(g.codes[0]);
      const p = players.get(g.p);
      if (!c) continue;
      const what = g.codes.length > 1 ? `${nomGroupe(c)} (${L('communes', { n: g.codes.length })})` : `${nomLong(c)} (${depCourt(c.dep)})`;
      toast(p ? p.color : null, LP('toast.trouve', { joueur: playerName(p), quoi: what }));
    }
    if (changed && booted) {
      updateEmpty();
      updateStats();
    }
    if (changed || metaChanged) {
      updatePlayersCount();
      if (!paletteEl.hidden) updatePalette();
      scheduleRanking();
      if (booted) scheduleQuests();
    }
  }

  function applyMeta(s) {
    // titre
    gameTitle = s.title || '';
    if (document.activeElement !== titleInput) titleInput.value = gameTitle;
    document.title = (s.title ? `${s.title} · ` : '') + SITE;

    // joueurs
    const playersKey = JSON.stringify([s.me, s.players, s.merged]);
    const playersChanged = playersKey !== lastPlayersKey;
    lastPlayersKey = playersKey;
    const before = players;
    players = new Map(s.players.map((p) => [p.id, p]));
    if (s.me !== me) {                // joueur de cet appareil changé (première commune, fusion) : boutons × à revoir
      me = s.me;
      for (const [code, li] of rows) fillRow(li, code);
    }
    for (const p of players.values()) {
      const old = before.get(p.id);
      if (old && (old.color !== p.color || old.pseudo !== p.pseudo)) refreshPlayerMarks(p.id);
    }
    // fusions (« Autre appareil ») : les ajouts déjà reçus d'un joueur fusionné passent à celui qui l'a reçu
    for (const [from, to] of s.merged || []) {
      if (mergedSeen.get(from) === to) continue;
      mergedSeen.set(from, to);
      reassign(from, to);
    }

    // limite
    limit = s.limit;
    opens = s.opens || null;
    updateMe();
    updatePalette();
    updateQuota();
    updatePlayersCount();
    return playersChanged;
  }
  let lastPlayersKey = '';
  const mergedSeen = new Map();
  function reassign(from, to) {
    for (const ev of journal) if (ev.p === from) ev.p = to;
    const keys = new Set();
    for (const [code, e] of present) {
      if (e.p !== from) continue;
      e.p = to;
      if (mapOwner.has(code)) { shownRemove(live, code, from); shownAdd(live, code, to); mapOwner.set(code, to); }
      const li = rows.get(code);
      if (li) fillRow(li, code);
      keys.add(byCode.get(code).key);
    }
    for (const key of keys) if (groupEls.has(key)) fillGroup(groupEls.get(key), key);
    if (booted && listPlayer !== null) renderList();      // liste filtrée par joueur : les communes ont changé de main
    if (mapPlayer === from) mapPlayer = to;
    if (mapPlayerHover === from) mapPlayerHover = to;
    markScene();
  }

  // Joueurs masqués : sans aucune commune, un joueur n'apparaît ni au classement ni dans le PDF
  // (sauf pour lui-même), et sa couleur et son pseudo sont libres pour les autres.
  function activePlayers() {
    const ids = new Set();
    for (const e of present.values()) ids.add(e.p);
    return ids;
  }
  function visiblePlayers() {
    const active = activePlayers();
    return [...players.values()].filter((p) => active.has(p.id) || p.id === me);
  }
  function updatePlayersCount() {
    const active = activePlayers();
    let n = 0;
    for (const p of players.values()) if (active.has(p.id)) n++;
    $('tab-players-n').textContent = fmt.format(n);
    updatePlayerFilter(active);
    // filtre de carte sur un joueur qui n'a plus de commune (fusionné, tout retiré) : on l'enlève
    if (mapPlayer !== null && !active.has(mapPlayer)) setMapPlayer(null, false);
    if (mapPlayerHover !== null && !active.has(mapPlayerHover)) setMapPlayer(null, true);
    updateMapFilter();
  }
  // menu « Joueur » de la liste : joueurs ayant au moins une commune, par nom
  let playerFilterKey = '';
  function updatePlayerFilter(active) {
    const list = [...players.values()].filter((p) => active.has(p.id))
      .sort((a, b) => collator.compare(playerName(a), playerName(b)));
    const key = JSON.stringify(list.map((p) => [p.id, playerName(p)]));
    if (key === playerFilterKey) return;
    playerFilterKey = key;
    const sel = $('list-player');
    sel.length = 1;                                   // garde « Tous »
    for (const p of list) {
      const o = document.createElement('option');
      o.value = String(p.id);
      o.textContent = p.id === me ? `${playerName(p)} ${L('vous_paren')}` : playerName(p);
      sel.appendChild(o);
    }
    if (listPlayer !== null && !list.some((p) => p.id === listPlayer)) {
      listPlayer = null;                              // joueur parti (fusionné, plus de commune) : retour à « Tous »
      if (booted) renderList();
    }
    sel.value = listPlayer === null ? '' : String(listPlayer);
  }

  function playerName(p) { return p ? (p.pseudo || L('joueur_n', { n: p.n })) : L('quelquun'); }
  function colorOf(pid) { const p = players.get(pid); return p ? p.color : null; }
  function setColorClass(node, color) {
    for (const cls of [...node.classList]) if (cls.startsWith('pc-')) node.classList.remove(cls);
    if (color !== null && color !== undefined) node.classList.add(`pc-${color}`);
  }
  function refreshPlayerMarks(pid) {
    const color = colorOf(pid);
    const keys = new Set();
    for (const [code, e] of present) {
      if (e.p !== pid) continue;
      const li = rows.get(code);
      if (li) { setColorClass(li, color); fillRow(li, code); }
      keys.add(byCode.get(code).key);
    }
    for (const key of keys) if (groupEls.has(key)) fillGroup(groupEls.get(key), key);
    markScene();
  }

  // ---------- entrées ----------
  function addEntry(ev, live) {
    const c = byCode.get(ev.c);
    if (!c) return;
    if (present.has(c.code)) removeEntry(c.code, false);
    present.set(c.code, { eid: ev.id, t: ev.t, p: ev.p });
    totalPop += c.pop;
    totalArea += c.score;
    if (!byKey.has(c.key)) byKey.set(c.key, new Set());
    byKey.get(c.key).add(c.code);
    if (!SPECTATOR) {                 // vue spectateur : pas de liste des communes
      const li = makeRow(c, live);
      rows.set(c.code, li);
      if (booted) {
        if (grouped()) dirtyKeys.add(c.key);
        else if (inList(c)) placeRow(c.code);
      }
    }
    addDot(c, live, ev.p !== me);
    verifMasques();
  }
  function removeEntry(code, live) {
    const c = byCode.get(code);
    if (!present.has(code)) return;
    present.delete(code);
    if (c) {
      totalPop -= c.pop;
      totalArea -= c.score;
      const set = byKey.get(c.key);
      if (set) { set.delete(code); if (!set.size) byKey.delete(c.key); }
      if (booted && grouped() && !SPECTATOR) dirtyKeys.add(c.key);
    }
    if (!grouped()) unplaceRow(code);
    const li = rows.get(code);
    rows.delete(code);
    if (li) {
      if (!live || reduceMotion) li.remove();
      else {
        li.classList.add('leave');
        li.addEventListener('animationend', () => li.remove(), { once: true });
        setTimeout(() => li.remove(), 400);
      }
    }
    removeDot(code, live);
    verifMasques();
  }

  // ---------- carte (canvas) ----------
  // La carte est dessinée dans un canvas. L'image complète (« scène ») n'est recalculée que lorsque
  // quelque chose change ; pendant un zoom ou un déplacement, on affiche l'image précédente agrandie,
  // puis on la redessine nette 140 ms après le dernier mouvement. Ça garde le zoom fluide sur téléphone.
  const canvas = $('map');
  const ctx = canvas.getContext('2d');
  const scene = document.createElement('canvas');
  const sctx = scene.getContext('2d');
  const hitCanvas = document.createElement('canvas');
  hitCanvas.width = 260; hitCanvas.height = 210;
  const hitCtx = hitCanvas.getContext('2d');
  const FINE_PPU = 5;          // px par unité de carte à partir desquels on charge le détail des départements
  const MESH_PPU = 3.2;        // à partir de là, on dessine les limites de toutes les communes
  const SETTLE_MS = 140;


  let VB_W = 1000, VB_H = 800;
  let W = 0, H = 0, DPR = 1;
  const fit = { s: 1, ox: 0, oy: 0 };          // unités de carte -> px CSS, sans zoom
  let view = { k: 1, x: 0, y: 0 };             // transformation de d3.zoom
  let sceneView = null;
  let sceneDirty = true, lastZoomAt = -1e9, sceneCost = 0, rafId = 0;
  let landPath = null, regionPath = null, insets = [];
  let fond = null;                      // pays voisins et encart sans communes (carte.json « fond », Groland)
  let colors = { p: [] };
  let zoom = null, d3sel = null;
  let zoomK = 1, pxPerUnit = 1;
  let metroX = 164;                     // bord gauche de la carte principale (à droite des encarts), en unités de carte
  let highlight = [], hover = null;     // highlight : communes survolées dans la liste
  const fx = [];

  // ----- formes des communes
  const shapes = {
    coarse: null, loading: null, failed: false,
    deps: {},                                   // département -> emprise [x0, y0, x1, y1]
    fine: new Map(), fineLoading: new Set(),
    path: { coarse: new Map(), fine: new Map() },
    bbox: new Map(),
    mesh: { coarse: new Map(), fine: new Map() },
    base: { coarse: new Map(), fine: new Map() },   // département -> terre et limites
  };
  let sceneLod = 'coarse';

  function decodeArcs(d) {
    const q = d.q;
    return d.a.map((f) => {
      const out = new Float32Array(f.length);
      let x = 0, y = 0;
      for (let i = 0; i < f.length; i += 2) {
        if (i === 0) { x = f[0]; y = f[1]; } else { x += f[i]; y += f[i + 1]; }
        out[i] = x / q; out[i + 1] = y / q;
      }
      return out;
    });
  }
  function tracePath(p, loops, arcs) {
    for (const loop of loops) {
      let first = true;
      for (const r of loop) {
        const a = arcs[r >= 0 ? r : ~r], n = a.length / 2;
        if (r >= 0) {
          for (let i = 0; i < n; i++) {
            if (first) { p.moveTo(a[0], a[1]); first = false; } else if (i > 0) p.lineTo(a[2 * i], a[2 * i + 1]);
          }
        } else {
          for (let i = n - 1; i >= 0; i--) {
            if (first) { p.moveTo(a[2 * i], a[2 * i + 1]); first = false; } else if (i < n - 1) p.lineTo(a[2 * i], a[2 * i + 1]);
          }
        }
      }
      p.closePath();
    }
    return p;
  }
  function loopsBBox(loops, arcs) {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const loop of loops) for (const r of loop) {
      const a = arcs[r >= 0 ? r : ~r];
      for (let i = 0; i < a.length; i += 2) {
        if (a[i] < b[0]) b[0] = a[i]; if (a[i] > b[2]) b[2] = a[i];
        if (a[i + 1] < b[1]) b[1] = a[i + 1]; if (a[i + 1] > b[3]) b[3] = a[i + 1];
      }
    }
    return b;
  }
  function setMapStatus(text) {
    const el = $('map-status');
    el.textContent = text || '';
    el.hidden = !text;
  }
  function loadShapes() {
    if (shapes.coarse || shapes.loading) return shapes.loading;
    setMapStatus(L('formes.chargement'));
    shapes.loading = fetch(`${BASE}/data/formes/communes.json?v=${VERSION}`)
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then((d) => {
        const arcs = decodeArcs(d);
        shapes.coarse = { arcs, c: d.c, d: d.d || {}, l: d.l || {} };
        shapes.deps = d.deps || {};
        for (const code in d.c) shapes.bbox.set(code, loopsBBox(d.c[code], arcs));
        setMapStatus('');
        markScene();
      })
      .catch(() => {
        shapes.loading = null;
        shapes.failed = true;
        setMapStatus(L('formes.indisponibles'));
        markScene();
      });
    return shapes.loading;
  }
  function loadFine(dep) {
    if (shapes.fine.has(dep) || shapes.fineLoading.has(dep) || shapes.fineLoading.size >= 4) return;
    shapes.fineLoading.add(dep);
    fetch(`${BASE}/data/formes/dep-${dep}.json?v=${VERSION}`)
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then((d) => {
        shapes.fine.set(dep, { arcs: decodeArcs(d), c: d.c, d: { [dep]: (d.d || {})[dep] || [] }, l: { [dep]: (d.l || {})[dep] || [[], [], []] } });
        shapes.fineLoading.delete(dep);
        for (const groups of [liveGroups, replayGroups]) {
          for (const g of groups.values()) if (g.dep === dep) g.cache.fine = null;
        }
        markScene();
      })
      .catch(() => { shapes.fineLoading.delete(dep); });
  }
  function useShapes() { return !!shapes.coarse; }   // avant leur chargement (ou si elles manquent) : des points
  function lodFor(dep) { return sceneLod === 'fine' && shapes.fine.has(dep) ? 'fine' : 'coarse'; }
  function linesPath(list, arcs) {
    const p = new Path2D();
    for (const i of list || []) {
      const a = arcs[i];
      p.moveTo(a[0], a[1]);
      for (let j = 2; j < a.length; j += 2) p.lineTo(a[j], a[j + 1]);
    }
    return p;
  }
  // terre et limites d'un département, tirées des mêmes arcs que les communes : tout se raccorde
  function basePaths(dep, lod) {
    const cache = shapes.base[lod];
    let b = cache.get(dep);
    if (!b) {
      const src = lod === 'fine' ? shapes.fine.get(dep) : shapes.coarse;
      const lines = src.l[dep] || [[], [], []];
      b = {
        land: tracePath(new Path2D(), src.d[dep] || [], src.arcs),
        dep: linesPath(lines[0], src.arcs), reg: linesPath(lines[1], src.arcs), coast: linesPath(lines[2], src.arcs),
      };
      cache.set(dep, b);
    }
    return b;
  }
  function communePath(code, lod) {
    const cache = shapes.path[lod];
    let p = cache.get(code);
    if (p === undefined) {
      const c = byCode.get(code);
      const src = lod === 'fine' ? shapes.fine.get(c.dep) : shapes.coarse;
      if (!src) return lod === 'fine' ? communePath(code, 'coarse') : null;
      const loops = src.c[code];
      p = loops ? tracePath(new Path2D(), loops, src.arcs) : null;
      cache.set(code, p);
    }
    return p;
  }
  function meshPath(dep, lod) {
    const cache = shapes.mesh[lod];
    let p = cache.get(dep);
    if (!p) {
      const src = lod === 'fine' ? shapes.fine.get(dep) : shapes.coarse;
      const seen = new Set();
      p = new Path2D();
      const codes = lod === 'fine' ? Object.keys(src.c) : depCodes(dep);
      for (const code of codes) {
        for (const loop of src.c[code] || []) for (const r of loop) {
          const i = r >= 0 ? r : ~r;
          if (seen.has(i)) continue;
          seen.add(i);
          const a = src.arcs[i];
          p.moveTo(a[0], a[1]);
          for (let j = 2; j < a.length; j += 2) p.lineTo(a[j], a[j + 1]);
        }
      }
      cache.set(dep, p);
    }
    return p;
  }
  const depCodesCache = new Map();
  function depCodes(dep) {
    if (!depCodesCache.has(dep)) {
      depCodesCache.set(dep, [...byCode.values()].filter((c) => c.dep === dep && shapes.coarse.c[c.code]).map((c) => c.code));
    }
    return depCodesCache.get(dep);
  }

  // ----- ce qui est affiché : groupes (joueur, département) pour les formes, liste triée pour les points
  function makeShown() { return { groups: new Map(), dots: [] }; }
  const live = makeShown(), replayShown = makeShown();
  const liveGroups = live.groups, replayGroups = replayShown.groups;
  function shownAdd(sh, code, pid) {
    const c = byCode.get(code);
    const key = `${pid}|${c.dep}`;
    let g = sh.groups.get(key);
    if (!g) { g = { pid, dep: c.dep, codes: new Set(), cache: {} }; sh.groups.set(key, g); }
    g.codes.add(code);
    g.cache = {};
    // points : rangés par population décroissante (les petites communes dessinées au-dessus)
    let lo = 0, hi = sh.dots.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (byCode.get(sh.dots[mid]).pop >= c.pop) lo = mid + 1; else hi = mid;
    }
    sh.dots.splice(lo, 0, code);
  }
  function shownRemove(sh, code, pid) {
    const c = byCode.get(code);
    const g = sh.groups.get(`${pid}|${c.dep}`);
    if (g) { g.codes.delete(code); g.cache = {}; }
    const i = sh.dots.indexOf(code);
    if (i >= 0) sh.dots.splice(i, 1);
  }
  function shownClear(sh) { sh.groups.clear(); sh.dots.length = 0; }
  function current() { return replaying ? replayShown : live; }
  function entryOf(code) { return replaying ? replayState.get(code) : present.get(code); }

  // appelées par addEntry / removeEntry
  function addDot(c, animate, fromOther) {
    const e = present.get(c.code);
    mapOwner.set(c.code, e.p);
    shownAdd(live, c.code, e.p);
    markScene();
    if (animate && !replaying && shownFor(e.p)) pulse(c, colorOf(e.p), fromOther);
  }
  function removeDot(code) {
    const prev = mapOwner.get(code);
    if (prev !== undefined) shownRemove(live, code, prev);
    mapOwner.delete(code);
    if (highlight.includes(code)) highlight = highlight.filter((x) => x !== code);
    if (hover === code) hover = null;
    markScene();
  }
  const mapOwner = new Map();   // code -> joueur, pour retirer du bon groupe
  function flushDots() { markScene(); }

  // ----- couleurs du thème
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const v = (name) => cs.getPropertyValue(name).trim();
    colors = {
      land: v('--land'), landStroke: v('--land-stroke'), regionStroke: v('--region-stroke'), line: v('--line'),
      muted: v('--muted'), ink: v('--ink'), dotStroke: v('--dot-stroke'), mesh: v('--mesh'), flash: v('--flash'), halo: v('--bg'), reste: v('--reste'),
      p: Array.from({ length: PALETTE }, (_, i) => v(`--p${i}`)),
    };
  }
  function playerColor(pid) {
    const c = colorOf(pid);
    return c === null || c === undefined ? colors.muted : colors.p[c] || colors.muted;
  }

  // ----- filtre de la carte par joueur (onglet Joueurs) : survol d'une ligne, ou clic pour le garder
  let mapPlayer = null, mapPlayerHover = null;
  const mapFocus = () => (mapPlayerHover !== null ? mapPlayerHover : mapPlayer);
  const shownFor = (pid) => { const f = mapFocus(); return f === null || pid === f; };
  function setMapPlayer(pid, hovering) {
    const before = mapFocus();
    if (hovering) mapPlayerHover = pid; else mapPlayer = pid;
    const after = mapFocus();
    updateMapFilter();
    if (after === before) return;
    if (hover && !shownFor((entryOf(hover) || {}).p)) { hover = null; hideTip(); }
    markScene();
  }
  function updateMapFilter() {
    const el = $('map-filter');
    const pid = mapFocus();
    const p = pid === null ? null : players.get(pid);
    el.hidden = !p;
    if (p) {
      setColorClass($('map-filter-swatch'), p.color);
      $('map-filter-name').textContent = p.id === me ? `${playerName(p)} ${L('vous_paren')}` : playerName(p);
      $('map-filter-clear').hidden = mapPlayer === null;
    }
    for (const tr of document.querySelectorAll('#ranking-body tr')) {
      const on = Number(tr.dataset.pid) === mapPlayer;
      tr.classList.toggle('is-focus', on);
      const b = tr.querySelector('.player-btn');
      if (b) b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  // ----- géométrie de l'écran
  function buildMap(carte) {
    VB_W = carte.viewBox[2]; VB_H = carte.viewBox[3];
    landPath = new Path2D(carte.deps.map((d) => d.d).join(''));
    regionPath = new Path2D(carte.regions.map((d) => d.d).join(''));
    insets = carte.insets;
    metroX = carte.metro ? carte.metro.x : 164;
    if (carte.fond) {
      fond = {
        pays: carte.fond.pays.map((f) => ({ ...f, path: new Path2D(f.d) })),
        encart: carte.fond.encart ? { ...carte.fond.encart, path: new Path2D(carte.fond.encart.d), iles: carte.fond.encart.iles ? new Path2D(carte.fond.encart.iles) : null } : null,
      };
    }
    readColors();

    if (window.d3) {
      d3sel = d3.select(canvas);
      zoom = d3.zoom()
        .scaleExtent([1, 64])
        // au doigt, sans zoom, un seul doigt fait défiler la page ; deux doigts zooment
        .filter((e) => {
          // (en plein écran, un doigt déplace toujours la carte : il n'y a pas de page à faire défiler)
          if (e.type === 'touchstart') return zoomK > 1.001 || e.touches.length > 1 || document.body.classList.contains('map-full');
          return (!e.ctrlKey || e.type === 'wheel') && !e.button;
        })
        .on('zoom', (e) => {
          view = { k: e.transform.k, x: e.transform.x, y: e.transform.y };
          zoomK = view.k;
          canvas.classList.toggle('zoomed', zoomK > 1.001);
          updateScale();
          lastZoomAt = performance.now();
          sceneDirty = true;
          hideTip();
          schedule();
        });
      d3sel.call(zoom).on('dblclick.zoom', null);
      // molette sur la carte : toujours pour le zoom, jamais pour la page (au zoom minimal, d3 la laisse passer et la
      // page défilait sur les écrans bas, où c'est la page entière qui défile)
      canvas.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
      const dur = reduceMotion ? 0 : 280;
      $('zoom-in').addEventListener('click', () => d3sel.transition().duration(dur).call(zoom.scaleBy, 1.8));
      $('zoom-out').addEventListener('click', () => d3sel.transition().duration(dur).call(zoom.scaleBy, 1 / 1.8));
      $('zoom-reset').addEventListener('click', () => d3sel.transition().duration(dur).call(zoom.transform, d3.zoomIdentity));
    } else {
      for (const id of ['zoom-in', 'zoom-out', 'zoom-reset']) $(id).hidden = true;
    }

    if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas);
    else window.addEventListener('resize', resize);
    resize();

    const dark = window.matchMedia('(prefers-color-scheme: dark)');
    const onTheme = () => { readColors(); markScene(); };
    if (dark.addEventListener) dark.addEventListener('change', onTheme);
    new MutationObserver(onTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });

    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      const code = hitTest(e);
      if (code !== hover) { hover = code; schedule(); }
      if (code) showTip(code, e); else hideTip();
    });
    canvas.addEventListener('pointerleave', () => { if (hover) { hover = null; schedule(); } hideTip(); });
    canvas.addEventListener('click', (e) => {
      if (e.pointerType === 'mouse') return;
      const code = hitTest(e);
      hover = code;
      if (code) showTip(code, e); else hideTip();
      schedule();
    });

    loadShapes();
  }
  function resize() {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    W = r.width; H = r.height;
    DPR = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = scene.width = Math.round(W * DPR);
    canvas.height = scene.height = Math.round(H * DPR);
    fit.s = Math.min(W / VB_W, H / VB_H);
    fit.ox = (W - VB_W * fit.s) / 2;
    fit.oy = (H - VB_H * fit.s) / 2;
    pxPerUnit = fit.s;
    if (zoom) zoom.extent([[0, 0], [W, H]]).translateExtent([[0, 0], [W, H]]);
    sceneView = null;
    placeScale();
    markScene();
  }

  // ----- échelle (carte principale seulement : les encarts ont chacun la leur)
  // Kilomètres par unité de carte : territoire.km_par_unite de jeu.php (France : projection conique conforme de
  // Lambert, parallèles 44° et 49°, outils/build_data.py ; 1 unité ≈ 1,364 km, ajusté sur 13 villes de métropole).
  const KM_PER_UNIT = CFG.kmParUnite || 1;
  const scaleEl = $('map-scale'), scaleBar = $('map-scale-bar'), scaleLabel = $('map-scale-label');
  let scaleShown = '';
  function placeScale() {
    if (!scaleEl) return;
    // à gauche, au pied de la carte principale (en France, sous les Pyrénées atlantiques), fixe à l'écran
    const bottom = canvas.offsetTop + fit.oy + VB_H * fit.s;
    scaleEl.style.left = `${Math.round(canvas.offsetLeft + fit.ox + (metroX + 8) * fit.s)}px`;
    scaleEl.style.bottom = `${Math.max(6, Math.round(canvas.offsetParent.clientHeight - bottom + 6))}px`;
    scaleShown = '';
    updateScale();
  }
  // longueur « ronde » (1, 2 ou 5 × 10ⁿ) la plus grande qui tient dans maxPx ; la barre mesure entre 40 % et 100 % de maxPx
  function updateScale() {
    if (!scaleEl || !W || SANS) return;
    const maxPx = W < 500 ? 90 : 110;
    const pxPerKm = view.k * fit.s / KM_PER_UNIT;
    const maxKm = maxPx / pxPerKm;
    const p10 = Math.pow(10, Math.floor(Math.log10(maxKm)));
    const km = [5, 2, 1].map((m) => m * p10).find((v) => v <= maxKm);
    const label = km >= 1 ? `${fmt.format(km)} km` : `${fmt.format(Math.round(km * 1000))} m`;
    const px = Math.round(km * pxPerKm);
    const key = `${label}|${px}`;
    if (key === scaleShown) return;
    scaleShown = key;
    scaleLabel.textContent = label;
    scaleBar.style.width = `${px}px`;
    scaleEl.hidden = false;
  }
  function unitTransform(c, v) {
    const k = v.k * fit.s * DPR;
    c.setTransform(k, 0, 0, k, (v.k * fit.ox + v.x) * DPR, (v.k * fit.oy + v.y) * DPR);
  }
  function toUnits(px, py) {
    return { x: ((px - view.x) / view.k - fit.ox) / fit.s, y: ((py - view.y) / view.k - fit.oy) / fit.s };
  }
  function visibleRect() {
    const a = toUnits(0, 0), b = toUnits(W, H);
    return [a.x, a.y, b.x, b.y];
  }
  const overlaps = (b, v) => b[0] <= v[2] && b[2] >= v[0] && b[1] <= v[3] && b[3] >= v[1];

  // taille des points en pixels d'écran, convertie en unités de la carte
  function screenR(pop) {
    const sizeF = Math.min(1.1, Math.max(0.45, pxPerUnit));
    return (1.9 + (Math.sqrt(pop) / 115) * sizeF) * Math.pow(zoomK, 0.35);
  }
  const dispR = (c) => screenR(c.pop) / (pxPerUnit * zoomK);

  // ----- dessin
  // Commune hors de la vue : on déplace la carte pour la centrer, sans changer le zoom.
  // Va sur la commune c, ou sur la plus peuplée d'une liste, sauf si l'une d'elles est déjà
  // nettement dans le cadre (à plus de 6 % du bord) : la carte ne bouge pas.
  function centerOn(list) {
    if (!zoom || replaying) return;
    if (!Array.isArray(list)) list = [list];
    if (!list.length) return;
    const [x0, y0, x1, y1] = visibleRect();
    const mx = (x1 - x0) * 0.06, my = (y1 - y0) * 0.06;
    if (list.some((c) => c.x >= x0 + mx && c.x <= x1 - mx && c.y >= y0 + my && c.y <= y1 - my)) return;
    const c = list.reduce((a, b) => (b.pop > a.pop ? b : a));
    const bx = fit.ox + c.x * fit.s, by = fit.oy + c.y * fit.s;   // coordonnées de base de d3.zoom (zoom 1)
    d3sel.transition().duration(reduceMotion ? 0 : 450).call(zoom.translateTo, bx, by);
  }
  // Cadre la carte sur toutes les communes d'une quête (trouvées ou non) : quêtes locales (cadre: true de pays.js).
  function cadrer(q) {
    if (!zoom || replaying || !W) return;
    if (!q.boite) {
      // Quête de noms : un nom peut désigner des homonymes partout en France. On ne garde que la commune
      // vraiment visée : les noms uniques servent d'ancres, et pour un nom partagé on prend l'homonyme
      // le plus proche de la médiane des ancres.
      const parNom = new Map();
      for (const c of byCode.values()) {
        if (!q.test(c)) continue;
        const k = q.unit === 'n' ? c.key : c.code;
        if (!parNom.has(k)) parNom.set(k, []);
        parNom.get(k).push(c);
      }
      const groupes = [...parNom.values()];
      let ancres = groupes.filter((g) => g.length === 1).map((g) => g[0]);
      if (!ancres.length) ancres = groupes.flat();
      const med = (v) => { const t = v.slice().sort((a, b) => a - b); return t[t.length >> 1]; };
      const mx = med(ancres.map((c) => c.x)), my = med(ancres.map((c) => c.y));
      let b = [Infinity, Infinity, -Infinity, -Infinity];
      for (const g of groupes) {
        const c = g.length === 1 ? g[0] : g.reduce((m, d) => ((d.x - mx) ** 2 + (d.y - my) ** 2 < (m.x - mx) ** 2 + (m.y - my) ** 2 ? d : m));
        b = [Math.min(b[0], c.x), Math.min(b[1], c.y), Math.max(b[2], c.x), Math.max(b[3], c.y)];
      }
      q.boite = b;
    }
    const [x0, y0, x1, y1] = q.boite;
    if (!Number.isFinite(x0)) return;
    const marge = 14;                                  // unités de carte autour des communes extrêmes
    const w = (x1 - x0 + 2 * marge) * fit.s, h = (y1 - y0 + 2 * marge) * fit.s;
    const k = Math.max(1, Math.min(64, Math.min(W / w, H / h) * 0.9));
    const bx = fit.ox + ((x0 + x1) / 2) * fit.s, by = fit.oy + ((y0 + y1) / 2) * fit.s;
    d3sel.transition().duration(reduceMotion ? 0 : 600)
      .call(zoom.transform, d3.zoomIdentity.translate(W / 2, H / 2).scale(k).translate(-bx, -by));
  }
  function markScene() { sceneDirty = true; schedule(); }
  function schedule() { if (!rafId) rafId = requestAnimationFrame(frame); }

  function drawScene() {
    const c = sctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, scene.width, scene.height);
    if (!landPath) return;
    unitTransform(c, view);
    const ppu = fit.s * view.k;
    const lw = (px) => px / ppu;
    const vis = visibleRect();
    const sh = current();
    c.lineJoin = 'round';

    if (fond) drawFond(c, lw);

    // encarts
    c.strokeStyle = colors.line;
    c.lineWidth = lw(1);
    for (const ins of insets) c.strokeRect(ins.x + 0.5, ins.y + 0.5, ins.w - 1, ins.h - 1);

    const shapesOn = useShapes();
    const topo = !!shapes.coarse;
    let visDeps = [];
    if (topo) {
      // emprise d'un département, ou une par cadre s'il est à la fois sur la carte et dans un encart
      visDeps = Object.keys(shapes.deps).filter((d) => {
        const bb = shapes.deps[d];
        return Array.isArray(bb[0]) ? bb.some((b) => overlaps(b, vis)) : overlaps(bb, vis);
      });
      let lod = 'coarse';
      if (shapesOn && ppu >= FINE_PPU) {
        for (const d of visDeps) loadFine(d);
        if (visDeps.every((d) => shapes.fine.has(d))) lod = 'fine';
      }
      sceneLod = lod;
      c.fillStyle = colors.land;
      for (const d of visDeps) c.fill(basePaths(d, lod).land, 'evenodd');
      if (depsRestants && depsRestants.size && questViewOf() === 'quests') {
        c.fillStyle = colors.reste;
        for (const d of visDeps) if (depsRestants.has(d)) c.fill(basePaths(d, lod).land, 'evenodd');
      }
    } else {
      c.fillStyle = colors.land;
      c.fill(landPath);
    }

    if (shapesOn) {
      const visSet = new Set(visDeps);
      for (const g of sh.groups.values()) {
        if (!g.codes.size || !visSet.has(g.dep) || !shownFor(g.pid)) continue;
        const lod = lodFor(g.dep);
        if (!g.cache[lod]) {
          const p = new Path2D();
          const src = lod === 'fine' ? shapes.fine.get(g.dep) : shapes.coarse;
          for (const code of g.codes) { const loops = src.c[code]; if (loops) tracePath(p, loops, src.arcs); }
          g.cache[lod] = p;
        }
        c.fillStyle = playerColor(g.pid);
        c.fill(g.cache[lod], 'evenodd');
      }
      if (ppu >= MESH_PPU) {
        c.strokeStyle = colors.mesh;
        c.lineWidth = lw(0.6);
        for (const d of visDeps) c.stroke(meshPath(d, lodFor(d)));
      }
    }

    if (topo) {
      c.strokeStyle = colors.landStroke;
      c.lineWidth = lw(0.5);
      for (const d of visDeps) { const b = basePaths(d, lodFor(d)); c.stroke(b.dep); c.stroke(b.coast); }
      c.strokeStyle = colors.regionStroke;
      c.lineWidth = lw(0.9);
      for (const d of visDeps) c.stroke(basePaths(d, lodFor(d)).reg);
    } else {
      c.lineWidth = lw(0.5);
      c.strokeStyle = colors.landStroke;
      c.stroke(landPath);
      c.lineWidth = lw(0.9);
      c.strokeStyle = colors.regionStroke;
      c.stroke(regionPath);
    }

    // points (mode points, ou communes sans forme connue)
    c.lineWidth = lw(0.6);
    c.strokeStyle = colors.dotStroke;
    for (const code of sh.dots) {
      if (shapesOn && shapes.coarse.c[code]) continue;
      const cm = byCode.get(code);
      const r = dispR(cm);
      if (cm.x + r < vis[0] || cm.x - r > vis[2] || cm.y + r < vis[1] || cm.y - r > vis[3]) continue;
      const e = entryOf(code);
      if (!shownFor(e && e.p)) continue;
      c.fillStyle = playerColor(e && e.p);
      c.beginPath();
      c.arc(cm.x, cm.y, r, 0, 2 * Math.PI);
      c.fill();
      c.stroke();
    }

    if (shapesOn && ppu >= LABEL_PPU && !SPECTATOR) drawLabels(c, sh, vis, ppu);
    if (topo) drawVoile(c, vis);

    // libellés des encarts
    let fs = Math.min(22, Math.max(11, 8.5 / fit.s));
    if (view.k > 1) fs = Math.min(fs, 18 / ppu);       // zoomé : au plus 18 px à l'écran
    c.fillStyle = colors.muted;
    c.font = `600 ${fs}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    c.textBaseline = 'top';
    for (const ins of insets) c.fillText(ins.nom.toUpperCase(), ins.x + 8, ins.y + 8);

    sceneView = { ...view };
    sceneDirty = false;
  }

  // Quête ouverte marquée voile (départements, côtes) : tout le reste de la carte passe sous un voile de la couleur du
  // fond, seules ses communes restent nettes (comme les quêtes des stations)
  const voileCache = new Map();
  function questeVoilee() {
    if (questViewOf() === 'zones') return zoneActive;   // zone cliquée (onglet Quêtes, vue Zones)
    if (questOpen.size !== 1 || questViewOf() !== 'quests') return null;
    const q = QUESTS[[...questOpen][0]];
    return q && q.voile ? q : null;
  }
  function drawVoile(c, vis) {
    const q = questeVoilee();
    if (!q) return;
    if (!voileCache.has(q)) {                       // communes de la quête, par département
      const parDep = new Map();
      for (const cm of byCode.values()) if (q.test(cm)) (parDep.get(cm.dep) || parDep.set(cm.dep, []).get(cm.dep)).push(cm.code);
      voileCache.set(q, { parDep, chemins: {} });
    }
    const v = voileCache.get(q);
    const trou = new Path2D();
    const m = (vis[2] - vis[0]) + (vis[3] - vis[1]);
    trou.rect(vis[0] - m, vis[1] - m, (vis[2] - vis[0]) + 2 * m, (vis[3] - vis[1]) + 2 * m);
    for (const [d, codes] of v.parDep) {
      const lod = lodFor(d), cle = `${d}:${lod}`;
      if (!v.chemins[cle]) {
        const src = lod === 'fine' ? shapes.fine.get(d) : shapes.coarse;
        const p = new Path2D();
        if (q.voile === 'dep') p.addPath(basePaths(d, lod).land);
        else for (const code of codes) { const loops = src.c[code]; if (loops) tracePath(p, loops, src.arcs); }
        v.chemins[cle] = p;
      }
      trou.addPath(v.chemins[cle]);
    }
    c.save();
    c.globalAlpha = 0.8;
    c.fillStyle = colors.halo;
    c.fill(trou, 'evenodd');
    c.restore();
  }

  // Fond (Groland) : pays voisins en teintes de gris (5 teintes, deux voisins jamais pareils), leurs noms, et l'encart
  // des îles sans communes.
  function drawFond(c, lw) {
    c.save();
    for (const f of fond.pays) {
      c.globalAlpha = 0.07 + 0.035 * f.t;
      c.fillStyle = colors.muted;
      c.fill(f.path, 'evenodd');
    }
    c.globalAlpha = 1;
    c.strokeStyle = colors.landStroke;
    c.lineWidth = lw(0.8);
    for (const f of fond.pays) c.stroke(f.path);
    const e = fond.encart;
    if (e) {
      c.fillStyle = 'rgba(70, 140, 200, 0.16)';
      c.fill(e.path);
      c.strokeStyle = colors.regionStroke;
      c.lineWidth = lw(1.2);
      if (e.iles) { c.fillStyle = colors.land; c.fill(e.iles, 'evenodd'); c.stroke(e.iles); }
      c.stroke(e.path);
    }
    c.fillStyle = colors.muted;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const f of fond.pays) {
      if (!f.nom) continue;
      c.font = `700 ${f.fs}px "Barlow Condensed", "Arial Narrow", sans-serif`;
      f.nom.forEach((l, i) => c.fillText(l, f.x, f.y + (i - (f.nom.length - 1) / 2) * f.fs * 1.05));
    }
    if (e && e.nom) {
      c.textBaseline = 'top';
      c.font = `600 ${Math.min(17, Math.max(11, 8.5 / fit.s))}px "Barlow Condensed", "Arial Narrow", sans-serif`;
      c.fillText(e.nom.toUpperCase(), e.x, e.y);
    }
    c.restore();
  }

  // Noms des communes trouvées, écrits dans leur forme quand on a assez zoomé (site seulement, pas le PDF).
  // Un nom n'est écrit que si son rectangle tient entièrement dans la commune : comme les communes ne se
  // recouvrent pas, deux noms ne peuvent pas se chevaucher. Les plus grandes communes passent d'abord.
  const LABEL_PPU = 2;          // en dessous (carte entière), aucune commune ne peut contenir son nom
  const LABEL_MAX = 400;        // au plus autant d'essais par image
  function drawLabels(c, sh, vis, ppu) {
    const cand = [];
    for (const g of sh.groups.values()) {
      if (!shownFor(g.pid)) continue;
      for (const code of g.codes) {
        const bb = shapes.bbox.get(code);
        if (!bb || !overlaps(bb, vis)) continue;
        const w = (bb[2] - bb[0]) * ppu, h = (bb[3] - bb[1]) * ppu;
        if (w >= 24 && h >= 11) cand.push([code, w * h]);
      }
    }
    if (!cand.length) return;
    cand.sort((a, b) => b[1] - a[1]);
    const toPx = (x, y) => [((fit.ox + x * fit.s) * view.k + view.x) * DPR, ((fit.oy + y * fit.s) * view.k + view.y) * DPR];
    const unitsPerPx = 1 / (ppu * DPR);
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);            // texte en pixels ; tests de forme en unités de carte
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.lineWidth = 3 * DPR;
    c.strokeStyle = colors.halo;
    c.fillStyle = colors.ink;
    for (const [code] of cand.slice(0, LABEL_MAX)) {
      const cm = byCode.get(code);
      const path = communePath(code, lodFor(cm.dep));
      if (!path) continue;
      const bb = shapes.bbox.get(code);
      // partie visible de l'emprise : le nom doit aussi tenir dans l'écran
      const vb = [Math.max(bb[0], vis[0]), Math.max(bb[1], vis[1]), Math.min(bb[2], vis[2]), Math.min(bb[3], vis[3])];
      const mx = (vb[0] + vb[2]) / 2, my = (vb[1] + vb[3]) / 2, qx = (vb[2] - vb[0]) / 4, qy = (vb[3] - vb[1]) / 4;
      // positions essayées : le bourg, le centre de la partie visible, puis une grille 3 × 3 autour
      const anchors = [[cm.x, cm.y], [mx, my], [mx - qx, my], [mx + qx, my], [mx, my - qy], [mx, my + qy],
        [mx - qx, my - qy], [mx + qx, my - qy], [mx - qx, my + qy], [mx + qx, my + qy]];
      let done = false;
      for (const size of [12, 10, 9]) {
        c.font = `600 ${size * DPR}px Barlow, "Segoe UI", system-ui, sans-serif`;
        const hw = (c.measureText(nomLong(cm)).width / 2 + 2 * DPR) * unitsPerPx;     // demi-largeur en unités
        const hh = (size * DPR * 0.62) * unitsPerPx;
        if (2 * hw > vb[2] - vb[0] || 2 * hh > vb[3] - vb[1]) continue;
        for (const [ax, ay] of anchors) {
          if (ax - hw < vis[0] || ax + hw > vis[2] || ay - hh < vis[1] || ay + hh > vis[3]) continue;
          const pts = [[ax, ay], [ax - hw, ay - hh], [ax + hw, ay - hh], [ax - hw, ay + hh], [ax + hw, ay + hh],
            [ax, ay - hh], [ax, ay + hh], [ax - hw, ay], [ax + hw, ay]];
          if (!pts.every(([x, y]) => c.isPointInPath(path, x, y, 'evenodd'))) continue;
          const [px, py] = toPx(ax, ay);
          c.strokeText(nomLong(cm), px, py);
          c.fillText(nomLong(cm), px, py);
          done = true;
          break;
        }
        if (done) break;
      }
    }
    c.restore();
  }

  function frame(now) {
    rafId = 0;
    const t0 = performance.now();
    const settled = now - lastZoomAt > SETTLE_MS;
    // pendant un geste, on ne redessine la scène que si c'est rapide ; sinon l'image précédente est agrandie
    let redrew = false;
    if (sceneDirty && (settled || sceneCost < 12 || !sceneView)) { drawScene(); redrew = true; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (sceneView) {
      const r = view.k / sceneView.k;
      ctx.setTransform(r, 0, 0, r, (view.x - r * sceneView.x) * DPR, (view.y - r * sceneView.y) * DPR);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(scene, 0, 0);
    }
    drawOverlays(now);
    if (redrew) sceneCost = performance.now() - t0;   // inclut le tracé effectif, déclenché par drawImage
    if (sceneDirty || fx.length) schedule();
  }

  function outlineOf(code) {
    const cm = byCode.get(code);
    if (useShapes() && shapes.coarse.c[code]) return communePath(code, lodFor(cm.dep));
    const p = new Path2D();
    p.arc(cm.x, cm.y, dispR(cm), 0, 2 * Math.PI);
    return p;
  }
  function drawOverlays(now) {
    unitTransform(ctx, view);
    const ppu = fit.s * view.k;
    const lw = (px) => px / ppu;
    for (const code of new Set([...highlight, hover])) {
      if (!code || !entryOf(code) || !shownFor(entryOf(code).p)) continue;
      ctx.lineWidth = lw(2);
      ctx.strokeStyle = colors.ink;
      ctx.stroke(outlineOf(code));
    }
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i];
      const t = (now - f.start) / f.dur;
      if (t >= 1) { fx.splice(i, 1); continue; }
      const cm = byCode.get(f.code);
      const ease = 1 - Math.pow(1 - t, 3);
      if (useShapes() && shapes.coarse.c[f.code] && t < 0.6) {
        ctx.globalAlpha = 0.75 * (1 - t / 0.6);
        ctx.fillStyle = colors.flash;
        ctx.fill(communePath(f.code, lodFor(cm.dep)), 'evenodd');
        ctx.globalAlpha = 1;
      }
      const r0 = Math.max(dispR(cm), 3.5 / ppu);
      ctx.globalAlpha = 0.9 * (1 - t);
      ctx.strokeStyle = f.color;
      ctx.lineWidth = lw(f.strong ? 2.5 : 1.5);
      ctx.beginPath();
      ctx.arc(cm.x, cm.y, r0 * (1 + 3 * ease), 0, 2 * Math.PI);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
  function pulse(c, colorIndex, strong) {
    if (reduceMotion) return;
    const color = colorIndex === null || colorIndex === undefined ? colors.muted : colors.p[colorIndex];
    fx.push({ code: c.code, color, strong, start: performance.now(), dur: strong ? 1400 : 900 });
    schedule();
  }

  // ----- survol
  function hitTest(e) {
    const r = canvas.getBoundingClientRect();
    const u = toUnits(e.clientX - r.left, e.clientY - r.top);
    const sh = current();
    if (useShapes()) {
      hitCtx.setTransform(0.25, 0, 0, 0.25, 0, 0);
      for (const g of sh.groups.values()) {
        if (!shownFor(g.pid)) continue;
        for (const code of g.codes) {
          const bb = shapes.bbox.get(code);
          if (!bb || u.x < bb[0] || u.x > bb[2] || u.y < bb[1] || u.y > bb[3]) continue;
          const p = communePath(code, lodFor(g.dep));
          if (p && hitCtx.isPointInPath(p, u.x * 0.25, u.y * 0.25, 'evenodd')) return code;
        }
      }
    }
    // points : le plus petit disque qui contient le pointeur (il est dessiné au-dessus)
    const minR = 6 / (fit.s * view.k);
    for (let i = sh.dots.length - 1; i >= 0; i--) {
      const code = sh.dots[i];
      if (useShapes() && shapes.coarse.c[code]) continue;
      if (!shownFor((entryOf(code) || {}).p)) continue;
      const cm = byCode.get(code);
      const r = Math.max(dispR(cm), minR);
      if ((u.x - cm.x) ** 2 + (u.y - cm.y) ** 2 <= r * r) return code;
    }
    return null;
  }

  // bulle centrée au-dessus du curseur, gardée dans la carte d'après sa vraie largeur (un nom long la faisait
  // déborder à droite : barres de défilement qui clignotaient)
  function placeTip(e, box) {
    tip.hidden = false;
    const demi = Math.min(tip.offsetWidth / 2 + 6, box.width / 2);
    const x = Math.min(Math.max(e.clientX - box.left, demi), box.width - demi);
    tip.style.left = `${x}px`;
    tip.style.top = `${Math.max(e.clientY - box.top, tip.offsetHeight + 16)}px`;
  }
  function showTip(code, e) {
    const c = byCode.get(code);
    if (!c) return;
    const entry = entryOf(code);
    const box = canvas.parentElement.getBoundingClientRect();
    tip.textContent = '';
    if (SPECTATOR) {                  // vue spectateur : le joueur seulement, pas la commune
      if (!entry) { hideTip(); return; }
      const by = document.createElement('span');
      by.className = 'by';
      setColorClass(tip, colorOf(entry.p));
      by.textContent = L('trouvee_par', { joueur: playerName(players.get(entry.p)) });
      tip.append(by);
      placeTip(e, box);
      return;
    }
    const b = document.createElement('b'); b.textContent = nomInfo(c);
    const s = document.createElement('span');
    s.textContent = SANS ? ` · ${depLong(c.dep)}` : ` · ${depLong(c.dep)} · ${L('hab', { n: c.pop })} · ${areaText(c.area)}`;
    tip.append(b, s);
    if (entry) {
      const line = document.createElement('div');
      const by = document.createElement('span');
      by.className = 'by';
      setColorClass(tip, colorOf(entry.p));
      by.textContent = playerName(players.get(entry.p));
      const when = document.createElement('span');
      when.textContent = ` · ${whenText(entry.t)}`;
      line.append(by, when);
      tip.append(line);
    }
    placeTip(e, box);
  }
  function hideTip() { tip.hidden = true; }

  function whenText(t) {
    const d = new Date(t);
    const today = fmtDayKey.format(new Date(Date.now() + clockOffset));
    return fmtDayKey.format(d) === today ? fmtTime.format(d) : `${fmtDay.format(d)}, ${fmtTime.format(d)}`;
  }

  // ---------- liste ----------
  function homonymLabels(c) {
    if (labelCache.has(c.key)) return labelCache.get(c.key);
    const group = index.get(c.key);
    const perReg = new Map();
    for (const m of group) perReg.set(m.reg, (perReg.get(m.reg) || 0) + 1);
    const labels = new Map();
    for (const m of group) {
      labels.set(m.code, perReg.get(m.reg) === 1 ? regions[m.reg] : depLong(m.dep));
    }
    labelCache.set(c.key, labels);
    return labels;
  }
  function placeOf(c) {
    return index.get(c.key).length > 1 ? homonymLabels(c).get(c.code) : depLong(c.dep);
  }

  function makeRow(c, animate) {
    const li = document.createElement('li');
    li.className = 'row';
    li.dataset.code = c.code;
    const who = document.createElement('span'); who.className = 'who';
    const name = document.createElement('span'); name.className = 'name';
    const meta = document.createElement('span'); meta.className = 'meta';
    who.append(name, meta);
    const pop = document.createElement('span'); pop.className = 'pop';
    const del = document.createElement('button'); del.type = 'button'; del.className = 'del'; del.textContent = '×';
    li.append(who, pop, del);
    fillRow(li, c.code);
    if (animate && !reduceMotion) {
      li.classList.add('enter');
      li.addEventListener('animationend', (e) => { if (e.animationName === 'flash') li.classList.remove('enter'); });
    }
    return li;
  }
  function fillRow(li, code) {
    const c = byCode.get(code), e = present.get(code);
    if (!c || !e) return;
    setColorClass(li, colorOf(e.p));
    const [who, pop, del] = li.children;
    who.children[0].textContent = nomLong(c);
    const meta = who.children[1];
    meta.textContent = `${placeOf(c)} · ${whenText(e.t)} · `;
    const by = document.createElement('span');
    by.className = 'by';
    by.textContent = playerName(players.get(e.p));
    meta.appendChild(by);
    meta.title = L('trouvee_le', { date: fmtFull.format(new Date(e.t)) });
    pop.textContent = SANS ? '' : !byArea() ? L('hab', { n: c.pop }) : c.surf ? areaText(c.area) : T.horsSurface;
    del.setAttribute('aria-label', L('retirer_aria', { nom: `${nomLong(c)} (${depCourt(c.dep)})` }));
    del.hidden = e.p !== me;          // on ne retire que ses propres communes
  }

  // Ordre d'affichage, mis à jour par insertion.
  // Tri par population : une ligne par commune, order = codes.
  // Tri par date : les communes de même nom forment un bloc repliable, order = noms normalisés ;
  // un bloc est daté par son dernier ajout (Récentes) ou son premier (Anciennes).
  let order = [];
  const grouped = () => sortMode === 'recent' || sortMode === 'old';
  const byArea = () => sortMode === 'large' || sortMode === 'small';
  // filtre de la liste par région ('' = toutes) ; les compteurs et la carte restent sur toute la partie
  let listReg = '', listPlayer = null;          // filtres de la liste (région, joueur)
  const regionOk = (c) => !listReg || c.reg === listReg;
  const inList = (c) => regionOk(c) && (listPlayer === null || (present.get(c.code) || {}).p === listPlayer);
  function shownCodes(key) {                // communes présentes de ce nom, dans la région filtrée
    const set = byKey.get(key);
    if (!set) return [];
    return listReg || listPlayer !== null ? [...set].filter((code) => inList(byCode.get(code))) : [...set];
  }
  function updateEmpty() {
    const none = order.length === 0;
    emptyEl.hidden = !none;
    if (none) {
      emptyEl.innerHTML = present.size === 0 ? L('liste.vide') : L('liste.vide_filtre');
    }
  }
  const collator = new Intl.Collator('fr', { sensitivity: 'base' });
  function cmp(a, b) {
    const ea = present.get(a).eid, eb = present.get(b).eid;
    if (sortMode === 'recent') return eb - ea;
    if (sortMode === 'old') return ea - eb;
    const ca = byCode.get(a), cb = byCode.get(b);
    if (sortMode === 'short' || sortMode === 'long') {
      const na = nomLong(ca), nb = nomLong(cb);
      const d = na.length - nb.length;
      return (sortMode === 'short' ? d : -d) || collator.compare(na, nb) || ea - eb;
    }
    if (byArea()) {
      // surfaces qui comptent seulement ; les autres (outre-mer) et surfaces inconnues à la fin
      const va = ca.surf ? ca.area : null, vb = cb.surf ? cb.area : null;
      if (va === null || vb === null) return (va === null) - (vb === null) || ea - eb;
      return (sortMode === 'large' ? vb - va : va - vb) || ea - eb;
    }
    return (sortMode === 'desc' ? cb.pop - ca.pop : ca.pop - cb.pop) || ea - eb;
  }
  function placeRow(code) {
    let lo = 0, hi = order.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cmp(order[mid], code) < 0) lo = mid + 1; else hi = mid;
    }
    order.splice(lo, 0, code);
    const next = lo + 1 < order.length ? rows.get(order[lo + 1]) : null;
    listEl.insertBefore(rows.get(code), next);
    updateEmpty();
  }
  function unplaceRow(code) {
    const i = order.indexOf(code);
    if (i >= 0) order.splice(i, 1);
  }
  function itemEid(key) {
    let v = sortMode === 'recent' ? -Infinity : Infinity;
    for (const code of shownCodes(key)) {
      const e = present.get(code).eid;
      v = sortMode === 'recent' ? Math.max(v, e) : Math.min(v, e);
    }
    return v;
  }
  function itemEl(key) {
    const codes = shownCodes(key);
    return codes.length > 1 ? groupEls.get(key) : rows.get(codes[0]);
  }
  function elFor(code) {
    const c = byCode.get(code);
    return (grouped() && c && groupEls.get(c.key)) || rows.get(code);
  }

  function makeGroup(key) {
    const g = document.createElement('li');
    g.className = 'group';
    g.dataset.key = key;
    const head = document.createElement('button'); head.type = 'button'; head.className = 'group-head';
    const who = document.createElement('span'); who.className = 'who';
    const name = document.createElement('span'); name.className = 'name';
    const meta = document.createElement('span'); meta.className = 'meta';
    who.append(name, meta);
    const pop = document.createElement('span'); pop.className = 'pop';
    const chev = document.createElement('span'); chev.className = 'chev'; chev.setAttribute('aria-hidden', 'true'); chev.textContent = '▸';
    head.append(who, pop, chev);
    const sub = document.createElement('ol'); sub.className = 'group-sub';
    const open = openGroups.has(key);
    head.setAttribute('aria-expanded', String(open));
    sub.hidden = !open;
    g.append(head, sub);
    return g;
  }
  function fillGroup(g, key) {
    const codes = shownCodes(key).sort((a, b) => byCode.get(b).pop - byCode.get(a).pop || a.localeCompare(b));
    const all = index.get(key).filter(regionOk);     // homonymes du pays (ou de la région filtrée)
    const [head, sub] = g.children;
    for (const code of codes) {                                      // communes par population décroissante
      const li = rows.get(code);
      if (sub.hidden) li.classList.remove('enter');                  // pas d'éclair rejoué à l'ouverture du bloc
      sub.appendChild(li);
    }
    // date affichée = celle qui place le bloc : dernier ajout (Récentes) ou premier (Anciennes)
    const newest = sortMode !== 'old';
    let pop = 0, ref = null;
    const perPlayer = new Map();
    for (const code of codes) {
      const e = present.get(code);
      pop += byCode.get(code).pop;
      if (!ref || (newest ? e.eid > ref.eid : e.eid < ref.eid)) ref = e;
      perPlayer.set(e.p, (perPlayer.get(e.p) || 0) + 1);
    }
    const who = [...perPlayer].sort((a, b) => b[1] - a[1]).map(([p]) => p);
    setColorClass(g, colorOf(who[0]));
    const [name, meta] = head.children[0].children;
    name.textContent = nomGroupe(all[0]);
    meta.textContent = `${codes.length < all.length ? L('groupe.sur', { k: codes.length, n: all.length }) : L('communes', { n: all.length })} · ${whenText(ref.t)} · `;
    who.forEach((pid, i) => {
      if (i) meta.append(', ');
      const by = document.createElement('span');
      by.className = 'by';
      setColorClass(by, colorOf(pid));
      by.textContent = playerName(players.get(pid));
      meta.appendChild(by);
    });
    meta.title = L(newest ? 'groupe.dernier' : 'groupe.premier', { date: fmtFull.format(new Date(ref.t)) });
    head.children[1].textContent = L('hab', { n: pop });
    head.setAttribute('aria-label', L('groupe.aria', { nom: nomGroupe(all[0]), n: codes.length, pop }));
  }

  // remet en place les noms touchés par les derniers événements (tri par date)
  function flushItems(live) {
    const keys = [...dirtyKeys];
    dirtyKeys.clear();
    if (!grouped()) return;
    const touched = new Set(keys);
    order = order.filter((k) => !touched.has(k));       // les autres gardent leur date : order reste trié
    for (const key of keys) placeItem(key, live);
  }
  function placeItem(key, live) {
    const codes = shownCodes(key);
    let g = groupEls.get(key);
    if (g && codes.length < 2) { g.remove(); groupEls.delete(key); g = null; }
    if (!codes.length) { updateEmpty(); return; }
    let el;
    if (codes.length > 1) {
      const fresh = !g;
      if (fresh) { g = makeGroup(key); groupEls.set(key, g); }
      fillGroup(g, key);
      if (fresh && live && !reduceMotion) {
        g.classList.add('enter');
        g.addEventListener('animationend', (e) => { if (e.animationName === 'flash') g.classList.remove('enter'); });
      }
      el = g;
    } else {
      el = rows.get(codes[0]);
    }
    const t = itemEid(key);
    let lo = 0, hi = order.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const tm = itemEid(order[mid]);
      if (sortMode === 'recent' ? tm > t : tm < t) lo = mid + 1; else hi = mid;
    }
    order.splice(lo, 0, key);
    listEl.insertBefore(el, lo + 1 < order.length ? itemEl(order[lo + 1]) : null);
    updateEmpty();
  }

  function renderList() {
    if (SPECTATOR) return;            // vue spectateur : pas de liste des communes
    const frag = document.createDocumentFragment();
    groupEls.clear();
    if (grouped()) {
      const keys = [...byKey.keys()].filter((k) => shownCodes(k).length);
      const t = new Map(keys.map((k) => [k, itemEid(k)]));
      order = keys.sort((a, b) => (sortMode === 'recent' ? t.get(b) - t.get(a) : t.get(a) - t.get(b)));
      for (const key of order) {
        const codes = shownCodes(key);
        if (codes.length > 1) {
          const g = makeGroup(key);
          groupEls.set(key, g);
          fillGroup(g, key);
          frag.appendChild(g);
        } else {
          frag.appendChild(rows.get(codes[0]));
        }
      }
    } else {
      order = [...present.keys()].filter((code) => inList(byCode.get(code))).sort(cmp);
      for (const code of order) frag.appendChild(rows.get(code));
    }
    listEl.textContent = '';
    listEl.appendChild(frag);
    updateEmpty();
  }
  function revealRow(li) {
    // ne fait défiler que la liste (sur ordinateur), jamais la page pendant la saisie
    if (!li || !li.isConnected || listScroll.scrollHeight <= listScroll.clientHeight + 1) return;
    const top = li.offsetTop - listScroll.offsetTop;
    if (top < listScroll.scrollTop || top + li.offsetHeight > listScroll.scrollTop + listScroll.clientHeight) {
      listScroll.scrollTo({ top: Math.max(0, top - listScroll.clientHeight / 3), behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  }

  // ---------- saisie ----------
  // Les noms tapés pendant qu'une saisie est en cours d'envoi sont mis en file, puis traités dans l'ordre.
  let submitting = false;
  const queue = [];
  function submitName(raw) {
    const text = raw.trim();
    if (!text) return;
    input.value = '';
    queue.push(text);
    if (!submitting) drainQueue();
  }
  async function drainQueue() {
    submitting = true;
    while (queue.length) await tryAdd(queue.shift());
    submitting = false;
  }
  async function tryAdd(text) {
    const group = trouver(text);
    if (!group) {
      shake();
      const special = SAISIE && SAISIE.inconnu ? SAISIE.inconnu(text) : null;     // Tōkyō : une préfecture
      setFeedback('err', special ? esc(special) : L('msg.inconnue', { nom: esc(text) }));
      return;
    }
    const missing = group.filter((m) => !present.has(m.code));
    if (!missing.length) {
      // déjà trouvée(s) : comme un clic dans la liste, la carte va dessus (hors quota)
      shake();
      setFeedback('err', group.length === 1
        ? L('msg.deja1', { nom: esc(nomLong(group[0])), par: foundBy(group) })
        : L('msg.dejaN', { n: group.length, nom: esc(nomSaisie(group, text)), par: foundBy(group) }));
      revealRow(elFor(sortedFirst(group.map((m) => m.code))));
      centerOn(group);
      for (const m of group) pulse(m, colorOf(present.get(m.code).p), false);
      return;
    }
    if (quotaLeft() === 0) {
      shake();
      setFeedback('err', limit.mode === 'reserve'
        ? L('msg.reserve', { noms: namesText(limit.next), heure: hourText(limit.reset) })
        : L('msg.limite', { gain: limit.gain, heure: hourText(limit.reset) }));
      return;
    }

    setFeedback('', `${esc(group.length === 1 ? nomLong(group[0]) : nomSaisie(group, text))}…`);
    try {
      await post('ajouter', { codes: missing.map((m) => m.code) });
      const added = missing.filter((m) => present.has(m.code));
      const pop = added.reduce((s, m) => s + m.pop, 0);
      let msg;
      if (group.length === 1) {
        msg = SANS ? L('msg.ajoutee_sans', { nom: esc(nomLong(added[0])), lieu: esc(placeOf(added[0])) })
          : L('msg.ajoutee', { nom: esc(nomLong(added[0])), lieu: esc(placeOf(added[0])), pop: L('hab', { n: pop }) });
      } else {
        const before = group.filter((m) => !added.includes(m));
        const already = before.length;
        msg = L(SANS ? 'msg.ajoutees_sans' : 'msg.ajoutees', { nom: esc(nomSaisie(group, text)), n: added.length, pop: L('hab', { n: pop }) })
          + (already ? L('msg.deja_la', { n: already, par: foundBy(before) }) : '');
      }
      setFeedback('ok', msg);
      if (added.length) {
        revealRow(elFor(sortedFirst(added.map((m) => m.code))));
        centerOn(added);   // aucune dans la vue : la carte va sur la plus peuplée
      }
    } catch (err) {
      shake();
      setFeedback('err', esc(err.message));
      if (!input.value && !queue.length) input.value = text;
    }
  }
  // « Hugo à 11:24 » pour une commune, « Hugo, Léa et Zoé » pour plusieurs (par nombre de communes)
  function foundBy(communes) {
    const who = (pid) => (pid === me ? L('vous') : `<strong>${esc(playerName(players.get(pid)))}</strong>`);
    const entries = communes.map((m) => present.get(m.code)).filter(Boolean);
    if (!entries.length) return L('quelquun_min');
    if (entries.length === 1) {
      const en = entries[0];
      return `${who(en.p)} (${esc(whenText(en.t))})`;
    }
    const count = new Map();
    for (const en of entries) count.set(en.p, (count.get(en.p) || 0) + 1);
    const names = [...count].sort((a, b) => b[1] - a[1]).map(([pid]) => who(pid));
    return names.length === 1 ? names[0] : L('et', { a: names.slice(0, -1).join(', '), b: names[names.length - 1] });
  }
  function sortedFirst(codes) {
    return codes.filter((c) => present.has(c)).sort(cmp)[0];
  }

  // Réserve de noms du joueur (Infinity : pas de limite), calculée par le serveur (limit_info()) ; passé reset, la
  // prochaine heure pleine qui rapporte des noms, elle a gagné next en attendant la réponse suivante.
  function quotaLeft() {
    if (!limit) return Infinity;
    const now = Date.now() + clockOffset;
    if (now >= limit.reset) return Math.min(limit.cap, limit.left + limit.next);
    return limit.left;
  }
  function hourText(ms) { return L('heure', { h: fmtHour.format(new Date(ms)).replace(/\s*h$/, '') }); }
  function namesText(n) { return L('noms', { n }); }
  let quotaTimer = null;
  function countdown(ms) {
    const s = Math.ceil(ms / 1000), two = (n) => String(n).padStart(2, '0');
    const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    return (d > 0 ? `${L('jours', { n: d })} ` : '') + `${two(h)}:${two(m)}:${two(s % 60)}`;
  }
  function updateQuota() {
    clearTimeout(quotaTimer);
    const base = L('aide');
    sign.removeAttribute('title');
    const loading = input.placeholder === L('chargement') || input.placeholder === L('indisponible');
    // partie à ouverture programmée pas encore ouverte : champ fermé, compte à rebours, synchronisation à l'heure dite
    const avant = opens === null ? 0 : opens - (Date.now() + clockOffset);
    if (avant > 0) {
      const d = new Date(opens);
      const today = d.toDateString() === new Date().toDateString();
      sign.classList.add('is-locked');
      input.dataset.ouverture = '1';
      if (!loading) {
        if (document.activeElement === input) input.blur();
        input.value = '';
        input.disabled = true;
        const hm = d.toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' });
        input.placeholder = today ? L('ouverture.heure', { heure: hm })
          : L('ouverture.date', { date: d.toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' }), heure: hm });
      }
      hint.textContent = L('ouverture.aide', { compte: countdown(avant) });
      quotaTimer = avant <= 1000 ? setTimeout(() => { opens = null; poll(); updateQuota(); }, avant + 300)
        : setTimeout(updateQuota, (avant % 1000 || 1000) + 20);
      return;
    }
    if (input.dataset.ouverture) {   // vient d'ouvrir
      delete input.dataset.ouverture;
      sign.classList.remove('is-locked');
      if (!loading) { input.disabled = false; input.placeholder = L('saisie'); }
    }
    if (!limit) { hint.textContent = base; return; }
    const left = quotaLeft();
    const locked = left === 0;
    const reserve = limit.mode === 'reserve';
    const at = hourText(limit.reset);
    sign.classList.toggle('is-locked', locked);
    if (!loading) {
      input.disabled = locked;
      input.placeholder = !locked ? L('saisie') : reserve ? L('saisie.reserve', { n: limit.next, heure: at }) : L('saisie.reprise', { heure: at });
    }
    hint.textContent = locked ? L(reserve ? 'aide.reserve' : 'aide.limite') : L('aide.court');
    const q = document.createElement('span');
    q.className = 'quota' + (left <= 5 ? ' is-low' : '');
    if (!reserve) {
      q.textContent = locked
        ? L('quota.heure_bloque', { gain: limit.gain, heure: at })
        : L('quota.heure', { noms: namesText(left), heure: at });
    } else {
      sign.title = L('quota.regle', { gain: limit.gain, nuit: limit.night, debut: limit.creuses[0], fin: limit.creuses[1], plafond: limit.cap });
      q.textContent = locked ? L('quota.bloque', { noms: namesText(limit.next), heure: at })
        : left >= limit.cap ? L('quota.plein', { noms: namesText(left) })
        : L('quota.reste', { noms: namesText(left), n: limit.next, heure: at, plafond: limit.cap });
    }
    hint.appendChild(q);
    const wait = limit.reset - (Date.now() + clockOffset);
    if (wait > 0) quotaTimer = setTimeout(() => { poll(); }, wait + 800);
  }

  // ---------- compteurs ----------
  function tween(node, to, render, instant) {
    const from = node._v ?? 0;
    node._v = to;
    if (instant || reduceMotion || from === to) { node.textContent = render(to); fitStats(); return; }
    cancelAnimationFrame(node._raf);
    const t0 = performance.now(), dur = 520;
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      node.textContent = render(from + (to - from) * e);
      if (p < 1) node._raf = requestAnimationFrame(step); else fitStats();
    };
    node._raf = requestAnimationFrame(step);
  }
  // Si un nombre ne tient pas dans sa colonne, réduit la taille des trois (variable --fit).
  const statsEl = document.querySelector('.stats');
  function fitStats() {
    statsEl.style.setProperty('--fit', '1');
    let r = 1;
    for (const v of statsEl.querySelectorAll('.value')) if (v.scrollWidth > v.clientWidth) r = Math.min(r, v.clientWidth / v.scrollWidth);
    if (r < 1) statsEl.style.setProperty('--fit', String(Math.max(0.5, r * 0.97)));
  }
  if ('ResizeObserver' in window) new ResizeObserver(fitStats).observe(statsEl);
  function updateStats(instant) {
    if (SANS) {
      // Noms, Communes (part des communes), À trouver
      const part = TOTAL_N ? (100 * present.size) / TOTAL_N : 0;
      tween($('stat-n'), byKey.size, (v) => fmt.format(Math.round(v)), instant);
      $('stat-n-sub').textContent = L('joueurs', { n: new Set([...present.values()].map((e) => e.p)).size });
      tween($('stat-pop'), present.size, (v) => fmt.format(Math.round(v)), instant);
      $('stat-pop-sub').textContent = L('stat.part_communes', { pct: `${fmtPct.format(part)}${PCT}` });
      tween($('stat-area'), TOTAL_N - present.size, (v) => fmt.format(Math.round(v)), instant);
      $('stat-area-sub').textContent = L('stat.a_trouver', { n: TOTAL_N - present.size });
      $('share-bar').style.width = `${Math.min(100, part)}%`;
      $('stat-hint').innerHTML = present.size < TOTAL_N ? '' : L('stat.toutes');
      $('tab-communes-n').textContent = fmt.format(present.size);
      return;
    }
    const share = TOTAL_POP ? (100 * totalPop) / TOTAL_POP : 0;
    // noms trouvés (un nom à homonymes compte pour un), puis le nombre de communes en dessous
    tween($('stat-n'), byKey.size, (v) => fmt.format(Math.round(v)), instant);
    // communes trouvées sur le total : « 1 234 / 34 875 communes »
    $('stat-n-sub').textContent = L('communes_sur', { k: present.size, n: TOTAL_N });
    $('stat-n-sub').removeAttribute('title');
    tween($('stat-pop'), totalPop, (v) => fmt.format(Math.round(v)), instant);
    $('stat-pop-sub').textContent = L('stat.pop', { pct: `${fmtPct.format(share)}${PCT}` });
    tween($('stat-area'), totalArea, (v) => km2(Math.max(0, v)), instant);
    $('stat-area-sub').textContent = `${fmt2.format(TOTAL_AREA ? (100 * totalArea) / TOTAL_AREA : 0)}${PCT} ${T.deSurface}`;
    $('share-bar').style.width = `${Math.min(100, share)}%`;
    // indice : population de la plus peuplée des communes pas encore trouvées (sans dire laquelle)
    const missing = byPop.find((c) => !present.has(c.code));
    $('stat-hint').innerHTML = missing
      ? L('stat.indice', { n: missing.pop })
      : L('stat.toutes');
    $('tab-communes-n').textContent = fmt.format(present.size);
  }

  // ---------- joueur courant ----------
  function updateMe() {
    const p = me !== null ? players.get(me) : null;
    if (window.cartesFavicon) {   // punaise de l’onglet à ma couleur (celle de la palette du thème)
      window.cartesFavicon(p && p.color !== null ? getComputedStyle(document.body).getPropertyValue(`--p${p.color}`).trim() || null : null);
    }
    setColorClass(meSwatch, p ? p.color : null);
    meSwatch.classList.toggle('is-unset', !p || p.color === null);
    meNote.hidden = !!p;
    if (document.activeElement !== pseudoInput) pseudoInput.value = p && p.pseudo ? p.pseudo : '';
    pseudoInput.placeholder = p ? L('pseudo.n', { n: p.n }) : L('pseudo');
    meColorBtn.setAttribute('aria-label', p && p.color !== null ? L('couleur.aria', { c: COLOR_NAMES[p.color] || p.color }) : L('couleur.choisir'));
  }
  async function savePseudo() {
    const p = me !== null ? players.get(me) : null;
    const value = pseudoInput.value.replace(/\s+/g, ' ').trim();
    if (value === ((p && p.pseudo) || '')) return;
    if (!value && !p) return;
    try {
      await post('joueur', { pseudo: value });
      setFeedback('ok', value ? L('msg.pseudo', { nom: esc(value) }) : L('msg.pseudo_retire'));
    } catch (err) {
      setFeedback('err', esc(err.message));
      pseudoInput.value = (p && p.pseudo) || '';
    }
  }
  pseudoInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); pseudoInput.blur(); }
    if (e.key === 'Escape') { const p = players.get(me); pseudoInput.value = (p && p.pseudo) || ''; pseudoInput.blur(); }
  });
  pseudoInput.addEventListener('blur', savePseudo);

  function buildPalette() {
    for (let i = 0; i < PALETTE; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `pc-${i}`;
      b.dataset.color = String(i);
      paletteEl.appendChild(b);
    }
  }
  function updatePalette() {
    const takenBy = new Map();
    for (const p of visiblePlayers()) if (p.color !== null) takenBy.set(p.color, p);
    for (const b of paletteEl.children) {
      const i = parseInt(b.dataset.color, 10);
      const owner = takenBy.get(i);
      const mine = owner && owner.id === me;
      b.disabled = !!owner && !mine;
      b.classList.toggle('is-mine', !!mine);
      const label = COLOR_NAMES[i] || L('couleur.n', { n: i + 1 });
      b.title = owner && !mine ? L('couleur.prise', { c: label, joueur: playerName(owner) }) : label;
      b.setAttribute('aria-label', b.title);
    }
  }
  function togglePalette(open) {
    const show = open === undefined ? paletteEl.hidden : open;
    paletteEl.hidden = !show;
    meColorBtn.setAttribute('aria-expanded', String(show));
    if (show) {
      toggleDevice(false);
      updatePalette();
      const first = paletteEl.querySelector('button.is-mine') || paletteEl.querySelector('button:not(:disabled)');
      if (first) first.focus();
    }
  }
  meColorBtn.addEventListener('click', () => togglePalette());
  paletteEl.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const color = parseInt(b.dataset.color, 10);
    togglePalette(false);
    meColorBtn.focus();
    const p = players.get(me);
    if (p && p.color === color) return;
    try {
      await post('joueur', { color });
      setFeedback('ok', L('msg.couleur', { c: esc(COLOR_NAMES[color] || '') }));
    } catch (err) {
      setFeedback('err', esc(err.message));
    }
  });
  paletteEl.addEventListener('keydown', (e) => { if (e.key === 'Escape') { togglePalette(false); meColorBtn.focus(); } });
  document.addEventListener('click', (e) => {
    if (!paletteEl.hidden && !paletteEl.contains(e.target) && !meColorBtn.contains(e.target)) togglePalette(false);
  });

  // ---------- autre appareil (code joueur) ----------
  const deviceBtn = $('device-btn'), devicePanel = $('device'), deviceInput = $('device-input');
  async function toggleDevice(open) {
    const show = open === undefined ? devicePanel.hidden : open;
    devicePanel.hidden = !show;
    deviceBtn.setAttribute('aria-expanded', String(show));
    if (!show) return;
    togglePalette(false);
    $('device-mine').hidden = me === null;
    if (me !== null) {
      $('device-code').textContent = '····-····';
      $('device-link').value = '';
      try {
        const r = await fetch(`${API}/code`, { credentials: 'same-origin', cache: 'no-store' });
        const data = await r.json();
        if (r.ok) {
          $('device-code').textContent = data.code;
          $('device-link').value = personalLink(data.code);
        }
      } catch (_) { /* le code reste masqué, l'autre partie du panneau fonctionne */ }
    } else {
      deviceInput.focus();
    }
  }
  deviceBtn.addEventListener('click', () => toggleDevice());
  $('device-link').addEventListener('focus', (e) => e.target.select());
  // Reprend le joueur d'un code (formulaire « Autre appareil » ou lien personnel ?code=…).
  // Les communes du joueur de cet appareil passent à celui du code : on demande d'abord s'il en a.
  async function claimCode(code, fromLink) {
    const before = me;
    let mine = 0;
    for (const en of present.values()) if (en.p === me) mine++;
    if (mine && !window.confirm((fromLink ? L('confirm.lien') : '') + L('confirm.fusion', { n: mine }))) return false;
    const res = await post('code', { code });
    const p = players.get(me);
    const name = `<strong>${esc(playerName(p))}</strong>`;
    setFeedback('ok', me === before
      ? L('msg.meme_joueur')
      : res.moved
        ? L('msg.fusion', { n: res.moved, nom: name })
        : L('msg.repris', { nom: name }));
    return true;
  }
  $('device-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = deviceInput.value.trim();
    if (!code) return;
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    try {
      if (await claimCode(code, false)) {
        deviceInput.value = '';
        toggleDevice(false);
      }
    } catch (err) {
      setFeedback('err', esc(err.message));
      deviceInput.select();
    } finally {
      btn.disabled = false;
    }
  });
  // Lien personnel : …/JETON?code=XXXX-XXXX (à mettre en favori quand le navigateur oublie les cookies).
  // Le code est retiré de la barre d'adresse tout de suite, pour qu'on ne le partage pas en copiant l'adresse.
  // (de même que ?ancien=0, retour d'une recherche de joueur sur l'ancien domaine du jeu)
  const linkParams = new URLSearchParams(location.search);
  const linkCode = linkParams.get('code');
  if (linkCode !== null || linkParams.has('ancien')) {
    const rest = new URLSearchParams(location.search);       // les autres paramètres restent
    rest.delete('code');
    rest.delete('ancien');
    const q = rest.toString().replace(/=(?=&|$)/g, '');
    try { history.replaceState(null, '', location.pathname + (q ? `?${q}` : '') + location.hash); } catch (_) { /* adresse inchangée */ }
  }
  const personalLink = (code) => `${location.origin}${location.pathname}?code=${code}`;
  async function claimFromLink() {
    if (!linkCode) return;
    const clean = (c) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');
    try {
      if (me !== null) {
        const r = await fetch(`${API}/code`, { credentials: 'same-origin', cache: 'no-store' });
        if (r.ok && clean((await r.json()).code) === clean(linkCode)) return;     // déjà ce joueur
      }
      await claimCode(linkCode, true);
    } catch (err) {
      setFeedback('err', L('msg.lien_perso', { msg: esc(err.message) }));
    }
  }
  devicePanel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { toggleDevice(false); deviceBtn.focus(); } });

  // ---------- export PDF (A3 portrait) ----------
  // Bibliothèque, polices et traits de la carte ne sont chargés qu'au premier export.
  // Couleurs des joueurs sur papier : valeurs du thème clair de style.css (--p0 … --p31), à garder identiques.
  const PRINT_COLORS = ['#c8102e', '#1f5fd1', '#178a45', '#e06c00', '#7b3fc4', '#00879a', '#d4307f', '#6f8a00',
    '#8a5523', '#303a9e', '#c99a00', '#00a37f', '#f2554a', '#4f6b8a', '#96195d', '#2b95e8', '#a8621a', '#3c4148',
    '#9a6be0', '#58a832', '#7d1128', '#173f6e', '#0e6340', '#b0179e', '#0fb5d4', '#f0975a', '#7a7340', '#6d7ff0',
    '#4a1d5e', '#c8a46e', '#00c060', '#4e2a14'];
  const PDF_FONTS = [
    { file: 'Barlow-Regular.ttf', family: 'Barlow', style: 'normal' },
    { file: 'Barlow-SemiBold.ttf', family: 'Barlow', style: 'bold' },
    { file: 'BarlowCondensed-SemiBold.ttf', family: 'BarlowCondensed', style: 'normal' },
    { file: 'BarlowCondensed-Bold.ttf', family: 'BarlowCondensed', style: 'bold' },
  ];
  const fmtLong = new Intl.DateTimeFormat(LOC, { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'short' });
  const fmtDate = new Intl.DateTimeFormat(LOC, { timeZone: 'Europe/Paris', dateStyle: 'long' });
  let pdfAssets = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error(L('pdf.lib')));
      document.head.appendChild(s);
    });
  }
  async function fetchBase64(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(L('pdf.fichier', { n: String(r.status) }));
    const bytes = new Uint8Array(await r.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function loadPdfAssets() {
    if (!pdfAssets) {
      pdfAssets = Promise.all([
        window.jspdf ? null : loadScript(`${LIBS}/jspdf.umd.min.js?v=${VLIBS}`),
        window.qrcodegen ? null : loadScript(`${LIBS}/qrcodegen.js?v=${VLIBS}`),
        Promise.all(PDF_FONTS.map((f) => fetchBase64(`${LIBS}/fonts/${f.file}?v=${VLIBS}`))),
        fetch(`${BASE}/data/carte-pdf.json?v=${VERSION}`).then((r) => {
          if (!r.ok) throw new Error(L('pdf.carte', { n: String(r.status) }));
          return r.json();
        }),
      ]).then(([, , fonts, lines]) => ({ fonts, lines }));
      pdfAssets.catch(() => { pdfAssets = null; });
    }
    return pdfAssets;
  }

  function hexRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function slug(s) {
    return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
  }

  function buildPdf(lines, fonts) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a3', compress: true });
    PDF_FONTS.forEach((f, i) => { doc.addFileToVFS(f.file, fonts[i]); doc.addFont(f.file, f.family, f.style); });
    doc.setProperties({ title: gameTitle || SITE, creator: SITE });

    const PW = 297, PH = 420, M = 16, K = 72 / 25.4, CW = PW - 2 * M;
    const INK = [23, 33, 44], MUTED = [91, 102, 115], RED = [200, 16, 46], RULE = [212, 218, 225];
    const n2 = (v) => v.toFixed(2);
    const P = (x, y) => `${n2(x * K)} ${n2((PH - y) * K)}`;     // mm (origine en haut) -> points PDF
    const rgbOp = (c, op) => `${n2(c[0] / 255)} ${n2(c[1] / 255)} ${n2(c[2] / 255)} ${op}`;
    const raw = (s) => doc.internal.write(s);
    const num = (v) => fmt.format(v).replace(/ /g, ' ');   // Barlow n'a pas l'espace fine insécable
    const nb = (t) => t.replace(/\u202f/g, '\u00a0');           // idem pour un texte déjà formaté
    const font = (family, style, size, color) => {
      doc.setFont(family, style);
      doc.setFontSize(size);
      doc.setTextColor(...color);
    };
    // Retire les symboles absents de la police (emoji…). S'il manque une lettre (alphabet non latin),
    // le texte entier est jugé illisible et la fonction renvoie '' (l'appelant met un nom de secours).
    const printable = (s) => {
      const meta = doc.getFont().metadata;
      let out = '';
      for (const ch of s.replace(/ /g, ' ')) {
        if (/\s/.test(ch)) { out += ' '; continue; }
        if (meta.characterToGlyph(ch.codePointAt(0)) !== 0) { out += ch; continue; }
        if (/\p{L}/u.test(ch)) return '';
      }
      return out.replace(/\s+/g, ' ').trim();
    };
    const fit = (s, maxW) => {
      if (doc.getTextWidth(s) <= maxW) return s;
      while (s.length > 1 && doc.getTextWidth(`${s}…`) > maxW) s = s.slice(0, -1);
      return `${s.trimEnd()}…`;
    };
    // texte espacé (charSpace) aligné à droite : l'option align de jsPDF ne compte pas tout l'espacement
    const textRight = (t, x, yy, cs) => doc.text(t, x - doc.getTextWidth(t) - cs * (t.length - 1), yy, { charSpace: cs });
    const pc = EN ? '%' : '\u00a0%';
    const pctText = (v) => (v > 0 && v < 0.05 ? `<\u00a0${fmtPct.format(0.1)}${pc}` : `${fmtPct.format(v)}${pc}`);
    const pdfName = (p) => {
      if (!p) return L('pdf.inconnu');
      return (p.pseudo && printable(p.pseudo)) || L('joueur_n', { n: p.n });
    };

    // ---- statistiques
    const stats = playerStats([...players.values()], '');
    let total = 0;
    for (const code of present.keys()) {
      const c = byCode.get(code);
      if (c) total += c.pop;
    }
    // ordre du classement choisi dans l'onglet Joueurs (communes par défaut)
    const ranking = [...players.values()].filter((p) => stats.get(p.id).n > 0).sort(rankCompare(stats));
    const firstAdd = journal.find((ev) => ev.k === 'a');
    const now = new Date(Date.now() + clockOffset);

    // ---- QR code de la partie, en haut à droite. Il descend un peu dans le coin nord-est de la carte,
    // qui est vide en France (Belgique, Allemagne) : vérifié pour tous les cas d'en-tête dans les tests.
    // Pays dont ce coin n'est pas vide (Hokkaidō) : territoire.pdf_qr de jeu.php, [x, y] du coin haut gauche du QR
    // code en unités de carte, dans une mer vide, et 'droite' pour aligner les légendes à sa droite (sinon à gauche) ;
    // le bloc est alors dessiné après l'en-tête.
    const joinUrl = `${location.origin}/${TOKEN}`;
    const QR = 36;
    const drawQr = (qrX, qrY, left) => {
      const xr = left ? qrX : qrX + QR;           // bord d'alignement des légendes
      const qr = qrcodegen.QrCode.encodeText(joinUrl, qrcodegen.QrCode.Ecc.MEDIUM);
      const mod = QR / qr.size;
      const at = (c, r) => P(qrX + c * mod, qrY + r * mod);
      let q = 'q\n0 0 0 rg\n';
      for (let r = 0; r < qr.size; r++) {
        for (let c = 0; c < qr.size;) {
          if (!qr.getModule(c, r)) { c++; continue; }
          let e = c;
          while (e < qr.size && qr.getModule(e, r)) e++;
          q += `${at(c, r)} m ${at(e, r)} l ${at(e, r + 1)} l ${at(c, r + 1)} l h\n`;   // une rangée de modules noirs
          c = e;
        }
      }
      raw(`${q}f\nQ\n`);
      doc.link(qrX, qrY, QR, QR, { url: joinUrl });
      // légende à 4 modules sous le code (zone de silence de la norme)
      const capY = qrY + QR + 4 * mod;
      font('BarlowCondensed', 'normal', 9, MUTED);
      if (left) doc.text(L('pdf.rejoindre'), xr, capY + 2.6, { charSpace: 0.3 });
      else textRight(L('pdf.rejoindre'), xr, capY + 2.6, 0.3);
      const shown = joinUrl.replace(/^https?:\/\//, '');
      font('Barlow', 'bold', 10, INK);
      doc.text(shown, xr, capY + 7.4, left ? {} : { align: 'right' });
      const w = doc.getTextWidth(shown);
      doc.link(left ? xr : xr - w, capY + 4, w, 4.4, { url: joinUrl });

      // règles, dans la bande vide à l'est de la carte (Allemagne, Suisse, Italie) : 28 mm de large
      if (CFG.pdfRegles) return;   // règles ailleurs (drawRules, après la carte)
      if (qrBas) { drawRules(xr - 50, capY + 15, 50); return; }   // sous la carte : colonne plus large
      drawRules(left ? xr : xr - 28, capY + 15, 28);
    };
    // règles « comment jouer » : colonne de rw mm, titre au point (rx, ry)
    const drawRules = (rx, ry, rw) => {
      const rules = [L('pdf.r1'), L('pdf.r2')];
      if (limit && limit.mode === 'reserve') {
        rules.push(L('pdf.r3', { gain: limit.gain, nuit: limit.night, plafond: limit.cap }));
      } else if (limit) rules.push(L('pdf.r3h', { gain: limit.gain }));
      const indent = 4;
      doc.setDrawColor(...RULE);
      doc.setLineWidth(0.25);
      doc.line(rx, ry - 4.5, rx + rw, ry - 4.5);
      font('BarlowCondensed', 'normal', 9, MUTED);
      doc.text(L('pdf.comment'), rx, ry, { charSpace: 0.3 });
      ry += 5.2;
      rules.forEach((rule, i) => {
        font('BarlowCondensed', 'bold', 9, RED);
        doc.text(String(i + 1), rx, ry);
        font('Barlow', 'normal', 8.5, INK);
        const lines = doc.splitTextToSize(rule, rw - indent);
        lines.forEach((line, j) => doc.text(line, rx + indent, ry + j * 3.6));
        ry += lines.length * 3.6 + 1.8;
      });
    };
    // territoire.pdf_qr : [x, y] sur la carte, 'bas' sous la carte (à droite des chiffres), sinon en haut à droite
    const qrBas = CFG.pdfQr === 'bas';
    const qrMap = Array.isArray(CFG.pdfQr) ? CFG.pdfQr : null;
    if (!qrMap && !qrBas) drawQr(PW - M - QR, M, false);

    // ---- en-tête (à gauche du QR code)
    const headW = qrMap || qrBas ? CW : CW - QR - 10;
    let y = M;
    let titleText = gameTitle ? (font('BarlowCondensed', 'bold', 40, INK), printable(gameTitle)) : '';
    if (titleText) {
      font('BarlowCondensed', 'normal', 11, RED);
      doc.text(SITE.toUpperCase(), M, y + 3.6, { charSpace: 0.35 });
      y += 6;
    } else {
      titleText = SITE;
    }
    // titre sur deux lignes au plus : on réduit la taille, puis on coupe
    let tSize = 40, titleLines = [];
    for (const size of [40, 33, 27]) {
      tSize = size;
      font('BarlowCondensed', 'bold', size, INK);
      titleLines = doc.splitTextToSize(titleText, headW);
      if (titleLines.length <= 2) break;
    }
    if (titleLines.length > 2) titleLines = [titleLines[0], fit(titleLines.slice(1).join(' '), headW)];
    const lead = tSize * 0.355, first = tSize * 0.2875;      // 14,2 et 11,5 mm en 40 pt
    titleLines.forEach((line, i) => doc.text(line, M, y + first + i * lead));
    y += first + (titleLines.length - 1) * lead;
    font('Barlow', 'normal', 12, MUTED);
    doc.text(L('pdf.arretee', { date: fmtLong.format(now) }), M, y + 7.5);
    y += 13;

    // ---- carte
    const [, , vbW, vbH] = lines.viewBox;
    const s = CW / vbW;
    const mapTop = y;
    const X = (u) => M + u * s;
    const Y = (v) => mapTop + v * s;
    // QR code et règles : par-dessus la carte (avec un fond de pays voisins, sur un cartouche blanc)
    const qrEtRegles = () => {
      if (lines.fond) {
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(...RULE);
        doc.setLineWidth(0.25);
        if (qrMap) {
          doc.roundedRect(X(qrMap[0]) - 3, Y(qrMap[1]) - 3, QR + 6, QR + 17, 1.5, 1.5, 'FD');
        }
        if (CFG.pdfRegles) doc.roundedRect(X(CFG.pdfRegles[0]) - 3, Y(CFG.pdfRegles[1]) - 9, 51, 36, 1.5, 1.5, 'FD');
      }
      if (qrMap) drawQr(X(qrMap[0]), Y(qrMap[1]), qrMap[2] !== 'droite');
      if (CFG.pdfRegles) drawRules(X(CFG.pdfRegles[0]), Y(CFG.pdfRegles[1]), 45);   // territoire.pdf_regles : [x, y]
    };

    let ops = 'q\n1 J 1 j\n';
    // fond (Groland) : pays voisins en gris clairs, encart des îles
    const pdfChemin = (d) => {
      let out = '';
      for (const m of d.matchAll(/([MLZ])([-\d.]+)?,?([-\d.]+)?/g)) {
        out += m[1] === 'Z' ? 'h\n' : `${P(X(Number(m[2])), Y(Number(m[3])))} ${m[1] === 'M' ? 'm' : 'l'}\n`;
      }
      return out;
    };
    if (lines.fond) {
      ops += `0.3 w ${rgbOp([200, 200, 200], 'RG')}\n`;
      for (const f of lines.fond.pays) {
        const g = 247 - 6 * f.t;
        ops += `${rgbOp([g, g, g], 'rg')}\n${pdfChemin(f.d)}B*\n`;
      }
      // les pays voisins passent sous le Groland (caché par lui) : le Groland en blanc par-dessus
      if (lines.fond.terre) ops += `1 1 1 rg\n${pdfChemin(lines.fond.terre)}f*\n`;
      const e = lines.fond.encart;
      if (e) {
        ops += `0.5 w ${rgbOp([140, 147, 156], 'RG')} ${rgbOp([226, 238, 247], 'rg')}\n${pdfChemin(e.d)}B\n`;
        if (e.iles) ops += `1 1 1 rg\n${pdfChemin(e.iles)}B*\n`;
      }
    }
    ops += `0.4 w ${rgbOp(RULE, 'RG')}\n`;
    for (const ins of lines.insets) {
      ops += `${P(X(ins.x), Y(ins.y + ins.h))} ${n2(ins.w * s * K)} ${n2(ins.h * s * K)} re S\n`;
    }
    const stroke = (list, width, color) => {
      let out = `${width} w ${rgbOp(color, 'RG')}\n`;
      for (const l of list) {
        for (let i = 0; i < l.length; i += 2) out += `${P(X(l[i] / 10), Y(l[i + 1] / 10))} ${i ? 'l' : 'm'}\n`;
        out += 'S\n';
      }
      return out;
    };
    const colorOfPlayer = (pid) => {
      const p = players.get(pid);
      return p ? PRINT_COLORS[p.color] || '#5b6673' : '#5b6673';
    };
    // formes : communes coloriées, puis les limites tirées des mêmes arcs (tout se raccorde)
    const pdfShapes = useShapes();
    let mapLines = lines;
    if (pdfShapes) {
      const arcs = shapes.coarse.arcs;
      const byPlayer = new Map();
      for (const [code, e] of present) {
        if (!shapes.coarse.c[code]) continue;
        if (!byPlayer.has(e.p)) byPlayer.set(e.p, []);
        byPlayer.get(e.p).push(code);
      }
      for (const [pid, codes] of byPlayer) {
        ops += `${rgbOp(hexRgb(colorOfPlayer(pid)), 'rg')}\n`;
        for (const code of codes) {
          for (const loop of shapes.coarse.c[code]) {
            let first = true;
            for (const r of loop) {
              const a = arcs[r >= 0 ? r : ~r], n = a.length / 2;
              for (let j = 0; j < n; j++) {
                const i2 = r >= 0 ? j : n - 1 - j;
                if (!first && j === 0) continue;
                ops += `${P(X(a[2 * i2]), Y(a[2 * i2 + 1]))} ${first ? 'm' : 'l'}\n`;
                first = false;
              }
            }
            ops += 'h\n';
          }
          ops += 'f*\n';
        }
      }
      const kinds = [new Set(), new Set(), new Set()];
      for (const dep in shapes.coarse.l) shapes.coarse.l[dep].forEach((list, k) => list.forEach((i) => kinds[k].add(i)));
      // bouts de trait minuscules : groupes d'arcs reliés par leurs extrémités qui tiennent dans moins de 3 unités.
      // Au milieu des terres (trous et enclaves entre communes), au trait du PDF ils faisaient des points noirs
      // (Japon) : retirés. Les îlots en mer gardent leur contour. Test : autour du groupe (4 points à 1 unité de sa
      // boîte), au moins 3 points dans une commune = au milieu des terres.
      const boites = new Map();   // commune → boîte de ses boucles
      for (const code in shapes.coarse.c) {
        const b = [Infinity, Infinity, -Infinity, -Infinity];
        for (const loop of shapes.coarse.c[code]) for (const r of loop) {
          const a = arcs[r >= 0 ? r : ~r];
          for (let j = 0; j < a.length; j += 2) {
            if (a[j] < b[0]) b[0] = a[j]; if (a[j] > b[2]) b[2] = a[j];
            if (a[j + 1] < b[1]) b[1] = a[j + 1]; if (a[j + 1] > b[3]) b[3] = a[j + 1];
          }
        }
        boites.set(code, b);
      }
      const surTerre = (x, y) => {
        for (const [code, b] of boites) {
          if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && dansCommune(code, x, y)) return true;
        }
        return false;
      };
      const dansCommune = (code, x, y) => {   // pair-impair sur toutes les boucles de la commune
        let dedans = false;
        for (const loop of shapes.coarse.c[code]) {
          const pts = [];
          for (const r of loop) {
            const a = arcs[r >= 0 ? r : ~r], n = a.length / 2;
            for (let j = 0; j < n; j++) { const k = r >= 0 ? j : n - 1 - j; pts.push(a[2 * k], a[2 * k + 1]); }
          }
          for (let j = 0, m = pts.length / 2, l = m - 1; j < m; l = j++) {
            const xi = pts[2 * j], yi = pts[2 * j + 1], xl = pts[2 * l], yl = pts[2 * l + 1];
            if ((yi > y) !== (yl > y) && x < (xl - xi) * (y - yi) / (yl - yi) + xi) dedans = !dedans;
          }
        }
        return dedans;
      };
      const garder = (set) => {
        const ids = [...set], parent = ids.map((_, k) => k), bout = new Map();
        const racine = (k) => { while (parent[k] !== k) { parent[k] = parent[parent[k]]; k = parent[k]; } return k; };
        ids.forEach((i, k) => {
          const a = arcs[i], n = a.length;
          for (const cle of [a[0] + ',' + a[1], a[n - 2] + ',' + a[n - 1]]) {
            if (bout.has(cle)) parent[racine(k)] = racine(bout.get(cle)); else bout.set(cle, k);
          }
        });
        const boite = new Map();
        ids.forEach((i, k) => {
          const r = racine(k), a = arcs[i];
          let b = boite.get(r);
          if (!b) boite.set(r, b = [Infinity, Infinity, -Infinity, -Infinity]);
          for (let j = 0; j < a.length; j += 2) {
            if (a[j] < b[0]) b[0] = a[j]; if (a[j] > b[2]) b[2] = a[j];
            if (a[j + 1] < b[1]) b[1] = a[j + 1]; if (a[j + 1] > b[3]) b[3] = a[j + 1];
          }
        });
        const verdict = new Map();   // groupe → gardé ?
        return ids.filter((i, k) => {
          const g = racine(k), b = boite.get(g);
          if (Math.max(b[2] - b[0], b[3] - b[1]) >= 3) return true;
          if (!verdict.has(g)) {
            const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
            const terre = [[b[0] - 1, cy], [b[2] + 1, cy], [cx, b[1] - 1], [cx, b[3] + 1]].filter((q) => surTerre(q[0], q[1])).length;
            verdict.set(g, terre < 3);
          }
          return verdict.get(g);
        });
      };
      const toFlat = (set) => garder(set).map((i) => Array.from(arcs[i], (v) => Math.round(v * 10)));
      mapLines = { deps: toFlat(kinds[0]), regions: toFlat(kinds[1]), outline: toFlat(kinds[2]) };
    }
    ops += stroke(mapLines.deps, 0.3, [196, 201, 208]);
    ops += stroke(mapLines.regions, 0.55, [140, 147, 156]);
    ops += stroke(mapLines.outline, 0.8, [0, 0, 0]);

    // points : aire proportionnelle à la population, les grosses communes dessous
    // (en mode formes, seulement les rares communes sans contour connu)
    const dotsList = [...present.entries()].map(([code, e]) => ({ c: byCode.get(code), e }))
      .filter((d) => d.c && !(pdfShapes && shapes.coarse.c[d.c.code]))
      .sort((a, b) => b.c.pop - a.c.pop);
    ops += `0.35 w 1 1 1 RG\n`;
    let lastColor = null;
    for (const { c, e } of dotsList) {
      const color = colorOfPlayer(e.p);
      if (color !== lastColor) { ops += `${rgbOp(hexRgb(color), 'rg')}\n`; lastColor = color; }
      const r = (0.42 + Math.sqrt(SANS ? 0 : c.pop) / 420) * K;
      const cx = X(c.x) * K, cy = (PH - Y(c.y)) * K, k = 0.5523 * r;
      ops += `${n2(cx + r)} ${n2(cy)} m ${n2(cx + r)} ${n2(cy + k)} ${n2(cx + k)} ${n2(cy + r)} ${n2(cx)} ${n2(cy + r)} c `
        + `${n2(cx - k)} ${n2(cy + r)} ${n2(cx - r)} ${n2(cy + k)} ${n2(cx - r)} ${n2(cy)} c `
        + `${n2(cx - r)} ${n2(cy - k)} ${n2(cx - k)} ${n2(cy - r)} ${n2(cx)} ${n2(cy - r)} c `
        + `${n2(cx + k)} ${n2(cy - r)} ${n2(cx + r)} ${n2(cy - k)} ${n2(cx + r)} ${n2(cy)} c h B\n`;
    }
    ops += 'Q\n';
    raw(ops);
    qrEtRegles();

    font('BarlowCondensed', 'normal', 7.5, MUTED);
    for (const ins of lines.insets) doc.text(ins.nom.toUpperCase(), X(ins.x + 7), Y(ins.y + 7) + 2.4, { charSpace: 0.2 });
    if (lines.fond) {
      // noms des pays voisins, sauf sous le QR code et les règles
      const cache = [];
      const u = (mm) => mm / s;                // millimètres -> unités de carte
      if (qrMap) cache.push([qrMap[0] - u(6), qrMap[1] - u(6), qrMap[0] + u(QR + 6), qrMap[1] + u(QR + 20)]);
      if (CFG.pdfRegles) cache.push([CFG.pdfRegles[0] - u(6), CFG.pdfRegles[1] - u(12), CFG.pdfRegles[0] + u(54), CFG.pdfRegles[1] + u(30)]);
      for (const f of lines.fond.pays) {
        if (!f.nom || cache.some((b) => f.x > b[0] && f.x < b[2] && f.y > b[1] && f.y < b[3])) continue;
        font('BarlowCondensed', 'bold', Math.min(14, f.fs * s * 2.2), [150, 150, 150]);
        f.nom.forEach((l, i) => doc.text(l, X(f.x), Y(f.y + (i - (f.nom.length - 1) / 2) * f.fs * 1.05) + 1.4, { align: 'center' }));
      }
      const e = lines.fond.encart;
      if (e && e.nom) doc.text(e.nom.toUpperCase(), X(e.x), Y(e.y) + 3, { align: 'center' });
    }

    y = mapTop + vbH * s + 9;
    if (qrBas) drawQr(PW - M - QR, y, false);

    // ---- chiffres clés
    const share = TOTAL_POP ? (100 * total) / TOTAL_POP : 0;
    const blocks = [
      [L('pdf.noms'), num(byKey.size), L('pdf.communes_sur', { k: num(present.size), n: num(TOTAL_N), pct: pctText((100 * present.size) / TOTAL_N) })],
      ...(SANS ? [] : [
        [L('pdf.habitants'), num(total), L('stat.pop', { pct: pctText(share) })],
        [L('pdf.surface'), nb(km2(Math.max(0, totalArea))), `${nb(pctFine(Math.max(0, totalArea), TOTAL_AREA, AREA_EXTRA))} ${T.deSurface}`],
      ]),
      [L('pdf.joueurs'), num(ranking.length), firstAdd ? L('pdf.depuis', { date: fmtDate.format(new Date(firstAdd.t)) }) : L('pdf.aucune')],
    ];
    const bw = CW / 4;
    blocks.forEach(([label, value, sub], i) => {
      const bx = M + i * bw;
      font('BarlowCondensed', 'normal', 9, MUTED);
      doc.text(label, bx, y + 3, { charSpace: 0.3 });
      font('BarlowCondensed', 'bold', 28, INK);
      doc.text(value, bx, y + 13.5);
      font('Barlow', 'normal', 10, MUTED);
      doc.text(fit(sub, bw - 6), bx, y + 19.5);
    });
    y += 27;

    // ---- joueurs
    const footY = PH - 10;
    if (ranking.length) {
      const cols = ranking.length > 10 ? 2 : 1;
      const perCol = Math.ceil(ranking.length / cols);
      const gap = 10;
      const colW = cols === 1 ? Math.min(CW, 170) : (CW - (cols - 1) * gap) / cols;
      const avail = footY - 8 - y;
      const rowH = Math.max(5.2, Math.min(8.5, avail / (perCol + 1.4)));
      const size = rowH >= 7 ? 11 : rowH >= 6 ? 10 : 9;
      const wNum = SANS ? { names: 14, n: 19, pop: 0, area: 0 } : { names: 14, n: 19, pop: 19, area: 19 };
      // en-tête de colonne ; celle du critère de classement est en gras
      const head = (label, x, yy, key) => {
        font('BarlowCondensed', key === rankBy ? 'bold' : 'normal', 9, key === rankBy ? INK : MUTED);
        textRight(label, x, yy, 0.3);
      };
      for (let col = 0; col < cols; col++) {
        const x0 = M + col * (colW + gap);
        const xr = x0 + colW;
        const cxArea = xr, cxPop = xr - wNum.area, cxN = cxPop - wNum.pop, cxK = cxN - wNum.n;
        let ry = y;
        font('BarlowCondensed', 'normal', 9, MUTED);
        doc.text(L('pdf.joueur'), x0, ry + 3, { charSpace: 0.3 });
        head(L('pdf.col_noms'), cxK, ry + 3, 'names');
        head(L('pdf.col_communes'), cxN, ry + 3, 'n');
        if (!SANS) {
          head(L('pdf.col_pop'), cxPop, ry + 3, 'pop');
          head(L('pdf.col_terr'), cxArea, ry + 3, 'area');
        }
        ry += 5;
        doc.setDrawColor(...RULE);
        doc.setLineWidth(0.25);
        doc.line(x0, ry, xr, ry);
        let prev = null, rank = 0;
        ranking.forEach((p, i) => {
          const st = stats.get(p.id);
          if (!prev || rankKey(prev) !== rankKey(st)) rank = i + 1;
          prev = st;
          if (Math.floor(i / perCol) !== col) return;
          const base = ry + rowH * 0.68;
          font('Barlow', 'normal', size, MUTED);
          doc.text(String(rank), x0 + 5, base, { align: 'right' });
          doc.setFillColor(...hexRgb(PRINT_COLORS[p.color] || '#5b6673'));
          doc.circle(x0 + 9.5, ry + rowH / 2, Math.min(2, rowH * 0.28), 'F');
          font('Barlow', 'bold', size, INK);
          doc.text(fit(pdfName(p), cxK - wNum.names - (x0 + 13)), x0 + 13, base);
          font('Barlow', 'normal', size, INK);
          doc.text(num(st.names), cxK, base, { align: 'right' });
          doc.text(num(st.n), cxN, base, { align: 'right' });
          if (!SANS) {
            doc.text(nb(pctFine(st.pop, TOTAL_POP)), cxPop, base, { align: 'right' });
            doc.text(nb(pctFine(st.area, TOTAL_AREA, AREA_EXTRA)), cxArea, base, { align: 'right' });
          }
          ry += rowH;
          doc.line(x0, ry, xr, ry);
        });
      }
    }

    // ---- pied de page
    font('Barlow', 'normal', 7.5, MUTED);
    doc.text(T.sourcesPdf
      + L(pdfShapes || SANS ? 'pdf.formes' : 'pdf.points'),
    M, footY, { maxWidth: CW });
    return doc;
  }

  const exportBtn = $('export-pdf');
  exportBtn.addEventListener('click', async () => {
    if (!booted) return;
    exportBtn.disabled = true;
    setFeedback('', L('pdf.preparation'));
    try {
      const { lines, fonts } = await loadPdfAssets();
      const doc = buildPdf(lines, fonts);
      const day = fmtDayKey.format(new Date(Date.now() + clockOffset));
      doc.save(`${slug(SITE)}-${slug(gameTitle) || TOKEN}-${day}.pdf`);
      setFeedback('ok', L('pdf.ok', { n: present.size }));
    } catch (err) {
      setFeedback('err', L('pdf.erreur', { msg: esc(err.message || String(err)) }));
    } finally {
      exportBtn.disabled = false;
    }
  });

  // ---------- titre et partage ----------
  let titleSaved = null;
  titleInput.addEventListener('focus', () => { titleSaved = titleInput.value; });
  titleInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); titleInput.blur(); }
    if (e.key === 'Escape') { titleInput.value = titleSaved || ''; titleInput.blur(); }
  });
  titleInput.addEventListener('blur', async () => {
    const value = titleInput.value.replace(/\s+/g, ' ').trim();
    if (value === (titleSaved || '').replace(/\s+/g, ' ').trim()) return;
    try {
      await post('titre', { title: value });
      setFeedback('ok', value ? L('msg.titre', { t: esc(value) }) : L('msg.titre_retire'));
    } catch (err) {
      setFeedback('err', esc(err.message));
      titleInput.value = titleSaved || '';
    }
  });

  $('share').addEventListener('click', () => {
    const url = location.href.split('#')[0];
    const done = () => toast(null, [L('lien.copie')]);
    const fallback = () => {
      const t = document.createElement('input');
      t.value = url;
      document.body.appendChild(t);
      t.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
      t.remove();
      if (ok) done(); else toast(null, [L('lien.adresse', { url })]);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, fallback);
    else fallback();
  });

  // ---------- classement ----------
  // Critère du classement des joueurs (onglet Joueurs et PDF) : noms (par défaut), communes, habitants ou surface.
  // « Noms » = noms différents parmi ses communes présentes : 12 Sainte-Colombe comptent pour un.
  let rankBy = 'names';
  function playerStats(list, reg) {      // reg : code de région pour filtrer, '' = tout le pays
    const stats = new Map(list.map((p) => [p.id, { names: 0, n: 0, pop: 0, area: 0, keys: new Set() }]));
    for (const [code, e] of present) {
      const c = byCode.get(code);
      if (!c || (reg && c.reg !== reg)) continue;
      const s = stats.get(e.p);
      if (s) { s.n += 1; s.pop += c.pop; s.area += c.score; s.keys.add(c.key); }
    }
    for (const s of stats.values()) s.names = s.keys.size;
    return stats;
  }
  const RANK_ORDER = {
    names: ['names', 'n', 'pop', 'area'], n: ['n', 'names', 'pop', 'area'],
    pop: ['pop', 'names', 'n', 'area'], area: ['area', 'names', 'n', 'pop'],
  };
  function rankCompare(stats) {
    return (a, b) => {
      const sa = stats.get(a.id), sb = stats.get(b.id);
      for (const k of RANK_ORDER[rankBy]) if (sb[k] !== sa[k]) return sb[k] - sa[k];
      return a.n - b.n;
    };
  }
  const rankKey = (s) => RANK_ORDER[rankBy].map((k) => s[k]).join('|');
  for (const th of document.querySelectorAll('#ranking th[data-rank]')) {
    th.querySelector('button').addEventListener('click', () => { rankBy = th.dataset.rank; renderRanking(); });
  }
  // filtres par région du classement et de la liste (par ordre alphabétique, puis les régions hors surface :
  // l'outre-mer en France)
  function buildDepFilter() {
    const drom = (code) => Object.keys(deps).some((d) => deps[d][1] === code && HORS.has(d));
    const codes = Object.keys(regions).sort((a, b) => drom(a) - drom(b) || collator.compare(regions[a], regions[b]));
    for (const sel of [$('dep-filter'), $('list-reg')]) {
      for (const code of codes) {
        const o = document.createElement('option');
        o.value = code;
        o.textContent = regions[code];
        sel.appendChild(o);
      }
    }
    $('dep-filter').addEventListener('change', renderRanking);
    $('list-reg').addEventListener('change', (e) => {
      listReg = e.target.value;
      renderList();
      listScroll.scrollTop = 0;
    });
    $('list-player').addEventListener('change', (e) => {
      listPlayer = e.target.value === '' ? null : Number(e.target.value);
      renderList();
      listScroll.scrollTop = 0;
    });
  }
  let rankingPending = false;
  function scheduleRanking() {
    if (rankingPending) return;
    rankingPending = true;
    requestAnimationFrame(() => { rankingPending = false; renderRanking(); });
  }
  function renderRanking() {
    if ($('panel-players').hidden) return;     // recalculé à l'ouverture de l'onglet
    const reg = $('dep-filter').value;
    const shown = visiblePlayers();
    const stats = playerStats(shown, reg);
    const list = shown.sort(rankCompare(stats));
    for (const th of document.querySelectorAll('#ranking th[data-rank]')) {
      th.setAttribute('aria-sort', th.dataset.rank === rankBy ? 'descending' : 'none');
    }
    const tbody = $('ranking-body');
    tbody.textContent = '';
    let rank = 0, prev = null;
    list.forEach((p, i) => {
      const s = stats.get(p.id);
      if (!prev || rankKey(prev) !== rankKey(s)) rank = i + 1;
      prev = s;
      const tr = document.createElement('tr');
      tr.dataset.pid = String(p.id);
      if (p.id === me) tr.className = 'is-me';
      const td = document.createElement('td');
      // bouton : clic = carte filtrée sur ce joueur (le survol de la ligne fait de même, le temps du survol)
      const wrap = document.createElement('button'); wrap.type = 'button'; wrap.className = 'player player-btn';
      wrap.title = L('joueur.filtre');
      const r = document.createElement('span'); r.className = 'rank'; r.textContent = rank;
      const sw = document.createElement('span'); sw.className = 'swatch'; setColorClass(sw, p.color);
      const nm = document.createElement('span'); nm.className = 'pname'; nm.textContent = playerName(p);
      if (p.id === me) { const y = document.createElement('span'); y.className = 'you'; y.textContent = L('vous_paren'); nm.appendChild(y); }
      wrap.append(r, sw, nm);
      td.appendChild(wrap);
      const tk = document.createElement('td'); tk.className = 'num'; tk.textContent = fmt.format(s.names);
      const tn = document.createElement('td'); tn.className = 'num'; tn.textContent = fmt.format(s.n);
      const tp = document.createElement('td'); tp.className = 'num'; tp.textContent = pctFine(s.pop, reg ? REG_POP[reg] : TOTAL_POP);
      tp.title = L('habitants_n', { n: s.pop });
      const ta = document.createElement('td'); ta.className = 'num'; ta.textContent = pctFine(s.area, reg ? REG_AREA[reg] : TOTAL_AREA, AREA_EXTRA);
      ta.title = L('km2', { n: km2(s.area) });
      if (SANS) tr.append(td, tk, tn); else tr.append(td, tk, tn, tp, ta);
      tbody.appendChild(tr);
    });
    // colonne des rangs : juste la largeur des chiffres du dernier rang (1 chiffre jusqu'à 9 joueurs)
    $('ranking').style.setProperty('--rank-w', `${String(rank || 1).length}ch`);
    $('ranking').hidden = list.length === 0;
    $('players-empty').hidden = list.length > 0;
    updateMapFilter();
  }
  {
    const tbody = $('ranking-body');
    tbody.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-pid]');
      if (!tr) return;
      const pid = Number(tr.dataset.pid);
      if (mapPlayer === pid) {
        // désépinglé : la carte revient tout de suite à tous les joueurs, sans attendre que la souris parte
        hoverMuted = pid;
        mapPlayerHover = null;
        setMapPlayer(null, false);
      } else {
        setMapPlayer(pid, false);
      }
    });
    let hoverMuted = null;
    tbody.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse') return;
      const tr = e.target.closest('tr[data-pid]');
      let pid = tr ? Number(tr.dataset.pid) : null;
      if (pid === hoverMuted) pid = null; else hoverMuted = null;
      if (pid !== mapPlayerHover) setMapPlayer(pid, true);
    });
    tbody.addEventListener('pointerleave', () => { hoverMuted = null; if (mapPlayerHover !== null) setMapPlayer(null, true); });
    $('map-filter-clear').addEventListener('click', () => setMapPlayer(null, false));
  }


  // ---------- quêtes ----------
  // Quêtes collectives : toutes les communes trouvées comptent, quel que soit le joueur qui les a trouvées.
  // Population et territoire se comptent en communes ; les familles de noms en noms (un nom à homonymes compte pour un).
  // Quêtes et familles de noms du palmarès : propres au pays (assets/pays.js du jeu, window.TERRITOIRE_PAYS). Une quête :
  // { g: groupe, name, desc?, unit: 'c' (communes) ou 'n' (noms), test(c) } ; ou { g, name, desc?, share: 'pop' ou
  // 'area', goal } pour une part de la population ou de la surface (qui compte) du pays.
  const QUEST_GROUPS = PAYS.groupes, QUESTS = PAYS.quetes, FAMILIES = PAYS.familles;
  const shareOf = (q) => (q.share === 'area' ? totalArea / TOTAL_AREA : totalPop / TOTAL_POP);

  let questsReady = false;
  // pays.js { parDep: titre } : un groupe de plus, une quête par département (préfecture, région) dans l'ordre des
  // codes ; nom lu à l'affichage (préfectures masquées au Japon), carte cadrée sur le département à l'ouverture
  function ajouterQuetesDeps() {
    if (!PAYS.parDep) return;
    const g = QUEST_GROUPS.length;
    QUEST_GROUPS.push(PAYS.parDep);
    // replié tant que le joueur n'a rien choisi (101 quêtes en France)
    let choisi = false;
    try { choisi = localStorage.getItem(CLE_GROUPES) !== null; } catch (e) { /* stockage indisponible */ }
    if (!choisi) groupFerme.add(g);
    const cle = (d) => d.replace(/^2([AB])$/, '20$1');    // Corse entre 19 et 21
    for (const d of Object.keys(deps).sort((a, b) => cle(a).localeCompare(cle(b), 'fr', { numeric: true }))) {
      QUESTS.push({ g, get name() { return depLong(d); }, unit: 'c', cadre: true, voile: 'dep', test: (c) => c.dep === d });
    }
  }
  function initQuests() {
    ajouterQuetesDeps();
    const keys = QUESTS.map((q) => (q.unit === 'n' ? new Set() : null));
    const tests = QUESTS.map((q) => q.test || null), famTests = FAMILIES.map((f) => f[1]);
    for (const q of QUESTS) q.total = 0;
    for (const c of byCode.values()) {
      for (let i = 0; i < tests.length; i++) {
        if (!tests[i] || !tests[i](c)) continue;
        (c.qs || (c.qs = [])).push(i);
        if (keys[i]) keys[i].add(c.key); else QUESTS[i].total++;
      }
      let fam = 0;
      for (let i = 0; i < famTests.length; i++) if (famTests[i](c)) fam |= 1 << i;
      c.fam = fam;
    }
    QUESTS.forEach((q, i) => { if (keys[i]) q.total = keys[i].size; });
    questsReady = true;
  }

  function questProgress() {
    const counts = QUESTS.map(() => 0);
    const keys = QUESTS.map((q) => (q.unit === 'n' ? new Set() : null));
    for (const code of present.keys()) {
      const c = byCode.get(code);
      if (!c || !c.qs) continue;
      for (const i of c.qs) { if (keys[i]) keys[i].add(c.key); else counts[i]++; }
    }
    return QUESTS.map((q, i) => {
      if (q.share) { const v = shareOf(q) || 0; return { v, goal: q.goal, done: v >= q.goal }; }
      const v = keys[i] ? keys[i].size : counts[i];
      return { v, goal: q.total, done: q.total > 0 && v >= q.total };
    });
  }

  let questDone = null;            // quêtes accomplies au dernier calcul (null avant le premier)
  let questsPending = false;
  function scheduleQuests() {
    if (questsPending) return;
    questsPending = true;
    setTimeout(() => { questsPending = false; updateQuests(); }, questsReady ? 0 : 50);
  }
  function updateQuests() {
    if (!questsReady) initQuests();
    const prog = questProgress();
    const done = new Set();
    prog.forEach((p, i) => { if (p.done) done.add(i); });
    if (questDone) {
      for (const i of done) if (!questDone.has(i)) toast(null, LP('quete.accomplie', { q: QUESTS[i].name }));
    }
    questDone = done;
    $('tab-quests-n').textContent = `${done.size}/${QUESTS.length}`;
    if (!$('panel-quests').hidden) {
      if (questViewOf() === 'quests') renderQuests(prog); else scheduleAwards();
    }
  }
  let awardsTimer = 0, awardsAt = 0;
  function scheduleAwards() {
    if (awardsTimer) return;
    const wait = Math.max(0, awardsAt + 1000 - performance.now());
    awardsTimer = setTimeout(() => { awardsTimer = 0; if (!$('panel-quests').hidden && questViewOf() === 'awards') renderAwards(); }, wait);
  }

  // Le bouton coché fait foi : certains navigateurs (Firefox) restaurent l'état des boutons radio
  // au rechargement ou au retour arrière, une variable à part se désynchroniserait.
  const questViewOf = () => {
    const r = document.querySelector('input[name="quest-view"]:checked');
    return r ? r.value : 'quests';
  };
  for (const r of document.querySelectorAll('input[name="quest-view"]')) {
    r.addEventListener('change', renderQuestPanel);
  }
  function renderQuestPanel() {
    if (!questsReady) initQuests();
    const questView = questViewOf();
    $('quests').hidden = questView !== 'quests';
    $('awards').hidden = questView !== 'awards';
    $('zones').hidden = questView !== 'zones';
    $('zones-joueur').hidden = questView !== 'zones';
    if (questView === 'quests') renderQuests(questProgress());
    else if (questView === 'zones') { loadNeighbors(); renderZones(); }
    else { loadNeighbors(); renderAwards(); }
    markScene();                                       // surlignage des préfectures restantes
  }

  const node = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  // Quêtes dépliées (clic) : la liste des communes trouvées qui les valident s'affiche dessous.
  const questOpen = new Set();
  let depsRestants = null;                             // départements surlignés (quête « restants » ouverte)
  // groupes de quêtes repliés (mémorisés dans le navigateur, confort seulement)
  const CLE_GROUPES = `quetes-fermees:${location.pathname}`;
  const groupFerme = new Set((() => { try { return JSON.parse(localStorage.getItem(CLE_GROUPES)) || []; } catch (e) { return []; } })());
  // communes trouvées pour la quête i, rangées par nom ; une entrée par nom (unité « noms ») ou par commune
  function questFound(i) {
    const q = QUESTS[i];
    const byName = new Map();
    for (const code of present.keys()) {
      const c = byCode.get(code);
      if (!c || !c.qs || !c.qs.includes(i)) continue;
      const k = q.unit === 'n' ? c.key : c.code;
      if (!byName.has(k)) byName.set(k, []);
      byName.get(k).push(c);
    }
    const items = [...byName.values()].map((list) => {
      list.sort((a, b) => b.pop - a.pop);
      return { list, nom: q.unit === 'n' ? nomGroupe(list[0]) : nomLong(list[0]) };
    });
    // unité « communes » : homonymes départagés par le département
    const seen = new Map();
    for (const it of items) seen.set(it.nom, (seen.get(it.nom) || 0) + 1);
    for (const it of items) it.label = q.unit === 'c' && seen.get(it.nom) > 1 ? `${it.nom} (${depCourt(it.list[0].dep)})` : it.nom;
    return items.sort((a, b) => collator.compare(a.label, b.label));
  }
  function questFoundList(i) {
    const items = questFound(i);
    const box = node('div', 'q-found');
    box.id = `q-found-${i}`;
    // quête « restants » (pays.js) : liste des départements / préfectures où il reste à trouver
    if (QUESTS[i].restants) {
      // sans les nommer (le nom de la préfecture donnerait souvent la réponse) : surlignées sur la carte
      const q = QUESTS[i], faits = new Set(items.flatMap((it) => it.list.map((c) => c.dep))), reste = new Set();
      for (const c of byCode.values()) if (!faits.has(c.dep) && q.test(c)) reste.add(c.dep);
      depsRestants = reste;
      if (reste.size) box.appendChild(node('p', 'q-reste', L('quete.restent', { n: reste.size })));
    }
    if (!items.length) {
      box.appendChild(node('p', 'q-none', L('quete.aucune')));
      return box;
    }
    const ul = node('ul', 'q-items');
    for (const it of items) {
      const li = node('li');
      const b = node('button', 'q-item');
      b.type = 'button';
      b.dataset.codes = it.list.map((c) => c.code).join(',');
      const e = present.get(it.list[0].code);
      const sw = node('span', 'swatch');
      setColorClass(sw, colorOf(e && e.p));
      b.append(sw, document.createTextNode(it.label));
      if (it.list.length > 1) b.appendChild(node('span', 'q-mult', `×${it.list.length}`));
      b.title = it.list.length > 1 ? L('quete.homonymes', { n: it.list.length }) : depLong(it.list[0].dep);
      li.appendChild(b);
      ul.appendChild(li);
    }
    box.appendChild(ul);
    return box;
  }
  const questCount = (q, p) => {
    if (q.share) return `${(q.share === 'area' ? fmt2 : fmtPct).format(100 * p.v)}${PCT} / ${fmt.format(100 * q.goal)}${PCT}`;
    return `${fmt.format(p.v)} / ${fmt.format(p.goal)} ${L(q.unit === 'c' ? 'unite.communes' : 'unite.noms', { n: p.goal })}`;
  };
  function renderQuests(prog) {
    const avant = depsRestants;
    depsRestants = null;                               // recalculé par questFoundList si une quête « restants » est ouverte
    queueMicrotask(() => { if (avant !== depsRestants) markScene(); });
    const box = $('quests');
    const focused = document.activeElement && box.contains(document.activeElement) ? document.activeElement : null;
    const focusKey = focused ? (focused.dataset.q || (focused.dataset.codes && `c:${focused.dataset.codes}`)) : null;
    const frag = document.createDocumentFragment();
    QUEST_GROUPS.forEach((title, g) => {
      // titre de groupe repliable : un bouton, avec le nombre de quêtes finies du groupe
      const h = node('h3', 'q-group');
      const gb = node('button', 'q-group-btn');
      gb.type = 'button'; gb.dataset.g = String(g);
      const ferme = groupFerme.has(g);
      gb.setAttribute('aria-expanded', ferme ? 'false' : 'true');
      const idx = QUESTS.map((q, i) => (q.g === g ? i : -1)).filter((i) => i >= 0);
      const caretG = node('span', 'q-caret', '›'); caretG.setAttribute('aria-hidden', 'true');
      gb.append(node('span', '', title), caretG, node('span', 'q-group-n', `${idx.filter((i) => prog[i].done).length} / ${idx.length}`));
      h.appendChild(gb);
      if (!ferme) h.classList.add('is-open');
      frag.appendChild(h);
      if (ferme) return;
      const ol = node('ol', 'q-list');
      QUESTS.forEach((q, i) => {
        if (q.g !== g) return;
        const p = prog[i];
        const li = node('li', p.done ? 'quest is-done' : 'quest');
        // en-tête : un bouton qui déplie la liste (sauf quêtes en pourcentage, sans liste)
        const head = node(q.share ? 'div' : 'button', 'q-head');
        if (!q.share) {
          head.type = 'button';
          head.dataset.q = String(i);
          head.setAttribute('aria-expanded', questOpen.has(i) ? 'true' : 'false');
          head.setAttribute('aria-controls', `q-found-${i}`);
        }
        const line = node('span', 'q-line');
        const name = node('span', 'q-name');
        if (p.done) name.appendChild(node('span', 'q-check', '✓'));
        name.appendChild(document.createTextNode(q.name));
        const title = node('span', 'q-title');
        title.appendChild(name);
        if (!q.share) { const caret = node('span', 'q-caret', '›'); caret.setAttribute('aria-hidden', 'true'); title.appendChild(caret); }
        line.append(title, node('span', 'q-count', questCount(q, p)));
        head.appendChild(line);
        if (q.desc) head.appendChild(node('span', 'q-desc', q.desc));
        const bar = node('span', 'q-bar');
        const fill = node('i');
        fill.style.width = `${Math.min(100, (100 * p.v) / (p.goal || 1))}%`;
        bar.appendChild(fill);
        head.appendChild(bar);
        li.appendChild(head);
        if (!q.share && questOpen.has(i) && !SPECTATOR) { li.classList.add('is-open'); li.appendChild(questFoundList(i)); }
        ol.appendChild(li);
      });
      frag.appendChild(ol);
    });
    box.textContent = '';
    box.appendChild(frag);
    if (focusKey) {
      const el = [...box.querySelectorAll('[data-q], [data-codes]')]
        .find((n) => (n.dataset.q || `c:${n.dataset.codes}`) === focusKey);
      if (el) el.focus({ preventScroll: true });
    }
  }
  $('quests').addEventListener('click', (e) => {
    const item = e.target.closest('.q-item');
    if (item) {
      const list = item.dataset.codes.split(',').map((code) => byCode.get(code)).filter((c) => c && present.has(c.code));
      if (!list.length) return;
      centerOn(list);
      for (const c of list) pulse(c, colorOf(present.get(c.code).p), false);
      return;
    }
    const gb = e.target.closest('.q-group-btn');
    if (gb) {
      const g = Number(gb.dataset.g);
      if (groupFerme.has(g)) groupFerme.delete(g); else groupFerme.add(g);
      try { localStorage.setItem(CLE_GROUPES, JSON.stringify([...groupFerme])); } catch (err) { /* stockage indisponible */ }
      renderQuests(questProgress());
      return;
    }
    const head = e.target.closest('.q-head[data-q]');
    if (!head) return;
    const i = Number(head.dataset.q);
    markScene();                                       // voile de la quête ouverte
    if (questOpen.has(i)) questOpen.delete(i);
    else {
      questOpen.clear();                               // une seule quête dépliée à la fois
      questOpen.add(i);
      if (QUESTS[i].cadre) cadrer(QUESTS[i]);       // quête locale (côte, vin) : la carte cadre toutes ses communes
    }
    renderQuests(questProgress());
  });
  // survol d'une commune de la liste : contour sur la carte
  $('quests').addEventListener('pointerover', (e) => {
    const item = e.target.closest('.q-item');
    const codes = item ? item.dataset.codes.split(',') : [];
    if (codes.join() === highlight.join()) return;
    highlight = codes;
    schedule();
  });
  $('quests').addEventListener('pointerleave', () => { if (highlight.length) { highlight = []; schedule(); } });

  // ---------- palmarès ----------
  // Graphe de voisinage (data/voisins.json, voir outils/voisins.py), chargé à la première ouverture du palmarès.
  let nbr = null, nbrState = 'idle';      // idle | loading | ok | failed
  function loadNeighbors() {
    if (nbrState !== 'idle') return;
    nbrState = 'loading';
    fetch(`${BASE}/data/voisins.json?v=${VERSION}`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then((d) => {
        if (d.n !== byCode.size) throw new Error('voisins.json ne correspond pas à communes.json');
        const n = d.n, deg = new Int32Array(n), pairs = [];
        const parts = d.v.split(';');
        for (let i = 0; i < parts.length; i++) {
          if (!parts[i]) continue;
          for (const t of parts[i].split(',')) {
            const j = i + parseInt(t, 36);
            pairs.push(i, j); deg[i]++; deg[j]++;
          }
        }
        const off = new Int32Array(n + 1);
        for (let i = 0; i < n; i++) off[i + 1] = off[i] + deg[i];
        const adj = new Int32Array(off[n]), fill = off.slice(0, n);
        for (let k = 0; k < pairs.length; k += 2) {
          const i = pairs[k], j = pairs[k + 1];
          adj[fill[i]++] = j; adj[fill[j]++] = i;
        }
        nbr = { off, adj };
        nbrState = 'ok';
      })
      .catch((err) => { nbrState = 'failed'; console.warn('voisins', err); })
      .then(() => {
        if ($('panel-quests').hidden) return;
        if (questViewOf() === 'awards') renderAwards();
        if (questViewOf() === 'zones') renderZones();
      });
  }

  const RURAL_MIN = 20;           // noms minimum pour la population médiane (sinon un seul hameau suffit)
  const HOUR = 3600 * 1000;
  function duration(ms) {
    const s = Math.round(ms / 1000), m = Math.floor(s / 60);
    return m ? `${m} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
  }
  const plural = (n, k) => L(k, { n });

  // Chaque catégorie : [{ p, v, t, sub? }] ; on classe par valeur, puis par date (le premier arrivé passe devant).
  function computeAwards() {
    const active = activePlayers();
    const own = new Map();                       // joueur -> [[commune, t]]
    for (const [code, e] of present) {
      const c = byCode.get(code);
      if (!c) continue;
      if (!own.has(e.p)) own.set(e.p, []);
      own.get(e.p).push([c, e.t]);
    }
    // saisies, dans l'ordre : les ajouts d'un même nom partagent leur horodatage
    const entries = [];
    let last = null;
    for (const ev of journal) {
      if (ev.k !== 'a') continue;
      if (last && last.t === ev.t && last.p === ev.p) continue;
      last = { p: ev.p, t: ev.t };
      entries.push(last);
    }
    const ok = (p) => active.has(p) && players.has(p);
    const cats = [];
    const push = (id, title, desc, rows, asc, hidden) => cats.push({ id, title, desc, rows: rows.filter((r) => ok(r.p)), asc, hidden });

    // surface d'un seul tenant (surface qui compte : métropole et Corse en France)
    const blocks = [], blocksN = [];   // plus grande zone d'un seul tenant : en surface, en nombre de communes
    if (nbr) {
      const local = new Int32Array(byCode.size).fill(-1);    // commune -> rang dans la liste du joueur
      for (const [p, list] of own) {
        const items = [];
        for (const it of list) if (it[0].surf) { local[it[0].i] = items.length; items.push(it); }
        const parent = new Int32Array(items.length);
        for (let k = 0; k < parent.length; k++) parent[k] = k;
        const find = (k) => { while (parent[k] !== k) { parent[k] = parent[parent[k]]; k = parent[k]; } return k; };
        for (let k = 0; k < items.length; k++) {
          const ci = items[k][0].i;
          for (let a = nbr.off[ci], z = nbr.off[ci + 1]; a < z; a++) {
            const j = local[nbr.adj[a]];
            if (j >= 0) { const r1 = find(k), r2 = find(j); if (r1 !== r2) parent[r1] = r2; }
          }
        }
        const area = new Float64Array(items.length), cnt = new Int32Array(items.length), last = new Float64Array(items.length);
        let best = -1, bestN = -1;
        for (let k = 0; k < items.length; k++) {
          const [c, t] = items[k], r = find(k);
          area[r] += c.score; cnt[r]++; if (t > last[r]) last[r] = t;
          local[c.i] = -1;
        }
        for (let r = 0; r < items.length; r++) {
          if (!cnt[r]) continue;
          if (best < 0 || area[r] > area[best] || (area[r] === area[best] && last[r] < last[best])) best = r;
          if (bestN < 0 || cnt[r] > cnt[bestN] || (cnt[r] === cnt[bestN] && last[r] < last[bestN])) bestN = r;
        }
        if (bestN >= 0) blocksN.push({ p, v: cnt[bestN], t: last[bestN], text: plural(cnt[bestN], 'communes') });
        if (best >= 0 && area[best] > 0) {
          blocks.push(SANS ? { p, v: area[best], t: last[best], text: plural(cnt[best], 'communes') }
            : { p, v: area[best], t: last[best], text: `${km2(area[best])} km²`, sub: plural(cnt[best], 'communes') });
        }
      }
    }
    push('block', L(SANS ? 'palm.block_sans' : 'palm.block'), SANS ? L('palm.block.d_sans') : L('palm.block.d', { detail: T.surfaceDetail }), blocks, false,
      nbrState === 'failed');
    if (!nbr) cats[cats.length - 1].status = L(nbrState === 'failed' ? 'palm.indisponible' : 'palm.calcul');
    // en nombre de communes (sans chiffres : déjà le palmarès du dessus)
    push('block_n', L('palm.block_n'), L('palm.block_n.d'), blocksN, false, SANS || nbrState === 'failed');
    if (!nbr) cats[cats.length - 1].status = L(nbrState === 'failed' ? 'palm.indisponible' : 'palm.calcul');

    // série : noms d'affilée sans personne entre deux
    const streak = new Map();
    let run = 0, prevP = null;
    for (const e of entries) {
      run = e.p === prevP ? run + 1 : 1;
      prevP = e.p;
      const b = streak.get(e.p);
      if (!b || run > b.v) streak.set(e.p, { p: e.p, v: run, t: e.t });
    }
    push('streak', L('palm.streak'), L('palm.streak.d'),
      [...streak.values()].map((r) => ({ ...r, text: plural(r.v, 'noms') })), false);

    // assidu : heures pleines consécutives avec au moins un nom
    const hours = new Map();                  // joueur -> { last, run, best }
    const perHour = new Map();                // joueur * 1e7 + heure -> { p, n, first, full }
    const max = limit && limit.gain > 0 ? limit.gain : 0;
    for (const e of entries) {
      const h = Math.floor(e.t / HOUR);
      let a = hours.get(e.p);
      if (!a) { a = { last: null, run: 0, best: null }; hours.set(e.p, a); }
      if (a.last !== h) {
        a.run = a.last === h - 1 ? a.run + 1 : 1;
        a.last = h;
        if (!a.best || a.run > a.best.v) a.best = { p: e.p, v: a.run, t: e.t };
      }
      const k = e.p * 1e7 + h;
      let q = perHour.get(k);
      if (!q) { q = { p: e.p, n: 0, first: e.t, full: null }; perHour.set(k, q); }
      q.n++;
      if (max && q.n === max) q.full = e.t;
    }
    push('assidu', L('palm.assidu'), L('palm.assidu.d'),
      [...hours.values()].map((a) => ({ ...a.best, text: plural(a.best.v, 'heures') })), false);

    // plein tarif et rapide : heures où le joueur a atteint la limite
    const full = new Map(), fast = new Map();
    for (const q of perHour.values()) {
      if (!q.full) continue;
      const f = full.get(q.p) || { p: q.p, v: 0, t: 0 };
      f.v++; f.t = q.full;
      full.set(q.p, f);
      const d = q.full - q.first;
      const b = fast.get(q.p);
      if (!b || d < b.v) fast.set(q.p, { p: q.p, v: d, t: q.full });
    }
    push('full', L('palm.full'), L('palm.full.d', { n: max }),
      [...full.values()].map((r) => ({ ...r, text: plural(r.v, 'heures') })), false, !max);
    push('fast', L('palm.fast'), L('palm.fast.d', { n: max }),
      [...fast.values()].map((r) => ({ ...r, text: duration(r.v) })), true, !max);

    // ruraliste et petit poucet
    const rural = [], small = [];
    for (const [p, list] of own) {
      const names = new Set(), tiny = new Set();
      const pops = [];
      let t = 0, tt = 0;
      for (const [c, ct] of list) {
        names.add(c.key); pops.push(c.pop); t = Math.max(t, ct);
        if (c.pop <= 100) { tiny.add(c.key); tt = Math.max(tt, ct); }
      }
      if (names.size >= RURAL_MIN) {
        // médiane des populations de ses communes : quelques grandes villes ne la déplacent pas
        pops.sort((a, b) => a - b);
        const m = pops.length >> 1;
        const med = pops.length % 2 ? pops[m] : (pops[m - 1] + pops[m]) / 2;
        rural.push({ p, v: med, t, text: L('hab', { n: Math.round(med) }), sub: L('palm.mediane') });
      }
      if (tiny.size) small.push({ p, v: tiny.size, t: tt, text: plural(tiny.size, 'noms') });
    }
    if (!SANS) {
      push('rural', L('palm.rural'), L('palm.rural.d', { n: RURAL_MIN }), rural, true);
      push('small', L('palm.small'), L('palm.small.d'), small, false);
    }

    // collectionneurs
    const fams = FAMILIES.map(() => []);
    for (const [p, list] of own) {
      const sets = FAMILIES.map(() => new Set()), ts = FAMILIES.map(() => 0);
      for (const [c, ct] of list) {
        if (!c.fam) continue;
        for (let i = 0; i < FAMILIES.length; i++) {
          if (c.fam & (1 << i)) { sets[i].add(c.key); if (ct > ts[i]) ts[i] = ct; }
        }
      }
      sets.forEach((set, i) => { if (set.size) fams[i].push({ p, v: set.size, t: ts[i], text: plural(set.size, 'noms') }); });
    }
    FAMILIES.forEach(([title], i) => push(`fam${i}`, title, null, fams[i], false));
    cats.forEach((cat) => {
      cat.rows.sort((a, b) => (cat.asc ? a.v - b.v : b.v - a.v) || a.t - b.t);
      cat.rows = cat.rows.slice(0, 3);
    });
    return cats;
  }

  // ---------- Zones : composantes connexes des communes trouvées (voisins.json), de la plus grande à la plus petite ;
  // un clic cadre la carte sur la zone et met le reste sous le voile (drawVoile) ----------
  let zoneActive = null;          // { cle, codes, test, voile } de la zone cliquée
  const ZONES_MAX = 150;
  function calculerZones(joueur) {
    const items = [];
    const local = new Int32Array(byCode.size).fill(-1);
    for (const [code, f] of present) {
      if (joueur !== 'tous' && f.p !== joueur) continue;
      const c = byCode.get(code);
      if (!c || !c.surf) continue;              // outre-mer (hors_surface de jeu.php) : ignoré
      local[c.i] = items.length; items.push(c);
    }
    const parent = new Int32Array(items.length);
    for (let k = 0; k < parent.length; k++) parent[k] = k;
    const find = (k) => { while (parent[k] !== k) { parent[k] = parent[parent[k]]; k = parent[k]; } return k; };
    for (let k = 0; k < items.length; k++) {
      const ci = items[k].i;
      for (let a = nbr.off[ci], z = nbr.off[ci + 1]; a < z; a++) {
        const j = local[nbr.adj[a]];
        if (j >= 0) { const r1 = find(k), r2 = find(j); if (r1 !== r2) parent[r1] = r2; }
      }
    }
    const groupes = new Map();
    for (let k = 0; k < items.length; k++) {
      const r = find(k);
      if (!groupes.has(r)) groupes.set(r, []);
      groupes.get(r).push(items[k]);
    }
    const aire = (c) => (SANS ? 1 : c.area || 0);
    return [...groupes.values()].filter((l) => l.length > 1).map((l) => {   // une commune seule n'est pas une zone
      let a = 0, grande = l[0];
      for (const c of l) { a += aire(c); if ((c.pop || 0) > (grande.pop || 0)) grande = c; }
      return { l, a, grande };
    }).sort((x, y) => y.a - x.a || y.l.length - x.l.length);
  }
  function renderZones() {
    const box = $('zones'), sel = $('zones-joueur');
    // joueurs qui ont trouvé quelque chose ; par défaut soi-même
    const avec = new Set([...present.values()].map((f) => f.p));
    const choix = sel.value || (avec.has(me) ? me : 'tous');
    sel.textContent = '';
    const opt = (v, txt) => { const o = node('option', null, txt); o.value = String(v); sel.appendChild(o); };
    opt('tous', L('zones.tous'));
    for (const [id, p] of players) if (avec.has(id)) opt(id, playerName(p) + (id === me ? ` ${L('vous_paren')}` : ''));
    sel.value = [...sel.options].some((o) => o.value === String(choix)) ? String(choix) : 'tous';
    box.textContent = '';
    if (!nbr) { box.appendChild(node('p', 'a-none', L(nbrState === 'failed' ? 'palm.indisponible' : 'palm.calcul'))); return; }
    const joueur = sel.value === 'tous' ? 'tous' : [...players.keys()].find((id) => String(id) === sel.value);
    const zones = calculerZones(joueur);
    if (!zones.length) { box.appendChild(node('p', 'a-none', L('zones.aucune'))); return; }
    box.appendChild(node('p', 'zones-intro', L('zones.intro')));
    const ol = node('ol', 'zones-liste');
    zones.slice(0, ZONES_MAX).forEach((z, k) => {
      const cle = z.l.map((c) => c.code).sort().join(',');
      const li = node('li');
      const b = node('button', 'zone' + (zoneActive && zoneActive.cle === cle ? ' is-active' : ''));
      b.type = 'button';
      b.dataset.cle = cle;
      b.appendChild(node('span', 'rank', String(k + 1)));
      const t = node('span', 'zone-nom', z.l.length === 1 ? nomLong(z.grande) : L('zones.autour', { nom: nomLong(z.grande) }));
      t.appendChild(node('small', null, depLong(z.grande.dep)));   // homonymes : on voit où
      const v = node('span', 'zone-val', SANS ? plural(z.l.length, 'communes') : `${km2(z.a)} km²`);
      if (!SANS) v.appendChild(node('small', null, plural(z.l.length, 'communes')));
      b.append(t, v);
      li.appendChild(b);
      ol.appendChild(li);
    });
    box.appendChild(ol);
    if (zones.length > ZONES_MAX) box.appendChild(node('p', 'a-none', L('zones.autres', { n: fmt.format(zones.length - ZONES_MAX) })));
  }
  $('zones-joueur').addEventListener('change', () => { zoneActive = null; markScene(); renderZones(); });
  $('zones').addEventListener('click', (e) => {
    const b = e.target.closest('.zone');
    if (!b) return;
    if (zoneActive && zoneActive.cle === b.dataset.cle) { zoneActive = null; }
    else {
      const codes = new Set(b.dataset.cle.split(','));
      zoneActive = { cle: b.dataset.cle, unit: 'c', voile: true, test: (c) => codes.has(c.code) };
      cadrer(zoneActive);
    }
    for (const x of $('zones').querySelectorAll('.zone')) x.classList.toggle('is-active', !!zoneActive && x.dataset.cle === zoneActive.cle);
    markScene();
  });

  function renderAwards() {
    awardsAt = performance.now();
    const box = $('awards');
    const cats = computeAwards();
    const frag = document.createDocumentFragment();
    let familiesTitle = false;
    frag.appendChild(node('h3', 'q-group', L('palm.records')));
    for (const cat of cats) {
      if (cat.hidden) continue;
      if (cat.id.startsWith('fam') && !familiesTitle) {
        familiesTitle = true;
        frag.appendChild(node('h3', 'q-group', L('palm.collection')));
      }
      const sec = node('section', 'award');
      const head = node('div', 'a-head');
      head.appendChild(node('h4', 'a-title', cat.title));
      if (cat.desc) head.appendChild(node('p', 'a-desc', cat.desc));
      sec.appendChild(head);
      if (cat.status) sec.appendChild(node('p', 'a-none', cat.status));
      else if (!cat.rows.length) sec.appendChild(node('p', 'a-none', L('palm.personne')));
      else {
        const ol = node('ol', 'a-top');
        cat.rows.forEach((r, k) => {
          const p = players.get(r.p);
          const li = node('li', r.p === me ? 'is-me' : '');
          li.appendChild(node('span', 'rank', String(k + 1)));
          const sw = node('span', 'swatch'); setColorClass(sw, p ? p.color : null);
          const nm = node('span', 'pname', playerName(p));
          if (r.p === me) nm.appendChild(node('span', 'you', L('vous_paren')));
          const val = node('span', 'a-val', r.text);
          if (r.sub) val.appendChild(node('small', null, r.sub));
          li.append(sw, nm, val);
          ol.appendChild(li);
        });
        sec.appendChild(ol);
      }
      frag.appendChild(sec);
    }
    box.textContent = '';
    box.appendChild(frag);
  }

  // ---------- onglets ----------
  const tabs = [['tab-communes', 'panel-communes'], ['tab-players', 'panel-players'], ['tab-quests', 'panel-quests']];
  for (const [tabId] of tabs) {
    $(tabId).addEventListener('click', () => {
      for (const [t, p] of tabs) {
        const on = t === tabId;
        $(t).setAttribute('aria-selected', String(on));
        $(p).hidden = !on;
      }
      if (tabId === 'tab-players') renderRanking();
      if (tabId === 'tab-quests') renderQuestPanel();
    });
  }

  // ---------- carte en plein écran ----------
  // Masque le reste de la page (CSS) et demande le plein écran du navigateur quand il existe
  // (pas sur iPhone : la carte occupe alors toute la fenêtre).
  const fsBtn = $('fullscreen');
  function setMapFull(on) {
    document.body.classList.toggle('map-full', on);
    fsBtn.setAttribute('aria-pressed', String(on));
    fsBtn.setAttribute('aria-label', L(on ? 'plein_ecran.quitter' : 'plein_ecran'));
    const el = document.documentElement;
    try {
      if (on && !document.fullscreenElement && el.requestFullscreen) el.requestFullscreen().catch(() => {});
      if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    } catch (_) { /* plein écran refusé : la carte occupe quand même la fenêtre */ }
    hideTip();
  }
  fsBtn.addEventListener('click', () => setMapFull(!document.body.classList.contains('map-full')));
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && document.body.classList.contains('map-full')) setMapFull(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('map-full')) setMapFull(false);
  });

  // ---------- rejeu ----------
  let replaying = false, replayTimer = null;
  const replayState = new Map();   // code -> { p, t } pendant le rejeu
  function replaySteps() {
    // une étape = une saisie (les homonymes d'un même nom partagent joueur et horodatage) ou un retrait
    const steps = [];
    for (const ev of journal) {
      const last = steps[steps.length - 1];
      if (last && ev.k === 'a' && last.k === 'a' && last.p === ev.p && last.t === ev.t) last.events.push(ev);
      else steps.push({ k: ev.k, p: ev.p, t: ev.t, events: [ev] });
    }
    return steps;
  }
  function startReplay() {
    if (replaying) { stopReplay(); return; }
    const steps = replaySteps();
    if (!steps.length) { toast(null, [L('rejeu.rien')]); return; }
    replaying = true;
    canvas.parentElement.classList.add('replaying');
    replayState.clear();
    shownClear(replayShown);
    markScene();
    $('replay-bar').hidden = false;
    $('replay-track').hidden = false;
    $('replay-progress').style.width = '0';
    $('replay').classList.add('en-cours');
    $('replay').setAttribute('aria-label', L('rejeu.arreter'));
    let i = 0;
    const adds = steps.filter((s) => s.k === 'a').length;
    let addsDone = 0;
    const tick = () => {
      if (i >= steps.length) {
        clearInterval(replayTimer);
        replayTimer = setTimeout(stopReplay, 1500);
        return;
      }
      const step = steps[i++];
      for (const ev of step.events) {
        const c = byCode.get(ev.c);
        if (!c) continue;
        if (ev.k === 'a') {
          const old = replayState.get(ev.c);
          if (old) shownRemove(replayShown, ev.c, old.p);
          replayState.set(ev.c, { p: ev.p, t: ev.t });
          shownAdd(replayShown, ev.c, ev.p);
          if (step.events.length < 4) pulse(c, colorOf(ev.p), false);
        } else {
          const old = replayState.get(ev.c);
          if (old) shownRemove(replayShown, ev.c, old.p);
          replayState.delete(ev.c);
        }
        markScene();
      }
      if (step.k === 'a') addsDone++;
      const d = new Date(step.t);
      $('replay-date').textContent = `${fmtDay.format(d)} · ${fmtTime.format(d)}`;
      const count = $('replay-count');
      count.textContent = `${fmt.format(addsDone)} / ${fmt.format(adds)}`;
      const unit = document.createElement('span');
      unit.className = 'unit';
      unit.textContent = ` ${L('unite.noms', { n: adds })}`;
      count.appendChild(unit);
      $('replay-progress').style.width = `${(100 * i) / steps.length}%`;
    };
    tick();
    replayTimer = setInterval(tick, REPLAY_STEP_MS);
  }
  function stopReplay() {
    clearInterval(replayTimer);
    clearTimeout(replayTimer);
    replaying = false;
    canvas.parentElement.classList.remove('replaying');
    replayState.clear();
    shownClear(replayShown);
    fx.length = 0;
    markScene();
    $('replay-bar').hidden = true;
    $('replay-track').hidden = true;
    $('replay').classList.remove('en-cours');
    $('replay').setAttribute('aria-label', L('rejeu'));
  }
  $('replay').addEventListener('click', startReplay);

  // ---------- notifications ----------
  function toast(color, parts) {
    const box = $('toasts');
    const t = document.createElement('div');
    t.className = 'toast';
    if (color !== null && color !== undefined) {
      const sw = document.createElement('span');
      sw.className = `swatch pc-${color}`;
      t.appendChild(sw);
    }
    const text = document.createElement('span');
    for (const part of parts) {
      if (typeof part === 'string') text.appendChild(document.createTextNode(part));
      else { const b = document.createElement('b'); b.textContent = part.b; text.appendChild(b); }
    }
    t.appendChild(text);
    box.prepend(t);
    while (box.children.length > 4) box.lastElementChild.remove();
    setTimeout(() => {
      if (reduceMotion) { t.remove(); return; }
      t.classList.add('leave');
      t.addEventListener('animationend', () => t.remove(), { once: true });
    }, 4500);
  }

  // ---------- divers ----------
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  function setFeedback(kind, html) {
    feedback.className = `feedback ${kind}`;
    feedback.innerHTML = html;
  }
  function shake() {
    if (reduceMotion) return;
    sign.classList.remove('shake');
    void sign.offsetWidth;
    sign.classList.add('shake');
  }

  // noms ou préfectures changés : lignes, liste, quêtes et carte réécrites
  function rafraichirNoms() {
    for (const [code, li] of rows) fillRow(li, code);
    if (booted) renderList();
    if (!$('panel-quests').hidden) renderQuestPanel();
    markScene();
  }
  // une commune ajoutée ou retirée peut démasquer ou masquer une préfecture (après le démarrage seulement)
  function verifMasques() { if (booted && !SPECTATOR && depsHomonymes.size && majMasques()) rafraichirNoms(); }

  // ---------- écriture des noms (pays qui en propose plusieurs : kanji ou rōmaji au Japon) ----------
  const modeBtn = $('noms-mode');
  function updateModeBtn() {
    const i = AFF.modes.findIndex((x) => x.id === modeNoms);
    const next = AFF.modes[(i + 1) % AFF.modes.length];
    modeBtn.setAttribute('aria-label', AFF.modes[i].libelle);   // icône (noyau.php, icone('ecriture')), libellé au survol
    modeBtn.title = L('mode', { a: AFF.modes[i].libelle, b: next.libelle });
  }
  if (AFF && modeBtn && !SPECTATOR) {
    modeBtn.hidden = false;
    updateModeBtn();
    modeBtn.addEventListener('click', () => {
      const i = AFF.modes.findIndex((x) => x.id === modeNoms);
      modeNoms = AFF.modes[(i + 1) % AFF.modes.length].id;
      try { localStorage.setItem(CLE_MODE, modeNoms); } catch (_) { /* gardé pour cette page seulement */ }
      updateModeBtn();
      rafraichirNoms();
    });
  }

  // ---------- événements ----------
  // bouton de langue (jeux traduits) : cookie commun à tout le site, puis rechargement
  for (const b of document.querySelectorAll('.langue[data-langue]')) {
    b.addEventListener('click', () => {
      document.cookie = `cartes_lang=${b.dataset.langue}; path=/; max-age=31536000; SameSite=Lax`;
      location.reload();
    });
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); if (!input.disabled) submitName(input.value); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') input.value = ''; });

  // « Sources des données » : sources et licences dans un petit panneau, fermé au clic ailleurs ou avec Échap
  const sourcesBtn = $('sources-btn'), sourcesPanel = $('sources-panel');
  function toggleSources(on) {
    sourcesPanel.hidden = !on;
    sourcesBtn.setAttribute('aria-expanded', String(on));
  }
  sourcesBtn.addEventListener('click', () => toggleSources(sourcesPanel.hidden));
  document.addEventListener('pointerdown', (e) => {
    if (!sourcesPanel.hidden && !e.target.closest('.sources')) toggleSources(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !sourcesPanel.hidden) { toggleSources(false); sourcesBtn.focus(); }
  });

  // Frappe au clavier hors de tout champ (après un clic sur la carte, un onglet…) : elle va dans le
  // champ de la commune. Les autres champs (pseudo, titre, code…) et les listes gardent leurs touches,
  // les raccourcis (Ctrl, Alt, Cmd) aussi ; Espace et Entrée restent aux boutons qui ont le focus.
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || input.disabled) return;
    const el = document.activeElement;
    if (el && el !== document.body && (el.isContentEditable || el.closest('input, textarea, select, [contenteditable]'))) return;
    const onButton = el && el !== document.body && el.closest('button, a, [role="tab"], label');
    let next;
    if (e.key === 'Backspace') {
      if (!input.value) return;
      next = input.value.slice(0, -1);
    } else if (e.key.length === 1) {
      if (e.key === ' ' && (onButton || !input.value)) return;   // Espace : bouton, ou défilement de la page
      next = input.value + e.key;
    } else {
      return;
    }
    e.preventDefault();
    input.value = next;
    input.focus();   // ne fait défiler la page que si le champ est hors de vue
    input.setSelectionRange(next.length, next.length);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

  $('sort').addEventListener('change', (e) => {
    const wasArea = byArea();
    sortMode = e.target.value;
    if (byArea() !== wasArea) for (const [code, li] of rows) fillRow(li, code);   // habitants <-> surface
    renderList();
    listScroll.scrollTop = 0;
  });

  listEl.addEventListener('click', async (e) => {
    const head = e.target.closest('.group-head');
    if (head) {                                   // déplier / replier un bloc d'homonymes
      const g = head.parentElement, key = g.dataset.key;
      const open = !openGroups.has(key);
      if (open) openGroups.add(key); else openGroups.delete(key);
      head.setAttribute('aria-expanded', String(open));
      g.children[1].hidden = !open;
      if (open) {
        for (const code of shownCodes(key)) {
          const c = byCode.get(code), en = present.get(code);
          if (c && en) pulse(c, colorOf(en.p), false);
        }
      }
      return;
    }
    const li = e.target.closest('.row');
    if (!li) return;
    const code = li.dataset.code;
    const c = byCode.get(code);
    if (e.target.closest('.del')) {
      const btn = e.target.closest('.del');
      btn.disabled = true;
      pendingRemovals.add(code);
      try {
        await post('retirer', { code });
        setFeedback('', L('msg.retiree', { nom: esc(nomLong(c)), dep: esc(depCourt(c.dep)) }));
      } catch (err) {
        pendingRemovals.delete(code);
        btn.disabled = false;
        setFeedback('err', esc(err.message));
      }
      return;
    }
    const entry = present.get(code);
    if (c && entry) {
      centerOn(c);
      pulse(c, colorOf(entry.p), false);
    }
  });
  // survol d'une ligne : contour de la commune sur la carte ; survol d'un bloc : toutes ses communes
  let hlEl = null;
  listEl.addEventListener('pointerover', (e) => {
    const el = e.target.closest('.row, .group-head');
    if (!el || el === hlEl) return;
    hlEl = el;
    highlight = el.classList.contains('group-head')
      ? shownCodes(el.parentElement.dataset.key)
      : [el.dataset.code];
    schedule();
  });
  listEl.addEventListener('pointerout', (e) => {
    const el = e.target.closest('.row, .group-head');
    if (!el || el.contains(e.relatedTarget)) return;
    hlEl = null;
    highlight = [];
    schedule();
  });
})();
