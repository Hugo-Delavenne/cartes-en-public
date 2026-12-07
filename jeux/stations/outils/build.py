"""Construit les données du site à partir des jeux IDFM, des exports OpenStreetMap et des fichiers tenus à la main.

Usage : python3 outils/build.py <dossier des sources> <dossier du site>

Sources attendues dans <dossier des sources> (voir README) :
  arrets-lignes.csv, emplacement-des-gares-idf.geojson, traces-du-reseau-ferre-idf.geojson (IDFM),
  export-1.geojson (chantiers, OSM), export-2.geojson (Seine, Marne, Oise, OSM),
  dep-XX.json (contours des départements, repris du site des communes).
Fichiers tenus à la main : manuel/futur.json (gares pas encore ouvertes), manuel/ids.json (identifiants stables).

Écrit : data/gares.json, data/carte.json, sql/noms.sql, manuel/ids.json (complété), manuel/rapport.md.
"""
import collections
import glob
import json
import math
import os
import re
import sys

import numpy as np

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
from build_gares import construire, cle_principale, ecrire_rapport  # noqa: E402
from commun import distance_m, lambert93, normaliser  # noqa: E402
from faisceaux import faisceaux  # noqa: E402
from loupe import Loupe  # noqa: E402
from topo import charger as charger_topo  # noqa: E402

# Centre de la loupe : centre de Paris. Réglage de la loupe : voir outils/loupe.py.
CENTRE = lambert93(2.3470, 48.8566)
LOUPE = Loupe(a=0.42, r1=4.0)
ECHELLE = 10000  # coordonnées entières : 1 = gare la plus lointaine (100 km)
IDF = ('75', '77', '78', '91', '92', '93', '94', '95')
ORDRE_MODES = ['metro', 'rer', 'train', 'tram', 'val', 'funiculaire', 'cable']
# Mêmes valeurs que LARGEUR et ORDRE dans assets/carte.js (largeur des traits en pixels, ordre de dessin).
LARGEUR = {'metro': 1.6, 'rer': 2.5, 'train': 1.9, 'tram': 1.25, 'val': 1.15, 'funiculaire': 1.15, 'cable': 1.15}
ORDRE_DESSIN = {'tram': 1, 'val': 1, 'funiculaire': 1, 'cable': 1, 'train': 2, 'metro': 3, 'rer': 4}
RAMPE = 40  # unités de carte : longueur des transitions quand une ligne entre dans un couloir partagé ou en sort
# Transformation des contours du site des communes (unités de sa carte) vers Lambert-93, ajustée sur les
# communes contenant des gares (voir le README) : x93 = a*x + b*y + c, y93 = d*x + e*y + f.
AFF = np.array([[1.35900078e+03, -2.78260010e-01],
                [1.69393693e+00, -1.35583038e+03],
                [-1.20503223e+05, 7.10907285e+06]])


def km(lon, lat):
    X, Y = lambert93(lon, lat)
    return (X - CENTRE[0]) / 1000, (Y - CENTRE[1]) / 1000


def plan_km(dx, dy):
    r = math.hypot(dx, dy)
    if r < 1e-9:
        return 0.0, 0.0
    k = LOUPE(r) / r
    return dx * k, -dy * k  # y vers le bas, comme le canvas


def plan(lon, lat):
    return plan_km(*km(lon, lat))


def entier(p):
    return [int(round(p[0] * ECHELLE)), int(round(p[1] * ECHELLE))]


def simplifier(pts, tol):
    """Douglas-Peucker (itératif)."""
    if len(pts) < 3:
        return list(pts)
    P = np.asarray(pts, dtype=float)
    garde = np.zeros(len(P), dtype=bool)
    garde[0] = garde[-1] = True
    pile = [(0, len(P) - 1)]
    while pile:
        i, j = pile.pop()
        if j <= i + 1:
            continue
        a, b = P[i], P[j]
        ab = b - a
        n = math.hypot(*ab)
        Q = P[i + 1:j]
        d = np.hypot(*(Q - a).T) if n == 0 else np.abs(ab[0] * (Q[:, 1] - a[1]) - ab[1] * (Q[:, 0] - a[0])) / n
        k = int(np.argmax(d))
        if d[k] > tol:
            garde[i + 1 + k] = True
            pile += [(i, i + 1 + k), (i + 1 + k, j)]
    return [tuple(p) for p in P[garde]]


def chaikin(pts, n=2):
    for _ in range(n):
        if len(pts) < 3:
            return pts
        q = [pts[0]]
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            q += [(0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1), (0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1)]
        q.append(pts[-1])
        pts = q
    return pts


def catmull(pts, n=12):
    if len(pts) < 3:
        return list(pts)
    P = [pts[0]] + list(pts) + [pts[-1]]
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = map(np.array, P[i - 1:i + 3])
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(tuple(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                                    + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3)))
    out.append(tuple(pts[-1]))
    return out


def trait(pts, tol):
    """Polyligne lissée, en entiers, avec les doublons consécutifs retirés."""
    out = []
    for p in chaikin(simplifier(pts, tol)):
        q = entier(p)
        if not out or q != out[-1]:
            out.append(q)
    return out


def simplifier_nd(P, tol):
    """Douglas-Peucker en dimension quelconque (x, y, décalage mis à l'échelle)."""
    P = np.asarray(P, dtype=float)
    if len(P) < 3:
        return P
    garde = np.zeros(len(P), dtype=bool)
    garde[0] = garde[-1] = True
    pile = [(0, len(P) - 1)]
    while pile:
        i, j = pile.pop()
        if j <= i + 1:
            continue
        a, b = P[i], P[j]
        ab = b - a
        n2 = float(ab @ ab)
        Q = P[i + 1:j] - a
        if n2 == 0:
            d = np.linalg.norm(Q, axis=1)
        else:
            t = np.clip(Q @ ab / n2, 0, 1)
            d = np.linalg.norm(Q - t[:, None] * ab, axis=1)
        k = int(np.argmax(d))
        if d[k] > tol:
            garde[i + 1 + k] = True
            pile += [(i, i + 1 + k), (i + 1 + k, j)]
    return P[garde]


def chaikin_nd(P, n=2):
    for _ in range(n):
        if len(P) < 3:
            return P
        a, b = P[:-1], P[1:]
        mil = np.empty((2 * len(a), P.shape[1]))
        mil[0::2] = 0.75 * a + 0.25 * b
        mil[1::2] = 0.25 * a + 0.75 * b
        P = np.vstack([P[:1], mil, P[-1:]])
    return P


def morceau_trace(P, q, w, W, tol):
    """Morceau de tracé pour data/carte.json : [[x, y], …] si rien de particulier, sinon
    {"p": [[x, y, q×100], …], "w": largeur, "W": largeur du couloir} (voir outils/faisceaux.py)."""
    X = np.column_stack([P, np.asarray(q) * 100.0])  # 1 largeur de trait = 100 unités pour la simplification
    X = chaikin_nd(simplifier_nd(X, tol))
    pts = []
    for x, y, qq in X:
        p = [int(round(x)), int(round(y)), int(round(qq))]
        if not pts or p[:2] != pts[-1][:2]:
            pts.append(p)
    if len(pts) < 2:
        return None
    if w is None and all(p[2] == 0 for p in pts):
        return [p[:2] for p in pts]
    e = {'p': pts}
    if w is not None:
        e['w'] = round(w, 3)
    if W is not None:
        e['W'] = round(W, 3)
    return e


def res_vers_ligne(rc):
    m = {'CDGVAL': 'CDG VAL', 'ORLYVAL': 'ORLYVAL', 'FUNICULAIRE MONTMART': 'FUN', 'CABLE 1': 'C1',
         'METRO 3bis': '3B', 'METRO 7bis': '7B'}
    if rc in m:
        return m[rc]
    for p, q in (('METRO ', ''), ('RER ', ''), ('TRAIN ', ''), ('TRAM ', 'T')):
        if rc.startswith(p):
            return q + rc[len(p):]
    return None


def tri_ligne(l):
    return (ORDRE_MODES.index(l['mode']), l['futur'],
            [int(x) if x.isdigit() else x for x in re.split(r'(\d+)', l['id'])])


def ids_stables(noms, chemin):
    ids = json.load(open(chemin)) if os.path.exists(chemin) else {}
    suivant = max(ids.values(), default=0) + 1
    for n in noms:
        k = cle_principale(n['nom'])
        if k not in ids:
            ids[k] = suivant
            suivant += 1
        n['id'] = ids[k]
    json.dump(dict(sorted(ids.items(), key=lambda kv: kv[1])), open(chemin, 'w'), ensure_ascii=False, indent=0)
    vus = collections.Counter(n['id'] for n in noms)
    doublons = [i for i, c in vus.items() if c > 1]
    if doublons:
        raise SystemExit(f'Identifiants en double (ids.json à corriger) : {doublons}')


def main(src, site):
    futur = os.path.join(site, 'manuel', 'futur.json')
    lignes, noms, arrets, notes = construire(src, futur)
    ids_stables(noms, os.path.join(site, 'manuel', 'ids.json'))
    ecrire_rapport(os.path.join(site, 'manuel', 'rapport.md'), lignes, noms, arrets, notes)

    ordre = sorted(lignes.values(), key=tri_ligne)
    index_ligne = {l['id']: i for i, l in enumerate(ordre)}
    id_par_nom = {n['nom']: n['id'] for n in noms}  # nom affiché (sans sous-titre) -> id
    groupe_vers_id = {}
    for n in noms:
        for k in n['cles']:
            groupe_vers_id[k] = n['id']

    def id_de(nom_brut):
        return groupe_vers_id[normaliser(nom_brut)]

    # ---- noms
    sortie_noms = []
    membres = collections.defaultdict(set)  # ligne -> ids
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
        lignes_nom = sorted({index_ligne[a['ligne']] for a in n['arrets']})
        hors = any(a['insee'] and a['insee'][:2] not in IDF for a in n['arrets'])
        dist = min(math.hypot(*km(a['lon'], a['lat'])) for a in n['arrets'])
        e = {'i': n['id'], 'n': n['nom'], 'k': n['cles'], 'l': lignes_nom,
             'p': [entier(plan(li['lon'], li['lat'])) + [len(li['l'])] + ([1] if li['futur'] else [])
                   for li in lieux],
             'd': round(dist, 1)}
        if len(lieux) > 1:
            # lignes de chaque endroit (même ordre que 'p') : une quête de ligne ne garde que les endroits de sa ligne
            e['pl'] = [sorted(index_ligne[x] for x in li['l']) for li in lieux]
        if n['futur']:
            e['f'] = 1
        if hors:
            e['h'] = 1
        sortie_noms.append(e)

    # ---- tracés en service ; les lignes qui partagent des voies sont mises côte à côte (outils/faisceaux.py)
    traces = json.load(open(os.path.join(src, 'traces-du-reseau-ferre-idf.geojson')))['features']
    traces_km = collections.defaultdict(list)
    for t in traces:
        lid = res_vers_ligne(t['properties']['res_com'])
        if lid not in lignes:
            continue
        traces_km[lid].append([km(lo, la) for lo, la in t['geometry']['coordinates']])

    def projeter(K):
        return np.array([plan_km(x, y) for x, y in K]) * ECHELLE

    largeur = {lid: LARGEUR[lignes[lid]['mode']] for lid in traces_km}
    dessin = {lid: (ORDRE_DESSIN[lignes[lid]['mode']], index_ligne[lid]) for lid in traces_km}
    bouts, partages = faisceaux(traces_km, index_ligne, largeur, dessin, projeter, RAMPE)
    traits = {}
    for lid in sorted(bouts, key=lambda x: index_ligne[x]):
        traits[lid] = [[m for m in (morceau_trace(P, q, w, W, 16) for P, q, w, W in bouts[lid]) if m],
                       [m for m in (morceau_trace(P, q, w, W, 3.5) for P, q, w, W in bouts[lid]) if m]]

    # ---- tronçons pas encore ouverts : courbes passant par les gares
    futurs = collections.defaultdict(list)
    for lid, l in lignes.items():
        troncons = l.get('troncons', []) if l['futur'] else l.get('prolongements', [])
        for tron in troncons:
            ids = [id_de(s) for s in tron]
            pos, fut = [], []
            for s, i in zip(tron, ids):
                n = next(nn for nn in noms if nn['id'] == i)
                a = next((a for a in n['arrets'] if a['ligne'] == lid), n['arrets'][0])
                pos.append(plan(a['lon'], a['lat']))
                fut.append(a['futur'])
            courbe = catmull(pos, n=12)
            # on ne garde que les intervalles qui touchent une gare pas encore ouverte (le reste est tracé par IDFM)
            cour = []
            for k in range(len(pos) - 1):
                morceau = courbe[k * 12:(k + 1) * 12 + 1]
                if fut[k] or fut[k + 1]:
                    cour = cour[:-1] + morceau if cour else list(morceau)
                elif cour:
                    futurs[lid].append([entier(p) for p in cour])
                    cour = []
            if cour:
                futurs[lid].append([entier(p) for p in cour])

    sortie_lignes = []
    for l in ordre:
        e = {'id': l['id'], 'n': l['nom'], 'm': l['mode'], 'c': l['couleur'], 'g': sorted(membres[l['id']])}
        if l['futur']:
            e['f'] = 1
        if l.get('ouverture'):
            e['o'] = l['ouverture']
        sortie_lignes.append(e)

    gares = {'lignes': sortie_lignes, 'noms': sortie_noms}
    os.makedirs(os.path.join(site, 'data'), exist_ok=True)
    json.dump(gares, open(os.path.join(site, 'data', 'gares.json'), 'w'), ensure_ascii=False, separators=(',', ':'))

    # ---- fond de carte
    deps = []
    for fch in sorted(glob.glob(os.path.join(src, 'dep-*.json'))):
        _, d = charger_topo(fch)
        for code, rings in d.items():
            for r in rings:
                R = np.hstack([np.array(r), np.ones((len(r), 1))]) @ AFF
                pts = [plan_km((x - CENTRE[0]) / 1000, (y - CENTRE[1]) / 1000) for x, y in R]
                pts = simplifier(pts, 0.0012)
                if len(pts) >= 4:
                    deps.append({'d': code, 'idf': 1 if code in IDF else 0, 'p': [entier(p) for p in pts]})
    fleuves = []
    for f in json.load(open(os.path.join(src, 'export-2.geojson')))['features']:
        if f['geometry']['type'] != 'MultiLineString':
            continue
        for part in f['geometry']['coordinates']:
            pts = [plan(lo, la) for lo, la in part]
            # on ne garde que ce qui tombe près de la carte
            cour = []
            for p in pts:
                if abs(p[0]) < 1.5 and abs(p[1]) < 1.5:
                    cour.append(p)
                elif len(cour) > 1:
                    fleuves.append(trait(cour, 0.0008))
                    cour = []
                else:
                    cour = []
            if len(cour) > 1:
                fleuves.append(trait(cour, 0.0008))
    xs = [p[0] for n in sortie_noms for p in n['p']]
    ys = [p[1] for n in sortie_noms for p in n['p']]
    carte = {'echelle': ECHELLE, 'cadre': [min(xs), min(ys), max(xs), max(ys)],
             'departements': deps, 'fleuves': fleuves,
             'traits': traits, 'futurs': dict(futurs)}
    json.dump(carte, open(os.path.join(site, 'data', 'carte.json'), 'w'), ensure_ascii=False, separators=(',', ':'))

    # ---- référentiel SQL
    os.makedirs(os.path.join(site, 'sql'), exist_ok=True)
    with open(os.path.join(site, 'sql', 'noms.sql'), 'w') as f:
        f.write('-- Référentiel des noms de gares, généré par outils/build.py. Ne pas modifier à la main.\n')
        f.write('-- Réimporter met à jour les noms existants et ajoute les nouveaux ; rien n\'est supprimé.\n')
        lignes_sql = []
        for n in sorted(noms, key=lambda n: n['id']):
            nom = n['nom'].replace('\\', '\\\\').replace("'", "''")
            lignes_sql.append(f"({n['id']}, '{nom}')")
        for i in range(0, len(lignes_sql), 200):
            f.write('INSERT INTO noms (id, nom) VALUES\n  ' + ',\n  '.join(lignes_sql[i:i + 200])
                    + '\nON DUPLICATE KEY UPDATE nom = VALUES(nom);\n')

    taille = {k: os.path.getsize(os.path.join(site, 'data', k)) for k in ('gares.json', 'carte.json')}
    print(f'{len(noms)} noms, {len(arrets)} couples (ligne, gare), {len(lignes)} lignes ; tailles : {taille}')
    print('Voies partagées (km) : ' + ', '.join(f"{'+'.join(k)} {v:.1f}" for k, v in
                                                 sorted(partages.items(), key=lambda kv: -kv[1]) if v >= 0.5))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
