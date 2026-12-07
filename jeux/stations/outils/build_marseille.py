"""Construit les données de la version marseillaise (réseau « marseille »).

Usage : python3 outils/build_marseille.py <dossier des sources> <dossier du site>

Sources attendues dans <dossier des sources> :
  gtfs/                GTFS « Référentiel complet » de la Métropole Aix-Marseille-Provence (transport.data.gouv.fr),
                       décompressé : routes, trips, stop_times, stops, shapes
  gares-sncf.csv       SNCF, « Gares de voyageurs » (data.sncf.com, export CSV)
  osm.geojson          export OpenStreetMap (overpass-turbo) : étang de Berre, arrêts de tram (dont ceux du Val'Tram)
  dep-13.json          contours des communes des Bouches-du-Rhône (site des communes)
Fichiers tenus à la main : manuel/marseille/lignes.json, futur.json, noms.json (facultatif), ids.json.

Écrit : data/gares-marseille.json, data/carte-marseille.json, sql/noms-marseille.sql, manuel/marseille/ids.json
(complété), manuel/marseille/rapport.md.

Identifiants des noms : à partir de 20001, pour ne jamais rencontrer ceux de la version francilienne (même table noms).
"""
import collections
import csv
import json
import math
import os
import re
import sys

import numpy as np

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
import build as B  # noqa: E402  (fonctions de dessin ; centre et loupe remplacés ci-dessous)
from commun import distance_m, formes_acceptees, lambert93, normaliser  # noqa: E402
from faisceaux import faisceaux  # noqa: E402
from loupe import Loupe  # noqa: E402
from topo import charger as charger_topo  # noqa: E402

# Centre : Vieux-Port. La gare la plus lointaine (Sénas) est à 55 km : r_max = 60 km.
B.CENTRE = lambert93(5.3740, 43.2950)
B.LOUPE = Loupe(a=0.45, r1=3.5, r_max=60.0)
ID_DEBUT = 20001
ORDRE_MODES = ['metro', 'tram', 'train']
MARSEILLE = '13055'
# Communes des Bouches-du-Rhône hors Métropole (ACCM, Terre de Provence, Vallée des Baux-Alpilles) : déduites des
# arrêts des réseaux de la Métropole (voir communes_metropole), vérifiées à la main pour les gares.
RESEAUX_METROPOLE_EXCLUS = ('TER', 'LER', 'ENV')  # Envia : réseau d'Arles, hors Métropole
# Transformation des contours de dep-13.json (unités du site des communes) vers Lambert-93, ajustée sur les 44 gares
# SNCF du département : chacune tombe dans sa commune (ajustement : moindres carrés sur les centres des communes, puis
# Nelder-Mead). La transformation de outils/build.py, ajustée sur l'Île-de-France, est fausse de plusieurs km ici.
AFF13 = np.array([[1432.5394921867364, -2.158731659834409],
                  [-27.87884401686903, -1336.1225372565902],
                  [-155525.199355835, 7095070.802766738]])
CORRECTIONS_COMMUNE = {'La Barasse': '13211'}  # fichier SNCF : 13011 (erreur), la gare est dans le 11e arrondissement


def lire_csv(chemin, delimiter=','):
    return csv.DictReader(open(chemin, encoding='utf-8-sig'), delimiter=delimiter)


def code_commune(code):
    return MARSEILLE if code.startswith('132') else code


# --------------------------------------------------------------------------- GTFS

def lire_gtfs(dossier, routes_voulues):
    """Courses des routes voulues : variantes (suite d'arrêts, forme, nombre de courses), arrêts et formes utiles."""
    R = {r['route_id']: r for r in lire_csv(os.path.join(dossier, 'routes.txt'))}
    trips = {}
    for t in lire_csv(os.path.join(dossier, 'trips.txt')):
        if t['route_id'] in routes_voulues:
            trips[t['trip_id']] = (t['route_id'], t['shape_id'])
    seq = collections.defaultdict(list)
    for row in lire_csv(os.path.join(dossier, 'stop_times.txt')):
        if row['trip_id'] in trips:
            seq[row['trip_id']].append((int(row['stop_sequence']), row['stop_id']))
    variantes = collections.defaultdict(collections.Counter)
    for tid, l in seq.items():
        rid, shp = trips[tid]
        variantes[rid][(tuple(s for _, s in sorted(l)), shp)] += 1
    arrets = {s['stop_id']: s for s in lire_csv(os.path.join(dossier, 'stops.txt'))}
    formes_voulues = {shp for c in variantes.values() for (_, shp) in c}
    formes = collections.defaultdict(list)
    for row in lire_csv(os.path.join(dossier, 'shapes.txt')):
        if row['shape_id'] in formes_voulues:
            formes[row['shape_id']].append((int(row['shape_pt_sequence']), float(row['shape_pt_lon']),
                                            float(row['shape_pt_lat'])))
    formes = {k: [(lo, la) for _, lo, la in sorted(v)] for k, v in formes.items()}
    return R, variantes, arrets, formes


def arrets_metropole(dossier, communes):
    """Communes où les réseaux de la Métropole ont des arrêts (pour griser le reste du département)."""
    agences = set()
    for r in lire_csv(os.path.join(dossier, 'routes.txt')):
        if r['agency_id'] not in RESEAUX_METROPOLE_EXCLUS:
            agences.add(r['agency_id'])
    vus = set()
    for s in lire_csv(os.path.join(dossier, 'stops.txt')):
        if s['location_type'] != '0':
            continue
        ag = s['stop_id'].split('-')[0]
        if ag in RESEAUX_METROPOLE_EXCLUS or ag == 'AST':
            continue
        c = communes.commune(float(s['stop_lon']), float(s['stop_lat']))
        if c:
            vus.add(c)
    return vus


# --------------------------------------------------------------------------- communes (dep-13.json)

class Communes:
    def __init__(self, chemin):
        com, dep = charger_topo(chemin)
        self.anneaux = {}
        for code, rings in com.items():
            self.anneaux[code] = [np.hstack([np.array(r), np.ones((len(r), 1))]) @ AFF13 for r in rings]
        self.dep = {code: [np.hstack([np.array(r), np.ones((len(r), 1))]) @ AFF13 for r in rings]
                    for code, rings in dep.items()}

    @staticmethod
    def dedans(p, ring):
        x, y = p
        xs, ys = ring[:, 0], ring[:, 1]
        xs2, ys2 = np.roll(xs, -1), np.roll(ys, -1)
        with np.errstate(divide='ignore', invalid='ignore'):
            c = ((ys > y) != (ys2 > y)) & (x < (xs2 - xs) * (y - ys) / (ys2 - ys) + xs)
        return int(c.sum()) % 2 == 1

    def commune(self, lon, lat):
        p = lambert93(lon, lat)
        for code, rings in self.anneaux.items():
            if any(self.dedans(p, r) for r in rings):
                return code
        return None


# --------------------------------------------------------------------------- tracés

def portion(forme, a, b):
    """Morceau de la forme entre les points les plus proches de a et de b (lon, lat), dans le sens a → b."""
    F = np.array(forme)
    ia = int(np.argmin([distance_m(tuple(p), a) for p in F]))
    ib = int(np.argmin([distance_m(tuple(p), b) for p in F]))
    da = distance_m(tuple(F[ia]), a)
    db = distance_m(tuple(F[ib]), b)
    if ia <= ib:
        m = F[ia:ib + 1]
    else:
        m = F[ib:ia + 1][::-1]
    return [tuple(p) for p in m], max(da, db)


def main(src, site):
    man = os.path.join(site, 'manuel', 'marseille')
    L = json.load(open(os.path.join(man, 'lignes.json')))
    fut = json.load(open(os.path.join(man, 'futur.json')))
    noms_man = json.load(open(os.path.join(man, 'noms.json'))) if os.path.exists(os.path.join(man, 'noms.json')) else {}
    gtfs = os.path.join(src, 'gtfs')
    communes = Communes(os.path.join(src, 'dep-13.json'))
    notes = []

    # ---- OSM : arrêts de tram (positions des trams d'Aubagne), étang de Berre
    osm = json.load(open(os.path.join(src, 'osm.geojson')))['features']
    pts_osm = collections.defaultdict(list)
    lacs_geo = []
    for f in osm:
        p, g = f['properties'], f['geometry']
        if g['type'] == 'Point' and p.get('railway') == 'tram_stop' and p.get('name'):
            pts_osm[p['name']].append(g['coordinates'])
        if g['type'] in ('Polygon', 'MultiPolygon') and p.get('natural') == 'water':
            polys = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
            for poly in polys:
                lacs_geo.append((p.get('name', ''), poly[0]))
    pos_osm = {k: (sum(c[0] for c in v) / len(v), sum(c[1] for c in v) / len(v)) for k, v in pts_osm.items()}

    # ---- SNCF
    sncf = {}
    for g in lire_csv(os.path.join(src, 'gares-sncf.csv'), ';'):
        la, lo = map(float, g['Position géographique'].split(','))
        code = CORRECTIONS_COMMUNE.get(g['Nom_Gare'], g['Code commune'])
        sncf[g['Nom_Gare']] = {'lon': lo, 'lat': la, 'insee': code}

    # ---- GTFS
    routes_urbaines = {x['route']: x for x in L['gtfs']}
    R = {r['route_id']: r for r in lire_csv(os.path.join(gtfs, 'routes.txt'))}
    routes_ter = {k for k, r in R.items() if r['agency_id'] == 'TER' and r['route_type'] == '2'}
    _, variantes, arrets_gtfs, formes = lire_gtfs(gtfs, set(routes_urbaines) | routes_ter)

    lignes = {}       # id -> {id, n, nl, mode, couleur, futur, prolongements?, ouverture?}
    arrets = []       # {nom, ligne, lon, lat, insee, futur, acceptes: [], source}
    traces = collections.defaultdict(list)  # ligne -> [[(lon, lat), …], …]

    # lignes RTM
    for x in L['gtfs']:
        r = R[x['route']]
        lignes[x['id']] = {'id': x['id'], 'n': x['n'], 'nl': x.get('nl'), 'mode': x['mode'],
                           'couleur': '#' + r['route_color'].lower(), 'futur': False}
        var = variantes[x['route']]
        # ordre : la variante la plus longue ; arrêts : toutes les variantes
        paquets = collections.defaultdict(list)
        for (seq, _), n in var.items():
            for s in seq:
                st = arrets_gtfs[s]
                pos = (float(st['stop_lon']), float(st['stop_lat']))
                groupes = paquets[st['stop_name']]
                for gp in groupes:
                    if distance_m(gp['pos'][0], pos) < 600:
                        if s not in gp['ids']:
                            gp['ids'].append(s)
                            gp['pos'].append(pos)
                        break
                else:
                    groupes.append({'ids': [s], 'pos': [pos]})
        for nom, groupes in paquets.items():
            for gp in groupes:
                lon = sum(p[0] for p in gp['pos']) / len(gp['pos'])
                lat = sum(p[1] for p in gp['pos']) / len(gp['pos'])
                arrets.append({'nom': nom, 'ligne': x['id'], 'lon': lon, 'lat': lat, 'insee': MARSEILLE,
                               'futur': False, 'acceptes': [], 'source': 'RTM (GTFS)'})
        # tracé : la forme des deux variantes principales (une par sens suffit ; on garde la plus longue)
        (seq, shp), _ = max(var.items(), key=lambda kv: (len(kv[0][0]), kv[1]))
        traces[x['id']].append(formes[shp])

    # lignes tenues à la main (tram d'Aubagne)
    for x in L['manuelles']:
        lignes[x['id']] = {'id': x['id'], 'n': x['n'], 'nl': x.get('nl'), 'mode': x['mode'],
                           'couleur': x['couleur'], 'futur': False}
        chemin = []
        for g in x['gares']:
            cle_osm = g.get('osm', g['nom'])
            if cle_osm not in pos_osm:
                raise SystemExit(f"lignes.json : arrêt « {cle_osm} » absent de osm.geojson")
            lon, lat = pos_osm[cle_osm]
            arrets.append({'nom': g['nom'], 'ligne': x['id'], 'lon': lon, 'lat': lat,
                           'insee': communes.commune(lon, lat) or '', 'futur': False,
                           'acceptes': list(g.get('autres', [])), 'source': x.get('source', '')})
            chemin.append((lon, lat))
        traces[x['id']].append(('courbe', chemin))

    # axes TER : gares SNCF ; tracé = morceaux de formes GTFS entre gares consécutives
    gtfs_vers_sncf = {}
    for s in {s for rid in routes_ter for (seq, _) in variantes.get(rid, {}) for s in seq}:
        st = arrets_gtfs[s]
        p = (float(st['stop_lon']), float(st['stop_lat']))
        best = min(sncf, key=lambda n: distance_m((sncf[n]['lon'], sncf[n]['lat']), p))
        if distance_m((sncf[best]['lon'], sncf[best]['lat']), p) < 400:
            gtfs_vers_sncf[s] = best
    paires = collections.defaultdict(collections.Counter)  # (a, b) -> forme -> nombre de courses
    for rid in routes_ter:
        for (seq, shp), n in variantes.get(rid, {}).items():
            gs = [gtfs_vers_sncf.get(s) for s in seq]
            for a, b in zip(gs, gs[1:]):
                if a and b and a != b:
                    paires[(a, b)][shp] += n
                    paires[(b, a)][shp] += n
    for x in L['ter']:
        lignes[x['id']] = {'id': x['id'], 'n': x['n'], 'nl': x['nl'], 'mode': 'train', 'couleur': x['couleur'],
                           'futur': False}
        for nom in x['gares']:
            if nom not in sncf:
                raise SystemExit(f'lignes.json : gare « {nom} » absente du fichier SNCF')
            g = sncf[nom]
            arrets.append({'nom': nom, 'ligne': x['id'], 'lon': g['lon'], 'lat': g['lat'],
                           'insee': code_commune(g['insee']), 'futur': False, 'acceptes': [],
                           'source': 'SNCF (Gares de voyageurs)'})
        chemin = []
        for a, b in zip(x['gares'], x['gares'][1:]):
            pa, pb = (sncf[a]['lon'], sncf[a]['lat']), (sncf[b]['lon'], sncf[b]['lat'])
            if not paires[(a, b)]:
                notes.append(f'{x["id"]} : pas de course directe {a} → {b} dans le GTFS, segment droit')
                morceau = [pa, pb]
            else:
                shp = paires[(a, b)].most_common(1)[0][0]
                morceau, ecart = portion(formes[shp], pa, pb)
                if ecart > 500:
                    notes.append(f'{x["id"]} : forme {shp} à {ecart:.0f} m de {a} ou {b}')
            chemin = chemin + morceau[1:] if chemin else list(morceau)
        traces[x['id']].append(chemin)

    # ---- gares à venir (prolongements)
    for lid, info in fut.get('prolongements', {}).items():
        lignes[lid]['prolongements'] = info['troncons']
        lignes[lid]['ouverture'] = info['ouverture']
        vus = {a['nom'] for a in arrets if a['ligne'] == lid}
        for tron in info['troncons']:
            for nom in tron:
                if nom in vus:
                    continue
                vus.add(nom)
                if nom not in pos_osm:
                    raise SystemExit(f'futur.json : arrêt « {nom} » absent de osm.geojson')
                lon, lat = pos_osm[nom]
                arrets.append({'nom': nom, 'ligne': lid, 'lon': lon, 'lat': lat,
                               'insee': communes.commune(lon, lat) or '', 'futur': True, 'acceptes': [],
                               'source': 'OpenStreetMap (nom provisoire)'})
                notes.append(f'{nom} ({lid}, à venir) : nom provisoire d’OpenStreetMap, à confirmer')

    # ---- noms : regroupement par nom (comme la version francilienne), puis autres noms officiels
    for a in arrets:
        ren = noms_man.get('renommer', {}).get(a['nom'])
        if ren:
            a['acceptes'].append(a['nom'])
            a['nom'] = ren
    parent = {}

    def f(x):
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for a in arrets:
        ks = sorted(formes_acceptees(a['nom']))
        for k in ks[1:]:
            parent[f(k)] = f(ks[0])
    groupes = collections.defaultdict(list)
    for a in arrets:
        a['groupe'] = f(normaliser(a['nom'].replace('(', ' ').replace(')', ' ')))
        groupes[a['groupe']].append(a)
    noms = []
    for racine, ars in groupes.items():
        c = collections.Counter(a['nom'] for a in ars if not a['futur']) or collections.Counter(a['nom'] for a in ars)
        aff = re.sub(r'\s*\([^)]*\)', '', c.most_common(1)[0][0]).strip()
        cles = sorted(set().union(*(formes_acceptees(a['nom']) for a in ars)))
        noms.append({'nom': aff, 'cles': cles, 'futur': all(a['futur'] for a in ars), 'arrets': ars})
    proprietaire = {k: n['nom'] for n in noms for k in n['cles']}
    for n in noms:
        for a in n['arrets']:
            for autre in a['acceptes']:
                ks = formes_acceptees(autre)
                deja = {proprietaire[k] for k in ks if proprietaire.get(k, n['nom']) != n['nom']}
                if deja:
                    notes.append(f'{autre} : écarté, déjà le nom de {", ".join(sorted(deja))}')
                    continue
                for k in ks:
                    proprietaire[k] = n['nom']
                    if k not in n['cles']:
                        n['cles'].append(k)
        n['cles'].sort()
    noms.sort(key=lambda n: normaliser(n['nom']))

    # ---- identifiants stables (à partir de ID_DEBUT)
    chemin_ids = os.path.join(man, 'ids.json')
    ids = json.load(open(chemin_ids)) if os.path.exists(chemin_ids) else {}
    suivant = max(ids.values(), default=ID_DEBUT - 1) + 1
    for n in noms:
        k = normaliser(n['nom'])
        if k not in ids:
            ids[k] = suivant
            suivant += 1
        n['id'] = ids[k]
    json.dump(dict(sorted(ids.items(), key=lambda kv: kv[1])), open(chemin_ids, 'w'), ensure_ascii=False, indent=0)
    if len({n['id'] for n in noms}) != len(noms):
        raise SystemExit('Identifiants en double (manuel/marseille/ids.json à corriger)')

    # ---- sortie : lignes et noms (même format que data/gares.json)
    ordre = sorted(lignes.values(), key=lambda l: (ORDRE_MODES.index(l['mode']), 0 if l['id'] in ('M1', 'M2', 'T1', 'T2', 'T3', 'TA') else 1,
                                                   [x['id'] for x in L['gtfs'] + L['manuelles'] + L['ter']].index(l['id'])))
    index_ligne = {l['id']: i for i, l in enumerate(ordre)}
    membres = collections.defaultdict(set)
    sortie_noms = []
    for n in noms:
        lieux = []
        for a in n['arrets']:
            for li in lieux:
                if distance_m((li['lon'], li['lat']), (a['lon'], a['lat'])) < 400:
                    li['l'].add(a['ligne'])
                    li['futur'] = li['futur'] and a['futur']
                    break
            else:
                lieux.append({'lon': a['lon'], 'lat': a['lat'], 'l': {a['ligne']}, 'futur': a['futur']})
            membres[a['ligne']].add(n['id'])
        e = {'i': n['id'], 'n': n['nom'], 'k': n['cles'], 'l': sorted({index_ligne[a['ligne']] for a in n['arrets']}),
             'p': [B.entier(B.plan(li['lon'], li['lat'])) + [len(li['l'])] + ([1] if li['futur'] else []) for li in lieux],
             'd': round(min(math.hypot(*B.km(a['lon'], a['lat'])) for a in n['arrets']), 1)}
        if len(lieux) > 1:
            e['pl'] = [sorted(index_ligne[x] for x in li['l']) for li in lieux]
        if n['futur']:
            e['f'] = 1
        if all(a['insee'] and a['insee'] != MARSEILLE for a in n['arrets']):
            e['h'] = 1  # hors de la commune de Marseille
        sortie_noms.append(e)
    sortie_lignes = []
    for l in ordre:
        e = {'id': l['id'], 'n': l['n'], 'm': l['mode'], 'c': l['couleur'], 'g': sorted(membres[l['id']])}
        if l.get('nl'):
            e['nl'] = l['nl']
        if l.get('ouverture'):
            e['o'] = l['ouverture']
        sortie_lignes.append(e)
    os.makedirs(os.path.join(site, 'data'), exist_ok=True)
    json.dump({'lignes': sortie_lignes, 'noms': sortie_noms},
              open(os.path.join(site, 'data', 'gares-marseille.json'), 'w'), ensure_ascii=False, separators=(',', ':'))

    # ---- tracés, côte à côte quand des lignes partagent les voies
    traces_km = {}
    for lid, morceaux in traces.items():
        km = []
        for m in morceaux:
            if isinstance(m, tuple) and m[0] == 'courbe':
                pts = [B.km(lo, la) for lo, la in m[1]]
                km.append(B.catmull(pts, n=10))
            else:
                km.append([B.km(lo, la) for lo, la in m])
        traces_km[lid] = km

    def projeter(K):
        return np.array([B.plan_km(x, y) for x, y in K]) * B.ECHELLE

    largeur = {lid: B.LARGEUR[lignes[lid]['mode']] for lid in traces_km}
    dessin = {lid: (B.ORDRE_DESSIN[lignes[lid]['mode']], index_ligne[lid]) for lid in traces_km}
    bouts, partages = faisceaux(traces_km, index_ligne, largeur, dessin, projeter, B.RAMPE)
    traits = {}
    for lid in sorted(bouts, key=lambda x: index_ligne[x]):
        traits[lid] = [[m for m in (B.morceau_trace(P, q, w, W, 16) for P, q, w, W in bouts[lid]) if m],
                       [m for m in (B.morceau_trace(P, q, w, W, 3.5) for P, q, w, W in bouts[lid]) if m]]

    # tronçons à venir : courbe passant par les gares, depuis la dernière gare en service
    id_par_cle = {k: n for n in noms for k in n['cles']}
    futurs = collections.defaultdict(list)
    for lid, l in lignes.items():
        for tron in l.get('prolongements', []):
            pos = []
            for s in tron:
                n = id_par_cle[normaliser(s)]
                a = next((a for a in n['arrets'] if a['ligne'] == lid), n['arrets'][0])
                pos.append(B.plan(a['lon'], a['lat']))
            futurs[lid].append([B.entier(p) for p in B.catmull(pos, n=12)])

    # ---- fond de carte : communes des Bouches-du-Rhône (celles de la Métropole en clair), étang de Berre
    metropole = arrets_metropole(gtfs, communes)
    deps = []
    for code, rings in communes.anneaux.items():
        for r in rings:
            pts = [B.plan_km((x - B.CENTRE[0]) / 1000, (y - B.CENTRE[1]) / 1000) for x, y in r]
            pts = B.simplifier(pts, 0.0010)
            if len(pts) >= 4:
                deps.append({'d': code, 'idf': 1 if code in metropole else 0, 'p': [B.entier(p) for p in pts]})
    lacs = []
    for nom, ring in lacs_geo:
        pts = B.simplifier([B.plan(lo, la) for lo, la in ring], 0.0006)
        if len(pts) >= 4:
            lacs.append([B.entier(p) for p in pts])
    xs = [p[0] for n in sortie_noms for p in n['p']]
    ys = [p[1] for n in sortie_noms for p in n['p']]
    carte = {'echelle': B.ECHELLE, 'cadre': [min(xs), min(ys), max(xs), max(ys)], 'departements': deps,
             'fleuves': [], 'lacs': lacs, 'traits': traits, 'futurs': dict(futurs)}
    json.dump(carte, open(os.path.join(site, 'data', 'carte-marseille.json'), 'w'), ensure_ascii=False,
              separators=(',', ':'))

    # ---- référentiel SQL (même table noms que la version francilienne, identifiants à partir de 20001)
    with open(os.path.join(site, 'sql', 'noms-marseille.sql'), 'w') as fsql:
        fsql.write('-- Noms de la version marseillaise, générés par outils/build_marseille.py. Ne pas modifier à la main.\n')
        fsql.write('-- Identifiants à partir de 20001. Réimporter met à jour les noms existants ; rien n\'est supprimé.\n')
        vals = []
        for n in sorted(noms, key=lambda n: n['id']):
            nom = n['nom'].replace('\\', '\\\\').replace("'", "''")
            vals.append(f"({n['id']}, '{nom}')")
        for i in range(0, len(vals), 200):
            fsql.write('INSERT INTO noms (id, nom) VALUES\n  ' + ',\n  '.join(vals[i:i + 200])
                       + '\nON DUPLICATE KEY UPDATE nom = VALUES(nom);\n')

    ecrire_rapport(os.path.join(man, 'rapport.md'), ordre, noms, arrets, notes, metropole, partages)
    taille = {k: os.path.getsize(os.path.join(site, 'data', k)) for k in ('gares-marseille.json', 'carte-marseille.json')}
    print(f'{len(noms)} noms ({sum(1 for n in noms if n["futur"])} à venir), {len(arrets)} couples (ligne, gare), '
          f'{len(lignes)} lignes ; {len(metropole)} communes de la Métropole dans le département ; tailles : {taille}')


def ecrire_rapport(chemin, ordre, noms, arrets, notes, metropole, partages):
    L = []
    w = L.append
    w('# Version marseillaise : rapport de construction\n')
    w(f'- Noms à trouver : **{len(noms)}**, dont {sum(1 for n in noms if n["futur"])} seulement à des gares pas encore '
      f'ouvertes.')
    w(f'- Couples (ligne, gare) : {len(arrets)}. Lignes : {len(ordre)}.\n')
    w('| Ligne | Nom | Gares |')
    w('|---|---|---|')
    for l in ordre:
        ars = [a for a in arrets if a['ligne'] == l['id']]
        w(f'| {l["n"]} | {l.get("nl") or ""} | {len(ars)} ({sum(a["futur"] for a in ars)} à venir) |')
    w('\n# Noms à plusieurs lignes\n')
    for n in noms:
        ls = sorted({a['ligne'] for a in n['arrets']})
        if len(ls) > 1:
            w(f'- {n["nom"]} : {", ".join(ls)}')
    w('\n# Autres noms acceptés\n')
    for n in noms:
        aff = normaliser(n['nom'])
        autres = [k for k in n['cles'] if k != aff]
        if autres:
            w(f'- {n["nom"]} : {" ; ".join(autres)}')
    w('\n# Sources des noms\n')
    for src, c in collections.Counter(a['source'] for a in arrets).most_common():
        w(f'- {src} : {c} couples (ligne, gare)')
    w(f'\n# Fond de carte\n\n{len(metropole)} communes des Bouches-du-Rhône ont des arrêts des réseaux de la Métropole '
      '(en clair sur la carte).')
    w('\n# Voies partagées (km)\n')
    w(', '.join(f"{'+'.join(k)} {v:.1f}" for k, v in sorted(partages.items(), key=lambda kv: -kv[1]) if v >= 0.3))
    w('\n# Notes\n')
    for x in dict.fromkeys(notes):
        w(f'- {x}')
    open(chemin, 'w').write('\n'.join(L) + '\n')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
