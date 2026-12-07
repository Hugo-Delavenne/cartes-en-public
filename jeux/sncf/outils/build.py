#!/usr/bin/env python3
"""
SNCF en commun : construction des données du jeu.

    python3 outils/build.py <dossier des sources> <racine du site>

Sources attendues dans le dossier (voir le README pour leur origine) :
  gares-de-voyageurs.csv          SNCF, « Gares de voyageurs » (data.sncf.com), export CSV
  liste-des-gares.csv             SNCF Réseau, « Liste des gares » (data.sncf.com), export CSV
  formes-des-lignes-du-rfn.csv    SNCF Réseau, « Fichier de formes des lignes du RFN » (data.sncf.com), export CSV
  gtfs/                           SNCF Voyageurs, « Horaires SNCF » (data.gouv.fr), GTFS décompressé
  formes/                         contours du site des communes : communes.json et dep-XX.json
  lignes.csv (facultatif)         noms des lignes du RFN : une colonne CODE_LIGNE et une colonne de libellés
                                  (« Ligne de … à … »), par exemple l'export de « Lignes par type » (data.sncf.com)

Écrit : data/gares.json, data/carte.json, sql/noms.sql, manuel/ids.json (complété),
manuel/rapport.md. Tenus à la main : manuel/noms.json, manuel/perimetre.json, manuel/familles.json,
manuel/corrections.json.

Python 3, numpy et scipy.
"""
import collections
import csv
import json
import math
import os
import re
import shutil
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import distance_m, formes_acceptees, lambert93, normaliser  # noqa: E402
from topo import anneau, arcs as topo_arcs  # noqa: E402

csv.field_size_limit(sys.maxsize)

# Coordonnées du jeu : unités de la carte du site des communes (≈ 1,365 km), multipliées par ECHELLE et arrondies
# (≈ 13,6 m). Les fichiers dep-XX.json des communes sont dans ces mêmes unités (divisées par leur q).
ECHELLE = 100

# Calage : Lambert-93 (EPSG:2154, outils/commun.py) puis transformation affine vers les unités de la carte des
# communes, ajustée sur les 2 766 gares de « Gares de voyageurs » dont la commune existe dans les contours :
# moindres carrés sur les centres des communes, puis Nelder-Mead sur la distance de chaque gare au contour de sa
# commune. Résultat : 95,3 % des gares dans leur commune (le reste est sur une limite ou porte le nom d'une commune
# voisine). X, Y en mètres Lambert-93 ; u = a·x + b·y + c, v = d·x + e·y + f avec x = (X − MX)/1000, y = (Y − MY)/1000.
MX, MY = 688335.4065990557, 6682209.307871067
AFF = (0.731116229516694, -4.505585903665856e-05, 594.7674967487789,
       -1.4056291273326502e-05, -0.7334584809463215, 314.0392242269903)
KM_PAR_UNITE = 1 / AFF[0]  # échelle horizontale (barre d'échelle de la carte)

MIN_GARES_LIGNE = 5        # une ligne du RFN devient une quête si au moins ce nombre de noms du jeu y sont
RAYON_MEME_GARE = 300      # m : un arrêt GTFS sans gare SNCF à moins de cette distance est une gare à part
TOL_FOND = 0.05            # unités : simplification des contours des départements
TOL_TRAITS = (0.25, 0.03)  # unités : simplification des voies, vue d'ensemble et zoom
BUS = {'Car TER', 'Car à réservation'}

IDF = {'75', '77', '78', '91', '92', '93', '94', '95'}

# Régions et départements de France métropolitaine (Code officiel géographique de l'INSEE, 2025).
REGIONS = [
    ('11', 'Île-de-France'), ('24', 'Centre-Val de Loire'), ('27', 'Bourgogne-Franche-Comté'), ('28', 'Normandie'),
    ('32', 'Hauts-de-France'), ('44', 'Grand Est'), ('52', 'Pays de la Loire'), ('53', 'Bretagne'),
    ('75', 'Nouvelle-Aquitaine'), ('76', 'Occitanie'), ('84', 'Auvergne-Rhône-Alpes'),
    ('93', 'Provence-Alpes-Côte d’Azur'), ('94', 'Corse'),
]
DEPARTEMENTS = {
    '01': ('Ain', '84'), '02': ('Aisne', '32'), '03': ('Allier', '84'), '04': ('Alpes-de-Haute-Provence', '93'),
    '05': ('Hautes-Alpes', '93'), '06': ('Alpes-Maritimes', '93'), '07': ('Ardèche', '84'), '08': ('Ardennes', '44'),
    '09': ('Ariège', '76'), '10': ('Aube', '44'), '11': ('Aude', '76'), '12': ('Aveyron', '76'),
    '13': ('Bouches-du-Rhône', '93'), '14': ('Calvados', '28'), '15': ('Cantal', '84'), '16': ('Charente', '75'),
    '17': ('Charente-Maritime', '75'), '18': ('Cher', '24'), '19': ('Corrèze', '75'), '21': ('Côte-d’Or', '27'),
    '22': ('Côtes-d’Armor', '53'), '23': ('Creuse', '75'), '24': ('Dordogne', '75'), '25': ('Doubs', '27'),
    '26': ('Drôme', '84'), '27': ('Eure', '28'), '28': ('Eure-et-Loir', '24'), '29': ('Finistère', '53'),
    '2A': ('Corse-du-Sud', '94'), '2B': ('Haute-Corse', '94'), '30': ('Gard', '76'), '31': ('Haute-Garonne', '76'),
    '32': ('Gers', '76'), '33': ('Gironde', '75'), '34': ('Hérault', '76'), '35': ('Ille-et-Vilaine', '53'),
    '36': ('Indre', '24'), '37': ('Indre-et-Loire', '24'), '38': ('Isère', '84'), '39': ('Jura', '27'),
    '40': ('Landes', '75'), '41': ('Loir-et-Cher', '24'), '42': ('Loire', '84'), '43': ('Haute-Loire', '84'),
    '44': ('Loire-Atlantique', '52'), '45': ('Loiret', '24'), '46': ('Lot', '76'), '47': ('Lot-et-Garonne', '75'),
    '48': ('Lozère', '76'), '49': ('Maine-et-Loire', '52'), '50': ('Manche', '28'), '51': ('Marne', '44'),
    '52': ('Haute-Marne', '44'), '53': ('Mayenne', '52'), '54': ('Meurthe-et-Moselle', '44'), '55': ('Meuse', '44'),
    '56': ('Morbihan', '53'), '57': ('Moselle', '44'), '58': ('Nièvre', '27'), '59': ('Nord', '32'),
    '60': ('Oise', '32'), '61': ('Orne', '28'), '62': ('Pas-de-Calais', '32'), '63': ('Puy-de-Dôme', '84'),
    '64': ('Pyrénées-Atlantiques', '75'), '65': ('Hautes-Pyrénées', '76'), '66': ('Pyrénées-Orientales', '76'),
    '67': ('Bas-Rhin', '44'), '68': ('Haut-Rhin', '44'), '69': ('Rhône', '84'), '70': ('Haute-Saône', '27'),
    '71': ('Saône-et-Loire', '27'), '72': ('Sarthe', '52'), '73': ('Savoie', '84'), '74': ('Haute-Savoie', '84'),
    '75': ('Paris', '11'), '76': ('Seine-Maritime', '28'), '77': ('Seine-et-Marne', '11'), '78': ('Yvelines', '11'),
    '79': ('Deux-Sèvres', '75'), '80': ('Somme', '32'), '81': ('Tarn', '76'), '82': ('Tarn-et-Garonne', '76'),
    '83': ('Var', '93'), '84': ('Vaucluse', '93'), '85': ('Vendée', '52'), '86': ('Vienne', '75'),
    '87': ('Haute-Vienne', '75'), '88': ('Vosges', '44'), '89': ('Yonne', '27'), '90': ('Territoire de Belfort', '27'),
    '91': ('Essonne', '11'), '92': ('Hauts-de-Seine', '11'), '93': ('Seine-Saint-Denis', '11'),
    '94': ('Val-de-Marne', '11'), '95': ('Val-d’Oise', '11'),
}

# Couleurs des lignes du RFN (le réseau n'en a pas d'officielles) : badges, barres des quêtes, ligne mise en avant.
COULEURS_LIGNES = ['#1f6fb2', '#c2410c', '#2f855a', '#7c3aed', '#b7791f', '#0e7490', '#be185d', '#4d7c0f',
                   '#9333ea', '#b45309', '#0f766e', '#a21caf', '#1d4ed8', '#15803d', '#c026d3', '#92400e']


# --------------------------------------------------------------------------- outils

def lire_csv(chemin, sep=','):
    return csv.DictReader(open(chemin, encoding='utf-8-sig', newline=''), delimiter=sep)


def carte_xy(lon, lat):
    """Position (lon, lat) → unités de la carte des communes (y vers le bas)."""
    X, Y = lambert93(lon, lat)
    x, y = (X - MX) / 1000, (Y - MY) / 1000
    a, b, c, d, e, f = AFF
    return a * x + b * y + c, d * x + e * y + f


def entier(p):
    return [int(round(p[0] * ECHELLE)), int(round(p[1] * ECHELLE))]


def simplifier(pts, tol):
    """Douglas-Peucker (itératif) ; garde les extrémités."""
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


def polyligne_entiere(pts, tol):
    out = []
    for p in simplifier(pts, tol):
        q = entier(p)
        if not out or q != out[-1]:
            out.append(q)
    return out


def deltas(pts):
    """[x0, y0, dx1, dy1, …] : comme les arcs du site des communes."""
    out = [pts[0][0], pts[0][1]]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        out += [x1 - x0, y1 - y0]
    return out


def dedans(p, ring):
    x, y = p
    xs, ys = ring[:, 0], ring[:, 1]
    xs2, ys2 = np.roll(xs, -1), np.roll(ys, -1)
    with np.errstate(divide='ignore', invalid='ignore'):
        c = ((ys > y) != (ys2 > y)) & (x < (xs2 - xs) * (y - ys) / (ys2 - ys) + xs)
    return int(c.sum()) % 2 == 1


def distance_anneau(p, ring):
    a, b = ring[:-1], ring[1:]
    ab = b - a
    ap = np.asarray(p) - a
    t = np.clip((ap * ab).sum(1) / np.maximum((ab * ab).sum(1), 1e-12), 0, 1)
    return float(np.hypot(*(a + t[:, None] * ab - p).T).min())


def sans_parentheses(nom):
    return re.sub(r'\s*\([^)]*\)', '', nom).strip()


def code_commune_contour(code):
    """Codes des arrondissements de Paris, Lyon et Marseille → code de la commune (les contours sont par commune)."""
    if code.startswith('751'):
        return '75056'
    if code.startswith('6938'):
        return '69123'
    if code.startswith('132'):
        return '13055'
    return code


def departement(code):
    return code[:3] if code.startswith('97') else code[:2]


def pk_metres(s):
    m = re.match(r'\s*(-?\d+)\+(\d+)', s or '')
    return int(m.group(1)) * 1000 + int(m.group(2)) if m else None


# --------------------------------------------------------------------------- contours (site des communes)

class Contours:
    def __init__(self, chemin):
        d = json.load(open(chemin))
        self.brut = d
        A = topo_arcs(d)
        self.A = A
        self.deps = {k: [np.array(anneau(A, r)) for r in rings] for k, rings in d['d'].items() if not k.startswith('97')}
        self.bbox_dep = {k: v for k, v in d['deps'].items()}
        self._communes = {}

    def communes_du(self, dep):
        if dep not in self._communes:
            self._communes[dep] = {k: [np.array(anneau(self.A, r)) for r in rings]
                                   for k, rings in self.brut['c'].items() if departement(k) == dep}
        return self._communes[dep]

    def departement_de(self, p):
        for k, rings in self.deps.items():
            b = self.bbox_dep[k]
            if not (b[0] <= p[0] <= b[2] and b[1] <= p[1] <= b[3]):
                continue
            if sum(dedans(p, r) for r in rings) % 2 == 1:
                return k
        return None

    def commune_de(self, p):
        dep = self.departement_de(p)
        if dep is None:
            return None
        for k, rings in self.communes_du(dep).items():
            if sum(dedans(p, r) for r in rings) % 2 == 1:
                return k
        return None

    def ecart_commune(self, p, code):
        """0 si p est dans la commune, sinon distance (unités) à son contour ; None si la commune n'existe pas."""
        code = code_commune_contour(code)
        rings = self.communes_du(departement(code)).get(code)
        if rings is None:
            return None
        if sum(dedans(p, r) for r in rings) % 2 == 1:
            return 0.0
        return min(distance_anneau(p, r) for r in rings)


# --------------------------------------------------------------------------- GTFS

def desserte(dossier):
    """Arrêts desservis pendant la période du GTFS : uic → Counter(produit → arrêts), et zones d'arrêt (StopArea)."""
    actifs = set()
    if os.path.exists(os.path.join(dossier, 'calendar.txt')):
        jours = ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')
        for r in lire_csv(os.path.join(dossier, 'calendar.txt')):
            if any(r.get(j) == '1' for j in jours):
                actifs.add(r['service_id'])
    for r in lire_csv(os.path.join(dossier, 'calendar_dates.txt')):
        if r['exception_type'] == '1':
            actifs.add(r['service_id'])
    courses = {r['trip_id'] for r in lire_csv(os.path.join(dossier, 'trips.txt')) if r['service_id'] in actifs}
    par_uic = collections.defaultdict(collections.Counter)
    paires = collections.Counter()  # (uic, uic) : arrêts consécutifs d'une course de train (fichier trié par course)
    motif = re.compile(r'^StopPoint:OCE(.*)-(\d+)$')
    with open(os.path.join(dossier, 'stop_times.txt'), encoding='utf-8-sig', newline='') as f:
        r = csv.reader(f)
        tete = next(r)
        it, ist = tete.index('trip_id'), tete.index('stop_id')
        prec = (None, None)
        for row in r:
            if row[it] not in courses:
                continue
            m = motif.match(row[ist])
            if m:
                par_uic[m.group(2)][m.group(1)] += 1
                train = m.group(1) not in BUS
                if train and prec[0] == row[it] and prec[1] is not None and prec[1] != m.group(2):
                    paires[tuple(sorted((prec[1], m.group(2))))] += 1
                prec = (row[it], m.group(2) if train else None)
    zones = {}
    for r in lire_csv(os.path.join(dossier, 'stops.txt')):
        if r['stop_id'].startswith('StopArea:OCE'):
            zones[r['stop_id'][len('StopArea:OCE'):]] = (r['stop_name'], float(r['stop_lat']), float(r['stop_lon']))
    return par_uic, zones, paires


def par_train(produits):
    return any(p not in BUS for p in produits)


# --------------------------------------------------------------------------- voies

def lire_voies(src):
    """Sections exploitées (lignes et raccordements) du fichier de formes du RFN : [(code de ligne, points en unités
    de carte)], sans les doublons du fichier."""
    sections = []
    vus = set()
    for r in lire_csv(os.path.join(src, 'formes-des-lignes-du-rfn.csv'), ';'):
        if r['MNEMO'] != 'EXPLOITE' or r['mnemo_type'] not in ('Ligne', 'Rac') or not r['Geo Shape']:
            continue
        geo = json.loads(r['Geo Shape'])
        lignes_geo = [geo['coordinates']] if geo['type'] == 'LineString' else geo['coordinates']
        for coords in lignes_geo:
            cle = (r['CODE_LIGNE'], round(coords[0][0], 6), round(coords[0][1], 6), round(coords[-1][0], 6),
                   round(coords[-1][1], 6), len(coords))
            if cle in vus or len(coords) < 2:
                continue
            vus.add(cle)
            sections.append((r['CODE_LIGNE'], densifier(np.array([carte_xy(lo, la) for lo, la in coords]))))
    return sections


PAS_VOIE = 0.05  # unités (≈ 70 m) : écart maximal entre deux points d'une voie (raccordements cherchés aux points)


def densifier(P, pas=PAS_VOIE):
    out = [P[0]]
    for a, b in zip(P, P[1:]):
        n = int(math.hypot(*(b - a)) / pas)
        for k in range(1, n + 1):
            out.append(a + (b - a) * k / (n + 1))
        out.append(b)
    return np.array(out)


TOL_JONCTION = 0.12    # unités (≈ 160 m) : une extrémité de section aussi près d'une autre section s'y raccorde
TROU_MAX = 0.8         # unités (≈ 1,1 km) : extrémité isolée reliée à la voie la plus proche (trous du fichier de formes)
ACCROCHE_GARE = 0.9    # unités (≈ 1,2 km) : gare accrochée à la voie la plus proche de ses lignes
ACCROCHE_LIGNE = 0.25  # unités (≈ 340 m) : point de la liste des gares accroché aux sections de sa ligne
PENALITE_LISTE = 2.0   # coût des chaînes de la liste des gares (tracé grossier) par rapport aux vraies voies
DETOUR_MAX = 3.0       # un trajet entre deux arrêts plus de 3 fois plus long qu'à vol d'oiseau est écarté
DIFFERE = 1.6          # plus de 1,6 fois : calculé après les cordes (un trou du fichier peut forcer un détour)
CORDE_MAX = 25         # unités (≈ 34 km) : dernier recours, deux arrêts consécutifs non reliés sont joints tout droit
ACCROCHE_ETRANGER = 60  # unités (≈ 80 km) : gare étrangère reliée aux extrémités des voies françaises proches
CROISEMENT = 0.025     # unités (≈ 35 m) : deux voies dont des points sont aussi proches se rejoignent (bifurcation)
GARE_VOISINES = 0.18   # unités (≈ 250 m) : une gare est aussi accrochée à toute voie qui passe aussi près
NOEUD_MAX = 0.35       # unités (≈ 480 m) : étendue maximale d'un nœud (évite d'enchaîner des voies parallèles)
NOEUD_GARE_MAX = 1.2   # unités (≈ 1,6 km) : étendue maximale d'un nœud de gare (gare accrochée à plusieurs voies)


class Reseau:
    """Graphe des voies. Sections : (code de ligne, points, coût par unité de longueur, nature) ; nature 'voie' pour
    le fichier de formes, 'liste' pour les chaînes de points de la liste des gares (lignes absentes ou trouées du
    fichier de formes), 'raccord' et 'corde' pour les raccords ajoutés. Nœuds : extrémités, raccordements en T,
    gares, points de la liste ; arêtes : morceaux de sections entre deux nœuds."""

    def __init__(self, sections):
        self.sections = [(c, P, 1.0, 'voie') for c, P in sections]
        self.coupes = [{0, len(P) - 1} for _, P in sections]
        self.unions = []   # groupes de (section, indice) qui sont le même nœud
        self._arbre()

    def _arbre(self):
        from scipy.spatial import cKDTree
        V, self.ref = [], []
        for k, (_, P, _, nature) in enumerate(self.sections):
            if nature != 'voie':
                continue
            V.extend(P)
            self.ref.extend((k, i) for i in range(len(P)))
        self.V = np.array(V)
        self.arbre = cKDTree(self.V)

    def ajouter(self, code, P, cout, nature):
        self.sections.append((code, np.asarray(P, dtype=float), cout, nature))
        self.coupes.append(set(range(len(P))))
        return len(self.sections) - 1

    def raccordements(self):
        """Raccordements en T, et extrémités isolées reliées à la voie la plus proche (trous du fichier)."""
        for a, b in self.arbre.query_pairs(CROISEMENT):
            (ka, ia), (kb, ib) = self.ref[a], self.ref[b]
            if ka != kb:
                self.coupes[ka].add(ia)
                self.coupes[kb].add(ib)
                self.unions.append(([(ka, ia), (kb, ib)], NOEUD_MAX))
        for k, (_, P, _, nature) in enumerate(list(self.sections)):
            if nature != 'voie':
                continue
            for e in (0, len(P) - 1):
                proches = [self.ref[j] for j in self.arbre.query_ball_point(P[e], TOL_JONCTION)]
                autres = [(k2, i2) for k2, i2 in proches if k2 != k]
                for k2, i2 in autres:
                    self.coupes[k2].add(i2)
                if autres:
                    continue
                autres = [j for j in self.arbre.query_ball_point(P[e], TROU_MAX) if self.ref[j][0] != k]
                if autres:
                    j = min(autres, key=lambda j: math.hypot(*(self.V[j] - P[e])))
                    k2, i2 = self.ref[j]
                    self.coupes[k2].add(i2)
                    s = self.ajouter('', [P[e], self.sections[k2][1][i2]], 1.5, 'raccord')
                    self.unions.append(([(k, e), (s, 0)], NOEUD_MAX))
                    self.unions.append(([(k2, i2), (s, 1)], NOEUD_MAX))

    def accrocher(self, xy, codes=None, rayon=ACCROCHE_GARE, rayon_codes=None):
        """Points de voie où accrocher un lieu : la section la plus proche de chacune de ses lignes (codes) dans le
        rayon, sinon la section la plus proche toutes lignes confondues."""
        prises = {}
        for j in self.arbre.query_ball_point(xy, rayon_codes or rayon):
            k, i = self.ref[j]
            if codes and self.sections[k][0] in codes:
                d = math.hypot(*(self.V[j] - xy))
                if k not in prises or d < prises[k][0]:
                    prises[k] = (d, i)
        d0, j0 = self.arbre.query(xy)
        if d0 <= rayon:
            # toute voie qui passe près du lieu : deux lignes qui se croisent en gare s'y rejoignent (Dol-de-Bretagne)
            proche = max(GARE_VOISINES, 1.5 * d0) if codes is not None else 0
            for j in self.arbre.query_ball_point(xy, min(proche, rayon)):
                k, i = self.ref[j]
                d = math.hypot(*(self.V[j] - xy))
                if k not in prises or d < prises[k][0]:
                    prises[k] = (d, i)
        if not prises:
            if d0 > rayon:
                return []
            k, i = self.ref[j0]
            prises[k] = (d0, i)
        out = []
        for k, (_, i) in prises.items():
            self.coupes[k].add(i)
            out.append((k, i))
        return out

    def construire(self):
        from scipy.spatial import cKDTree
        from scipy.sparse import csr_matrix
        cles = [(k, i) for k, cs in enumerate(self.coupes) for i in sorted(cs)]
        index = {c: n for n, c in enumerate(cles)}
        pts = np.array([self.sections[k][1][i] for k, i in cles])
        parent = list(range(len(cles)))
        boite = [[p[0], p[1], p[0], p[1]] for p in pts]

        def racine(a):
            while parent[a] != a:
                parent[a] = parent[parent[a]]
                a = parent[a]
            return a

        def unir(a, b, maxi):
            ra, rb = racine(a), racine(b)
            if ra == rb:
                return
            ba, bb = boite[ra], boite[rb]
            m = [min(ba[0], bb[0]), min(ba[1], bb[1]), max(ba[2], bb[2]), max(ba[3], bb[3])]
            if math.hypot(m[2] - m[0], m[3] - m[1]) > maxi:
                self.refus_union += 1
                return
            parent[ra] = rb
            boite[rb] = m
        self.refus_union = 0
        voie = np.where([self.sections[k][3] == 'voie' for k, _ in cles])[0]
        for groupe, maxi in self.unions:
            g = [index[c] for c in groupe if c in index]
            for x in g[1:]:
                unir(g[0], x, maxi)
        for a, b in sorted(cKDTree(pts[voie]).query_pairs(TOL_JONCTION),
                           key=lambda ab: math.hypot(*(pts[voie[ab[0]]] - pts[voie[ab[1]]]))):
            unir(voie[a], voie[b], NOEUD_MAX)
        num = {}
        self.noeud = {}
        for idx, c in enumerate(cles):
            self.noeud[c] = num.setdefault(racine(idx), len(num))
        self.n = len(num)
        somme = np.zeros((self.n, 2))
        compte = np.zeros(self.n)
        for idx, c in enumerate(cles):
            somme[self.noeud[c]] += pts[idx]
            compte[self.noeud[c]] += 1
        self.xy = somme / compte[:, None]
        self.aretes = []  # (u, v, longueur, coût, section, i0, i1)
        for k, cs in enumerate(self.coupes):
            _, P, cout, _ = self.sections[k]
            cum = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
            cs = sorted(cs)
            for a, b in zip(cs, cs[1:]):
                u, v = self.noeud[(k, a)], self.noeud[(k, b)]
                if u != v:
                    self.aretes.append((u, v, cum[b] - cum[a], (cum[b] - cum[a]) * cout, k, a, b))
        self.par_paire = {}
        for e, a in enumerate(self.aretes):
            cle = (min(a[0], a[1]), max(a[0], a[1]))
            if cle not in self.par_paire or a[3] < self.aretes[self.par_paire[cle]][3]:
                self.par_paire[cle] = e
        lig = [c[0] for c in self.par_paire] + [c[1] for c in self.par_paire]
        col = [c[1] for c in self.par_paire] + [c[0] for c in self.par_paire]
        val = [max(self.aretes[e][3], 1e-6) for e in self.par_paire.values()] * 2
        self.M = csr_matrix((val, (lig, col)), shape=(self.n, self.n))
        self.degre = np.zeros(self.n, dtype=int)
        for (u, v), e in self.par_paire.items():
            if self.sections[self.aretes[e][4]][3] == 'voie':
                self.degre[u] += 1
                self.degre[v] += 1

    def noeud_de(self, accroches):
        return self.noeud[accroches[0]] if accroches else None


def reseau_voyageurs(sections, gares_gardees, paires, zones, rfn, contours, notes):
    """Voies parcourues par les trains de voyageurs : pour chaque couple d'arrêts consécutifs d'une course du GTFS,
    le plus court chemin entre les deux gares le long des voies exploitées (fichier de formes) ; là où ce fichier a un
    trou, le long de la chaîne des points de la ligne dans la liste des gares (plus coûteuse, donc seulement à défaut) ;
    en dernier recours, tout droit. Les gares étrangères sont reliées à l'extrémité de voie française qui leur mène.
    Une gare gardée sans train (ligne d'été, bout de ligne) est reliée à ses deux gares gardées les plus proches.
    Renvoie les tracés à dessiner par ligne et niveau de détail ; le rapport dit ce qui a été comblé ou écarté."""
    from scipy.sparse.csgraph import dijkstra
    R = Reseau(sections)
    R.raccordements()
    # chaînes de la liste des gares : points de chaque ligne dans l'ordre des points kilométriques
    par_ligne = collections.defaultdict(dict)
    for u, pts in rfn.items():
        for p in pts:
            if p['pk'] is not None and p['xy'] is not None:
                par_ligne[p['ligne']].setdefault(u, (p['pk'], p['xy']))
    point_liste = collections.defaultdict(list)  # uic → [(section, indice)] dans les chaînes
    for code, pts in par_ligne.items():
        ordre = sorted(pts.items(), key=lambda kv: kv[1][0])
        if len(ordre) < 2:
            continue
        s = R.ajouter(code, [xy for _, (_, xy) in ordre], PENALITE_LISTE, 'liste')
        for i, (u, (_, xy)) in enumerate(ordre):
            point_liste[u].append((s, i))
            acc = R.accrocher(xy, {code}, rayon=ACCROCHE_LIGNE, rayon_codes=ACCROCHE_LIGNE)
            acc = [a for a in acc if R.sections[a[0]][0] == code]
            if acc:
                R.unions.append(([(s, i)] + acc, NOEUD_MAX))
    # gares gardées : sur les sections de leurs lignes, et sur leurs points de la liste des gares
    acc = {}
    uic_gare = {}
    for g in gares_gardees:
        codes = {p['ligne'] for u in g['uics'] for p in rfn.get(u, [])}
        a = R.accrocher(g['xy'], codes or set(), rayon_codes=ACCROCHE_GARE)
        # points de la liste des gares du même code UIC, s'ils sont bien à la gare (certains sont mal placés)
        a += [c for u in g['uics'] for c in point_liste.get(u, [])
              if math.hypot(*(R.sections[c[0]][1][c[1]] - g['xy'])) < ACCROCHE_GARE]
        if not a:
            s = R.ajouter('', [g['xy']], 1.0, 'gare')
            a = [(s, 0)]
            notes['gare_sans_voie'].append(g)
        R.unions.append((list(a), NOEUD_GARE_MAX))
        acc[id(g)] = a
        for u in g['uics']:
            uic_gare[u] = g
    autres = {}
    for pa in paires:
        for u in pa:
            if u in uic_gare or u in autres or u not in zones:
                continue
            xy = np.array(carte_xy(zones[u][2], zones[u][1]))
            francais = contours.departement_de(xy) is not None
            a = (R.accrocher(xy, set()) + [c for c in point_liste.get(u, [])
                                           if math.hypot(*(R.sections[c[0]][1][c[1]] - xy)) < ACCROCHE_GARE]) if francais else []
            if a:
                R.unions.append((list(a), NOEUD_GARE_MAX))
            autres[u] = {'xy': xy, 'francais': francais, 'acc': a, 'nom': zones[u][0]}
    R.construire()

    def noeud_uic(u):
        if u in uic_gare:
            return R.noeud_de(acc[id(uic_gare[u])])
        a = autres.get(u)
        return R.noeud_de(a['acc']) if a else None

    def xy_uic(u):
        return np.asarray(uic_gare[u]['xy'] if u in uic_gare else autres[u]['xy'])

    def nom_uic(u):
        return uic_gare[u]['nom'] if u in uic_gare else autres.get(u, {}).get('nom', u)

    bouts = np.where(R.degre == 1)[0]
    taches = collections.defaultdict(list)
    for (a, b) in paires:
        if (a not in uic_gare and a not in autres) or (b not in uic_gare and b not in autres):
            continue
        na, nb = noeud_uic(a), noeud_uic(b)
        dvo = float(np.hypot(*(xy_uic(a) - xy_uic(b))))
        if na is not None and nb is not None:
            if na != nb:
                taches[na].append((nb, dvo, (a, b)))
        elif na is not None and b in autres and not autres[b]['francais']:
            taches[na].append((('etranger', xy_uic(b)), dvo, (a, b)))
        elif nb is not None and a in autres and not autres[a]['francais']:
            taches[nb].append((('etranger', xy_uic(a)), dvo, (a, b)))
    noeuds_gardes = {}
    for g in gares_gardees:
        noeuds_gardes.setdefault(R.noeud_de(acc[id(g)]), g)
    sans_train = {R.noeud_de(acc[id(g)]) for g in gares_gardees if not g.get('train')}
    for n in sans_train:
        taches.setdefault(n, [])
    utilisees = set()
    cordes = []
    differes = []
    cibles_gardees = np.array(sorted(noeuds_gardes))
    origines = sorted(taches)
    for i in range(0, len(origines), 200):
        lot = origines[i:i + 200]
        dist, pred = dijkstra(R.M, directed=False, indices=lot, return_predecessors=True)
        for r, o in enumerate(lot):
            liste = list(taches[o])
            if o in sans_train:
                d = dist[r, cibles_gardees]
                for j in [j for j in np.argsort(d) if cibles_gardees[j] != o][:2]:
                    if np.isfinite(d[j]) and d[j] < ACCROCHE_ETRANGER:
                        liste.append((int(cibles_gardees[j]), None, None))
            for cible, dvo, pa in liste:
                if isinstance(cible, tuple):
                    xy = cible[1]
                    proches = bouts[np.hypot(*(R.xy[bouts] - xy).T) < ACCROCHE_ETRANGER]
                    proches = proches[np.isfinite(dist[r, proches])] if len(proches) else proches
                    if not len(proches):
                        notes['paire_non_reliee'].append(pa)
                        continue
                    cout = dist[r, proches] + 1.2 * np.hypot(*(R.xy[proches] - xy).T)
                    j = int(np.argmin(cout))
                    if cout[j] > 2 * dvo + 3:  # aucune voie française ne mène vraiment vers cette gare
                        notes['paire_non_reliee'].append(pa)
                        continue
                    cible = int(proches[j])
                elif not np.isfinite(dist[r, cible]) or (dvo is not None and dist[r, cible] > DETOUR_MAX * dvo + 1):
                    if dvo is not None and dvo < CORDE_MAX:
                        cordes.append((o, cible, pa))
                    else:
                        differes.append((o, cible, dvo, pa))
                    continue
                elif dvo is not None and dist[r, cible] > DIFFERE * dvo + 1:
                    differes.append((o, cible, dvo, pa))  # long détour : peut-être un trou que les cordes combleront
                    continue
                if dvo is not None and dist[r, cible] > 1.3 * dvo + 3:
                    notes['trajet_long'].append((nom_uic(pa[0]), nom_uic(pa[1]), dist[r, cible] / max(dvo, 1e-9),
                                                 dvo * KM_PAR_UNITE))
                v = cible
                while v != o:
                    u = pred[r, v]
                    if u < 0:
                        break
                    utilisees.add(R.par_paire[(min(u, v), max(u, v))])
                    v = u
    # cordes, en dernier recours : de la plus courte à la plus longue, seulement si le réseau (avec les cordes déjà
    # posées) ne relie pas déjà les deux arrêts par un chemin raisonnable (Biganos – Arcachon passe par Le Teich…)
    from scipy.sparse import csr_matrix
    vues, posees = set(), []
    cordes.sort(key=lambda c: math.hypot(*(R.xy[c[0]] - R.xy[c[1]])))
    M = R.M.tolil()
    for o, c, pa in cordes:
        cle = (min(o, c), max(o, c))
        if cle in vues:
            continue
        vues.add(cle)
        L = math.hypot(*(R.xy[o] - R.xy[c]))
        dist, pred = dijkstra(M.tocsr(), directed=False, indices=[o], return_predecessors=True)
        if np.isfinite(dist[0, c]) and dist[0, c] <= 1.3 * L + 0.5:
            v = c
            while v != o:
                u = pred[0, v]
                if u < 0:
                    break
                if (min(u, v), max(u, v)) in R.par_paire:
                    utilisees.add(R.par_paire[(min(u, v), max(u, v))])
                v = u
            continue
        M[o, c] = M[c, o] = max(L, 1e-6)
        posees.append((o, c, pa, L))
    cordes = posees
    # couples différés : sur le réseau complété par les cordes
    Mc = M.tocsr()
    par_origine = collections.defaultdict(list)
    for o, c, dvo, pa in differes:
        par_origine[o].append((c, dvo, pa))
    cordes_par_paire = {(min(o, c), max(o, c)) for o, c, _, _ in cordes}
    orig = sorted(par_origine)
    for i in range(0, len(orig), 200):
        lot = orig[i:i + 200]
        dist, pred = dijkstra(Mc, directed=False, indices=lot, return_predecessors=True)
        for r, o in enumerate(lot):
            for c, dvo, pa in par_origine[o]:
                if not np.isfinite(dist[r, c]) or dist[r, c] > DETOUR_MAX * dvo + 1:
                    notes['paire_non_reliee'].append(pa)
                    continue
                if dist[r, c] > 1.3 * dvo + 3:
                    notes['trajet_long'].append((nom_uic(pa[0]), nom_uic(pa[1]), dist[r, c] / max(dvo, 1e-9),
                                                 dvo * KM_PAR_UNITE))
                v = c
                while v != o:
                    u = pred[r, v]
                    if u < 0:
                        break
                    if (min(u, v), max(u, v)) in R.par_paire and (min(u, v), max(u, v)) not in cordes_par_paire:
                        utilisees.add(R.par_paire[(min(u, v), max(u, v))])
                    v = u
    # traits : morceaux de sections utilisés, puis cordes
    traits = collections.defaultdict(lambda: [[], []])
    longueur = collections.Counter()
    # morceaux d'une même ligne mis bout à bout (fichier plus léger), puis simplifiés
    par_code = collections.defaultdict(list)
    for e in sorted(utilisees):
        _, _, L, _, k, a, b = R.aretes[e]
        code, P, _, nature = R.sections[k]
        longueur[nature] += L * KM_PAR_UNITE
        par_code[code or 'autres'].append(e)
    for code, aretes in par_code.items():
        incid = collections.defaultdict(list)
        for e in aretes:
            incid[R.aretes[e][0]].append(e)
            incid[R.aretes[e][1]].append(e)
        vues_e = set()

        def morceau(e, depuis):
            u, v, _, _, k, a, b = R.aretes[e]
            P = R.sections[k][1][a:b + 1]
            return (P if depuis == u else P[::-1]), (v if depuis == u else u)

        departs = [n for n in incid if len(incid[n]) != 2] + list(incid)
        for n0 in departs:
            for e0 in incid[n0]:
                if e0 in vues_e:
                    continue
                chaine, n, e = [], n0, e0
                while e is not None and e not in vues_e:
                    vues_e.add(e)
                    P, n = morceau(e, n)
                    chaine.extend([tuple(p) for p in (P if not chaine else P[1:])])
                    suite = [x for x in incid[n] if x not in vues_e] if len(incid[n]) == 2 else []
                    e = suite[0] if suite else None
                for niv, tol in enumerate(TOL_TRAITS):
                    q = polyligne_entiere(chaine, tol)
                    if len(q) >= 2:
                        traits[code][niv].append(deltas(q))
    # raccords visibles là où un nœud réunit des points distincts (gare accrochée à deux voies, bifurcation)
    bouts_utilises = collections.defaultdict(set)
    for e in utilisees:
        u, v, _, _, k, a, b = R.aretes[e]
        P = R.sections[k][1]
        bouts_utilises[u].add(tuple(np.round(P[a], 4)))
        bouts_utilises[v].add(tuple(np.round(P[b], 4)))
    for n, pts in bouts_utilises.items():
        pts = list(pts)
        if len(pts) < 2:
            continue
        for p in pts[1:]:
            if 0.01 < math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) < NOEUD_GARE_MAX:
                q = [entier(pts[0]), entier(p)]
                for niv in (0, 1):
                    traits['autres'][niv].append(deltas(q))
    # lignes exploitées longues mais pas ou peu dessinées, qui ont des gares de voyageurs (à vérifier)
    total, dessine = collections.Counter(), collections.Counter()
    for e, a in enumerate(R.aretes):
        code, _, _, nature = R.sections[a[4]]
        if nature == 'voie' and code:
            total[code] += a[2] * KM_PAR_UNITE
            if e in utilisees:
                dessine[code] += a[2] * KM_PAR_UNITE
    lignes_voy = {p['ligne'] for pts in rfn.values() for p in pts if p['voy']}
    for code, km in total.items():
        if km > 20 and dessine[code] < 0.5 * km and code in lignes_voy:
            notes['ligne_peu_dessinee'].append((code, km, dessine[code]))
    for o, c, pa, L in cordes:
        q = [entier(R.xy[o]), entier(R.xy[c])]
        for niv in (0, 1):
            traits['autres'][niv].append(deltas(q))
        longueur['corde'] += L * KM_PAR_UNITE
        notes['cordes'].append((nom_uic(pa[0]), nom_uic(pa[1]), L * KM_PAR_UNITE))
    # vérifications : extrémités du réseau dessiné hors des gares, gares hors du réseau dessiné
    degre = collections.Counter()
    for e in utilisees:
        degre[R.aretes[e][0]] += 1
        degre[R.aretes[e][1]] += 1
    for o, c, _, _ in cordes:
        degre[o] += 1
        degre[c] += 1
    etrangers = np.array([v['xy'] for v in autres.values() if not v['francais']] or [[1e9, 1e9]])
    noeuds_arrets = set(noeuds_gardes) | {noeud_uic(u) for u in autres}
    frontieres = 0
    for n, d in degre.items():
        if d != 1 or n in noeuds_arrets:
            continue
        if R.degre[n] == 1 and np.min(np.hypot(*(etrangers - R.xy[n]).T)) < ACCROCHE_ETRANGER:
            frontieres += 1
        else:
            notes['bout_dans_le_vide'].append(R.xy[n])
    for n, g in noeuds_gardes.items():
        if degre[n] == 0:
            notes['gare_hors_reseau'].append(g)
    notes['frontieres'] = frontieres
    notes['longueurs'] = longueur
    return traits


CASE_VOIES = 0.2   # unités (≈ 270 m) : maille du graphe des voies
RAYON_VOIE = 3     # mailles : une gare plus loin de toute voie n'est pas « sur la carte »


def bouts_de_ligne(polylignes, gardees, candidates):
    """Candidates en bout de ligne tracé : en partant de chaque extrémité libre du réseau dessiné et en suivant la voie
    tant qu'elle ne se divise pas, la première gare rencontrée est une candidate (et non une gare déjà gardée).
    Les candidates au milieu d'une ligne, ou loin des voies, ne sont pas prises. Graphe des voies : mailles carrées
    de CASE_VOIES, deux mailles voisines quand une voie passe de l'une à l'autre."""
    voisins = collections.defaultdict(set)
    for pts in polylignes:
        prec = None
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            n = max(1, int(math.hypot(x1 - x0, y1 - y0) / (CASE_VOIES / 3)))
            for k in range(n + 1):
                c = (int(math.floor((x0 + (x1 - x0) * k / n) / CASE_VOIES)),
                     int(math.floor((y0 + (y1 - y0) * k / n) / CASE_VOIES)))
                if prec is not None and c != prec:
                    voisins[c].add(prec)
                    voisins[prec].add(c)
                prec = c

    def maille(xy):
        cx, cy = int(math.floor(xy[0] / CASE_VOIES)), int(math.floor(xy[1] / CASE_VOIES))
        best, bd = None, None
        for i in range(cx - RAYON_VOIE, cx + RAYON_VOIE + 1):
            for j in range(cy - RAYON_VOIE, cy + RAYON_VOIE + 1):
                if (i, j) in voisins:
                    d = math.hypot((i + 0.5) * CASE_VOIES - xy[0], (j + 0.5) * CASE_VOIES - xy[1])
                    if bd is None or d < bd:
                        best, bd = (i, j), d
        return best

    bloque = {maille(g['xy']) for g in gardees} - {None}
    sur_voie = collections.defaultdict(list)
    for g in candidates:
        m = maille(g['xy'])
        if m is not None:
            sur_voie[m].append(g)
    prises = []
    for d in [c for c, v in voisins.items() if len(v) == 1]:
        prec, cour = None, d
        for _ in range(100000):
            if cour in bloque:
                break
            if cour in sur_voie:
                for g in sur_voie[cour]:
                    if g not in prises:
                        prises.append(g)
                break
            if cour != d and len(voisins[cour]) >= 3:
                break
            suite = [v for v in voisins[cour] if v != prec]
            if not suite:
                break
            prec, cour = cour, suite[0]
    return prises, {id(g) for gs in sur_voie.values() for g in gs}


# --------------------------------------------------------------------------- noms

ABREVIATION = re.compile(r"[A-Za-zÀ-ÿ]\.(?:\s|-|$)")


def nom_coupe(candidat, reference):
    """Nom abrégé (« Bourg. Pays d'Auv. ») ou coupé au milieu d'un mot (« Fontaine-V », « Marseille P ») :
    ce n'est pas un nom officiel mais une contrainte de longueur du fichier."""
    if ABREVIATION.search(candidat):
        return True
    tc, tr = normaliser(candidat).split(), normaliser(reference).split()
    if not tc:
        return True
    dernier = tc[-1]
    return dernier not in tr and any(w.startswith(dernier) and w != dernier for w in tr)


# --------------------------------------------------------------------------- construction

def charger_manuel(site, nom, defaut):
    chemin = os.path.join(site, 'manuel', nom)
    return json.load(open(chemin)) if os.path.exists(chemin) else defaut


def main(src, site):
    notes = collections.defaultdict(list)
    manuel_noms = charger_manuel(site, 'noms.json', {})
    perimetre = charger_manuel(site, 'perimetre.json', {})
    familles_m = charger_manuel(site, 'familles.json', {})
    corrections = charger_manuel(site, 'corrections.json', {})
    refuser = {normaliser(n) for n in manuel_noms.get('refuser', {})}
    ajouter_noms = manuel_noms.get('ajouter', {})          # nom de gare → autres noms officiels oubliés des fichiers
    perim_ajouter = set(perimetre.get('ajouter', {}))       # gares gardées sans train dans le GTFS
    perim_retirer = set(perimetre.get('retirer', {}))
    corr_commune = corrections.get('commune', {})

    print('contours…')
    contours = Contours(os.path.join(src, 'formes', 'communes.json'))
    print('GTFS…')
    par_uic, zones, paires = desserte(os.path.join(src, 'gtfs'))
    print('réseau ferré…')
    rfn = collections.defaultdict(list)  # uic → points de la liste des gares
    for r in lire_csv(os.path.join(src, 'liste-des-gares.csv'), ';'):
        try:
            xy = carte_xy(float(r['X_WGS84']), float(r['Y_WGS84']))
        except ValueError:
            xy = None
        rfn[r['CODE_UIC']].append({'ligne': r['CODE_LIGNE'], 'pk': pk_metres(r['PK']), 'nom': r['LIBELLE'],
                                   'voy': r['VOYAGEURS'] == 'O', 'xy': xy})

    # ---- gares SNCF
    gares = []
    for r in lire_csv(os.path.join(src, 'gares-de-voyageurs.csv'), ';'):
        la, lo = map(float, r['Position géographique'].split(','))
        segs = r['Segment(s) DRG'].split(';')
        code = corr_commune.get(r['Nom_Gare'], r['Code commune'])
        gares.append({
            'nom': r['Nom_Gare'], 'uics': [u.strip() for u in r['Code_UIC'].split(';') if u.strip()],
            'lon': lo, 'lat': la, 'commune': code, 'dep': departement(code),
            'poids': 3 if 'A' in segs else 2 if 'B' in segs else 1, 'source': 'sncf',
        })
    uics_sncf = {u for g in gares for u in g['uics']}

    # arrêts du GTFS desservis par un train, sans code UIC dans le fichier SNCF
    autres = []
    for u, prods in par_uic.items():
        if u in uics_sncf or not par_train(prods) or u not in zones:
            continue
        nom, la, lo = zones[u]
        autres.append({'uic': u, 'nom': nom, 'lon': lo, 'lat': la, 'prods': prods})

    # ---- périmètre : au moins un train (TER, Intercités, TGV, OUIGO…) s'y arrête pendant la période du GTFS
    for g in gares:
        prods = collections.Counter()
        for u in g['uics']:
            prods.update(par_uic.get(u, {}))
        # arrêt GTFS au même endroit sous un autre code UIC
        for a in autres:
            if distance_m((g['lon'], g['lat']), (a['lon'], a['lat'])) < RAYON_MEME_GARE:
                prods.update(a['prods'])
                a['rattache'] = g['nom']
        g['prods'] = prods
        g['train'] = par_train(prods)
        g['car'] = bool(prods) and not g['train']
        g['garde'] = (g['train'] or g['nom'] in perim_ajouter) and g['nom'] not in perim_retirer
        if g['nom'] in perim_ajouter and not g['train']:
            notes['ajoutees'].append(g)
    connus = {g['nom'] for g in gares} | {a['nom'] for a in autres}
    for n in sorted(perim_ajouter | perim_retirer):
        if n not in connus:
            notes['manuel_inconnu'].append(n)

    # arrêts GTFS restés seuls : gare à part si en France et pas seulement desservie par le tram-train urbain
    for a in autres:
        if a.get('rattache'):
            continue
        p = carte_xy(a['lon'], a['lat'])
        code = contours.commune_de(p)
        if code is None:
            notes['gtfs_etranger'].append(a)
            continue
        if set(a['prods']) <= {'TramTrain'}:
            notes['gtfs_tramtrain'].append(a)
            continue
        if a['nom'] in perim_retirer:
            notes['retirees'].append(a['nom'])
            continue
        g = {'nom': a['nom'], 'uics': [a['uic']], 'lon': a['lon'], 'lat': a['lat'], 'commune': code,
             'dep': departement(code), 'poids': 1, 'source': 'gtfs', 'prods': a['prods'], 'train': True,
             'car': False, 'garde': True}
        gares.append(g)
        notes['gtfs_ajoutees'].append(g)

    for g in gares:
        g['xy'] = carte_xy(g['lon'], g['lat'])

    # gares sans train dans le GTFS (hors Île-de-France) gardées quand elles sont en bout de ligne tracé
    # (décision de l'utilisateur, 13 octobre 2026 : sinon la ligne dessinée finit dans le vide)
    print('voies…')
    sections = lire_voies(src)
    for v in charger_manuel(site, 'voies.json', {}).get('voies', []):
        sections.append((v.get('ligne', ''), densifier(np.array([carte_xy(lo, la) for lo, la in v['points']]))))
        notes['voies_manuelles'].append(v['nom'])
    candidates = [g for g in gares if not g['garde'] and g['source'] == 'sncf' and g['dep'] not in IDF
                  and g['nom'] not in perim_retirer]
    prises, sur_voie = bouts_de_ligne([P for _, P in sections], [g for g in gares if g['garde']], candidates)
    for g in prises:
        g['garde'] = True
        notes['bouts'].append(g)
    for g in candidates:
        if not g['garde']:
            notes['pas_bout' if id(g) in sur_voie else 'hors_voies'].append(g)

    for g in gares:
        if not g['garde']:
            cat = 'exclues_idf' if g['dep'] in IDF else ('exclues_car' if g['car'] else 'exclues_rien')
            notes[cat].append(g)
    retenues = [g for g in gares if g['garde']]
    print('réseau des trains de voyageurs…')
    traits = reseau_voyageurs(sections, retenues, paires, zones, rfn, contours, notes)

    # ---- noms
    par_cle = collections.OrderedDict()   # clé du nom affiché → gares
    for g in sorted(retenues, key=lambda g: normaliser(g['nom'])):
        g['affiche'] = sans_parentheses(g['nom'])
        par_cle.setdefault(normaliser(g['affiche']), []).append(g)
    noms = []
    principale = {}  # clé acceptée → indice du nom (noms affichés et leurs formes sans parenthèses)
    for k, gs in par_cle.items():
        n = {'nom': gs[0]['affiche'], 'cle': k, 'gares': gs, 'cles': set(), 'sources': collections.defaultdict(set)}
        noms.append(n)
        for g in gs:
            for c in formes_acceptees(g['nom']):
                if c in principale and principale[c] != len(noms) - 1:
                    notes['conflit_principal'].append((g['nom'], c))
                principale[c] = len(noms) - 1
    for i, n in enumerate(noms):
        n['cles'] = {c for c, j in principale.items() if j == i}
        if len(n['gares']) > 1:
            notes['homonymes'].append(n)

    # autres noms officiels : GTFS (noms des applis SNCF) et liste des gares du réseau ferré (SNCF Réseau)
    revendique = collections.defaultdict(set)
    candidats = []
    for i, n in enumerate(noms):
        vus = set()
        for g in n['gares']:
            for u in g['uics']:
                if u in zones:
                    vus.add((zones[u][0], 'GTFS'))
                for p in rfn.get(u, []):
                    vus.add((p['nom'], 'RFN'))
            for autre in ajouter_noms.get(g['nom'], []):
                vus.add((autre, 'manuel'))
        for nom, source in sorted(vus):
            cles = formes_acceptees(nom)
            if cles <= n['cles']:
                continue
            if normaliser(nom) in refuser:
                notes['refuses_manuel'].append((n['nom'], nom, source))
                continue
            if source != 'manuel' and nom_coupe(nom, n['nom']):
                notes['coupes'].append((n['nom'], nom, source))
                continue
            candidats.append((i, nom, source, cles))
            for c in cles:
                revendique[c].add(i)
    for i, nom, source, cles in candidats:
        n = noms[i]
        gardees = set()
        for c in cles:
            if c in n['cles']:
                continue
            if c in principale and principale[c] != i:
                notes['pris'].append((n['nom'], nom, source, noms[principale[c]]['nom']))
                continue
            if len(revendique[c]) > 1:
                notes['partages'].append((n['nom'], nom, source, sorted(noms[j]['nom'] for j in revendique[c])))
                continue
            gardees.add(c)
        if gardees:
            n['cles'] |= gardees
            n['sources'][nom].add(source)

    # ---- identifiants stables
    chemin_ids = os.path.join(site, 'manuel', 'ids.json')
    ids = json.load(open(chemin_ids)) if os.path.exists(chemin_ids) else {}
    suivant = max(ids.values(), default=0) + 1
    for n in noms:
        if n['cle'] not in ids:
            ids[n['cle']] = suivant
            suivant += 1
        n['id'] = ids[n['cle']]
    json.dump(dict(sorted(ids.items(), key=lambda kv: kv[1])), open(chemin_ids, 'w'), ensure_ascii=False, indent=0)
    if len({n['id'] for n in noms}) != len(noms):
        raise SystemExit('Identifiants en double : corriger manuel/ids.json')
    noms.sort(key=lambda n: n['id'])

    # ---- départements et régions
    ordre_regions = [r for r, _ in REGIONS]
    deps_codes = sorted(DEPARTEMENTS, key=lambda d: (ordre_regions.index(DEPARTEMENTS[d][1]), DEPARTEMENTS[d][0]))
    index_dep = {d: i for i, d in enumerate(deps_codes)}
    for g in retenues:
        if g['dep'] not in index_dep:
            d = contours.departement_de(g['xy'])
            notes['dep_corrige'].append((g['nom'], g['dep'], d))
            g['dep'] = d

    # ---- lignes du réseau ferré national
    noms_lignes = {}
    chemin_lignes = os.path.join(src, 'lignes.csv')
    if os.path.exists(chemin_lignes):
        sep = ';' if ';' in open(chemin_lignes, encoding='utf-8-sig').readline() else ','
        for r in lire_csv(chemin_lignes, sep):
            code = next((v for k, v in r.items() if k and k.strip().upper() == 'CODE_LIGNE'), None)
            lib = next((v for k, v in r.items() if k and k.strip().upper() in ('LIB_LIGNE', 'LIBELLE_LIGNE')), None)
            if lib is None:
                lib = next((v for v in r.values() if isinstance(v, str) and v.startswith('Ligne ')), None)
            if code and lib:
                noms_lignes[code.strip().zfill(6)] = lib.strip()
    sur_ligne = collections.defaultdict(dict)   # code ligne → indice du nom → plus petit pk
    for i, n in enumerate(noms):
        for g in n['gares']:
            g['lignes'] = set()
            for u in g['uics']:
                for p in rfn.get(u, []):
                    g['lignes'].add(p['ligne'])
                    pk = p['pk'] if p['pk'] is not None else 0
                    sur_ligne[p['ligne']][i] = min(pk, sur_ligne[p['ligne']].get(i, pk))
    lignes = []
    for code, membres in sur_ligne.items():
        if len(membres) < MIN_GARES_LIGNE:
            continue
        ordre = sorted(membres, key=lambda i: membres[i])
        regs = collections.Counter(DEPARTEMENTS[g['dep']][1] for i in membres for g in noms[i]['gares']
                                   if code in g['lignes'])
        region = sorted(regs.items(), key=lambda kv: (-kv[1], ordre_regions.index(kv[0])))[0][0]
        if code in noms_lignes:
            nom_l, officiel = noms_lignes[code], True
        else:
            nom_l, officiel = noms[ordre[0]]['nom'] + ' – ' + noms[ordre[-1]]['nom'], False
        # régions traversées, dans l'ordre des points kilométriques (titre de la quête : aucun nom de gare)
        traversees = []
        for i in ordre:
            for g in noms[i]['gares']:
                r = DEPARTEMENTS[g['dep']][1]
                if code in g['lignes'] and r not in traversees:
                    traversees.append(r)
        lignes.append({'code': code, 'nom': nom_l, 'officiel': officiel, 'membres': ordre, 'region': region,
                       'traversees': traversees})
    lignes.sort(key=lambda l: (ordre_regions.index(l['region']), -len(l['membres']), l['code']))
    index_ligne = {l['code']: k for k, l in enumerate(lignes)}
    compte_couleur = collections.Counter()
    for l in lignes:
        l['couleur'] = COULEURS_LIGNES[compte_couleur[l['region']] % len(COULEURS_LIGNES)]
        compte_couleur[l['region']] += 1

    # ---- familles (manuel/familles.json : noms des gares)
    cle_vers_id = {}
    for n in noms:
        for c in n['cles']:
            cle_vers_id.setdefault(c, n['id'])
    familles = []
    for fid, liste in familles_m.items():
        if fid.startswith('_'):
            continue
        ids_f = []
        for nom in liste:
            j = cle_vers_id.get(normaliser(nom))
            if j is None:
                notes['famille_inconnue'].append((fid, nom))
            elif j not in ids_f:
                ids_f.append(j)
        familles.append({'id': fid, 'g': ids_f})

    # ---- gares.json
    sortie_noms = []
    for n in noms:
        lieux, pl = [], []
        for g in n['gares']:
            lieux.append(entier(g['xy']) + [g['poids'], index_dep[g['dep']]])
            pl.append(sorted(index_ligne[c] for c in g['lignes'] if c in index_ligne))
        e = {'i': n['id'], 'n': n['nom'], 'k': sorted(n['cles']),
             'l': sorted(set(x for p in pl for x in p)), 'p': lieux}
        if len(lieux) > 1:
            e['pl'] = pl
        sortie_noms.append(e)
    id_par_indice = [n['id'] for n in noms]
    sortie_lignes = [{'id': l['code'], 'n': l['code'][:3] if l['code'].endswith('000') else l['code'],
                      'nl': l['nom'], 'o': 1 if l['officiel'] else 0, 'c': l['couleur'],
                      'r': ordre_regions.index(l['region']),
                      'rt': [ordre_regions.index(r) for r in l['traversees']],
                      'a': id_par_indice[l['membres'][0]], 'b': id_par_indice[l['membres'][-1]],
                      'g': [id_par_indice[i] for i in l['membres']]} for l in lignes]
    deps_sortie = []
    for d in deps_codes:
        membres = sorted({n['id'] for n in noms for g in n['gares'] if g['dep'] == d})
        b = contours.bbox_dep.get(d)
        deps_sortie.append({'c': d, 'n': DEPARTEMENTS[d][0], 'r': ordre_regions.index(DEPARTEMENTS[d][1]), 'g': membres,
                            'b': [int(round(v * ECHELLE)) for v in b] if b else None})
    regions_sortie = []
    for r, nom_r in REGIONS:
        membres = sorted({n['id'] for n in noms for g in n['gares'] if DEPARTEMENTS[g['dep']][1] == r})
        regions_sortie.append({'c': r, 'n': nom_r, 'g': membres})
    data = {'lignes': sortie_lignes, 'noms': sortie_noms, 'deps': deps_sortie, 'regions': regions_sortie,
            'familles': familles}
    os.makedirs(os.path.join(site, 'data'), exist_ok=True)
    json.dump(data, open(os.path.join(site, 'data', 'gares.json'), 'w'), ensure_ascii=False, separators=(',', ':'))

    # ---- fond de carte : départements (contours simplifiés), limites typées
    d = contours.brut
    metro = [k for k in d['d'] if not k.startswith('97')]
    utilises = sorted({i if i >= 0 else ~i for k in metro for ring in d['d'][k] for i in ring})
    type_arc = {}
    for k in metro:
        for t, lst in enumerate(d['l'][k]):
            for i in lst:
                j = i if i >= 0 else ~i
                type_arc[j] = max(t, type_arc.get(j, 0))
    nouvel = {j: k for k, j in enumerate(utilises)}
    arcs_sortie = []
    for j in utilises:
        pts = polyligne_entiere(contours.A[j], TOL_FOND)
        if len(pts) < 2:
            pts = [entier(contours.A[j][0]), entier(contours.A[j][-1])]
        arcs_sortie.append(deltas(pts))
    fond = {
        'a': arcs_sortie,
        'd': [{'c': k, 'r': [[nouvel[i] if i >= 0 else ~nouvel[~i] for i in ring] for ring in d['d'][k]]}
              for k in sorted(metro)],
        't': [type_arc.get(j, 0) for j in utilises],  # 0 : limite de départements, 1 : de régions, 2 : côte ou frontière
    }
    tous = [contours.bbox_dep[k] for k in metro]
    cadre = [min(b[0] for b in tous), min(b[1] for b in tous), max(b[2] for b in tous), max(b[3] for b in tous)]

    carte = {'echelle': ECHELLE, 'km': KM_PAR_UNITE, 'cadre': [int(round(v * ECHELLE)) for v in cadre],
             'fond': fond, 'traits': traits}
    json.dump(carte, open(os.path.join(site, 'data', 'carte.json'), 'w'), separators=(',', ':'))

    # ---- contours des communes : plus affichés (décision du 14 octobre 2026) ; ils ne servent qu'au calage et aux
    # vérifications. Ancien dossier data/communes/ retiré s'il reste d'une version précédente.
    ancien = os.path.join(site, 'data', 'communes')
    if os.path.isdir(ancien):
        shutil.rmtree(ancien)

    # ---- sql/noms.sql
    with open(os.path.join(site, 'sql', 'noms.sql'), 'w') as f:
        f.write('-- Référentiel des noms de gares, généré par outils/build.py. Ne pas modifier à la main.\n')
        f.write("-- Réimporter met à jour les noms existants et ajoute les nouveaux ; rien n'est supprimé.\n")
        f.write('-- À importer par l\'onglet « Importer » de phpMyAdmin (pas par copier-coller dans l\'onglet SQL).\n')
        vals = ["({}, '{}')".format(n['id'], n['nom'].replace('\\', '\\\\').replace("'", "''")) for n in noms]
        for i in range(0, len(vals), 200):
            f.write('INSERT INTO noms (id, nom) VALUES\n  ' + ',\n  '.join(vals[i:i + 200])
                    + '\nON DUPLICATE KEY UPDATE nom = VALUES(nom);\n')

    # ---- vérification : chaque gare dans sa commune
    for g in retenues:
        e = contours.ecart_commune(g['xy'], g['commune'])
        if e is None:
            notes['commune_absente'].append(g)
        elif e * KM_PAR_UNITE > 1:
            notes['hors_commune'].append((g, e * KM_PAR_UNITE))

    ecrire_rapport(os.path.join(site, 'manuel', 'rapport.md'), gares, retenues, noms, lignes, deps_sortie,
                   regions_sortie, familles, notes)
    tailles = {k: os.path.getsize(os.path.join(site, 'data', k)) for k in ('gares.json', 'carte.json')}
    print(f'{len(retenues)} gares, {len(noms)} noms, {len(lignes)} lignes ; tailles : {tailles}')


# --------------------------------------------------------------------------- rapport

def perimetre_retirees(gares):
    return [g['nom'] for g in gares if g.get('train') and not g['garde']]


def ecrire_rapport(chemin, gares, retenues, noms, lignes, deps, regions, familles, notes):
    L = []
    w = L.append
    nb_noms_sncf = sum(1 for g in gares if g['source'] == 'sncf')
    w('# SNCF en commun : rapport de construction des données\n')
    w('Écrit par `outils/build.py` à chaque construction. À relire après une mise à jour des sources.\n')
    w('## Comptes\n')
    w(f'- Fichier « Gares de voyageurs » : {nb_noms_sncf} gares.')
    w(f'- Gares du jeu : **{len(retenues)}**, sous **{len(noms)}** noms '
      f'({sum(1 for n in noms if len(n["gares"]) > 1)} noms portés par plusieurs gares).')
    w(f'- Lignes du réseau ferré national avec au moins {MIN_GARES_LIGNE} noms du jeu : **{len(lignes)}** '
      f'({sum(1 for l in lignes if l["officiel"])} avec leur nom officiel).')
    w(f'- Départements avec au moins une gare : {sum(1 for d in deps if d["g"])} ; '
      f'régions : {sum(1 for r in regions if r["g"])}.')
    w('')
    w('## Périmètre\n')
    w('Règle : une gare est gardée si au moins un train (TER, Intercités, TGV, OUIGO, ICE, Lyria, tram-train…) '
      's\'y arrête pendant la période du GTFS « Horaires SNCF ». Le GTFS ne contient ni le Transilien ni le RER : '
      'les gares desservies seulement par eux sortent. Exceptions tenues à la main : `manuel/perimetre.json`.\n')
    w(f'- Gares d\'Île-de-France écartées (pas de TER, Intercités ni TGV) : {len(notes["exclues_idf"])}.')
    w(f'- Gares hors Île-de-France desservies seulement par car : {len(notes["exclues_car"])}.')
    for g in sorted(notes['exclues_car'], key=lambda g: g['nom']):
        w(f'  - {g["nom"]} ({g["commune"]})')
    w(f'- Gares hors Île-de-France sans aucun service dans le GTFS : {len(notes["exclues_rien"])}.')
    for g in sorted(notes['exclues_rien'], key=lambda g: g['nom']):
        w(f'  - {g["nom"]} ({g["commune"]})')
    w(f'- Gardées parce qu\'elles sont en bout de ligne tracé (sans elles, la ligne dessinée finit dans le vide) : '
      f'{len(notes["bouts"])}.')
    for g in sorted(notes['bouts'], key=lambda g: g['nom']):
        w(f'  - {g["nom"]} ({g["commune"]}, {"car seulement" if g["car"] else "aucun service"} dans le GTFS)')
    w(f'- Sans train, au milieu d\'une ligne tracée, écartées : '
      + (', '.join(sorted(g['nom'] for g in notes['pas_bout'])) or 'aucune') + '.')
    w(f'- Sans train, loin des voies tracées, écartées : '
      + (', '.join(sorted(g['nom'] for g in notes['hors_voies'])) or 'aucune') + '.')
    if notes['ajoutees']:
        w(f'- Gardées à la main sans train dans le GTFS : {len(notes["ajoutees"])}.')
        for g in sorted(notes['ajoutees'], key=lambda g: g['nom']):
            w(f'  - {g["nom"]}')
    w(f'- Arrêts du GTFS desservis par un train mais absents du fichier SNCF, gardés comme gares : '
      f'{len(notes["gtfs_ajoutees"])}.')
    for g in sorted(notes['gtfs_ajoutees'], key=lambda g: g['nom']):
        w(f'  - {g["nom"]} (UIC {g["uics"][0]}, commune {g["commune"]}, {", ".join(sorted(g["prods"]))})')
    w(f'- Arrêts du GTFS hors de France, écartés : {len(notes["gtfs_etranger"])} '
      f'({", ".join(sorted(a["nom"] for a in notes["gtfs_etranger"] if a["uic"].startswith("87")))} '
      'et les gares étrangères).')
    w(f'- Arrêts du tram-train urbain de Mulhouse seulement, écartés : '
      f'{", ".join(sorted(a["nom"] for a in notes["gtfs_tramtrain"])) or "aucun"}.')
    if notes['retirees'] or perimetre_retirees(gares):
        w('- Écartées à la main (`manuel/perimetre.json`) : '
          + ', '.join(sorted(set(notes['retirees']) | set(perimetre_retirees(gares)))) + '.')
    if notes['manuel_inconnu']:
        w(f'- Noms de `manuel/perimetre.json` inconnus : {", ".join(notes["manuel_inconnu"])}.')
    w('')
    w('## Noms\n')
    w('Nom affiché : celui du fichier SNCF « Gares de voyageurs », sans ce qui est entre parenthèses. Sont aussi '
      'acceptés les noms du GTFS (noms des applis SNCF) et de la « Liste des gares » de SNCF Réseau, sauf les noms '
      'abrégés ou coupés, les noms d\'une autre gare et les noms revendiqués par plusieurs gares.\n')
    if notes['homonymes']:
        w('### Noms portés par plusieurs gares (un nom les valide toutes)\n')
        for n in notes['homonymes']:
            w(f'- {n["nom"]} : ' + ' ; '.join(f'{g["nom"]} ({g["commune"]})' for g in n['gares']))
        w('')
    w('### Autres noms officiels acceptés\n')
    for n in sorted(noms, key=lambda n: n['nom']):
        if n['sources']:
            w(f'- {n["nom"]} : ' + ' ; '.join(f'{a} ({", ".join(sorted(s))})' for a, s in sorted(n['sources'].items())))
    w('')
    w('### Noms écartés\n')
    w('Abrégés ou coupés :\n')
    for a, b, s in sorted(set(notes['coupes'])):
        w(f'- {a} : « {b} » ({s})')
    w('\nNom d\'une autre gare :\n')
    for a, b, s, c in sorted(set(notes['pris'])):
        w(f'- {a} : « {b} » ({s}) est le nom de {c}')
    w('\nRevendiqués par plusieurs gares :\n')
    for a, b, s, c in sorted(set((x[0], x[1], x[2], tuple(x[3])) for x in notes['partages'])):
        w(f'- {a} : « {b} » ({s}), aussi pour {", ".join(x for x in c if x != a)}')
    w('\nRefusés à la main (`manuel/noms.json`) :\n')
    for a, b, s in sorted(set(notes['refuses_manuel'])):
        w(f'- {a} : « {b} » ({s})')
    if notes['conflit_principal']:
        w('\nConflits entre noms affichés : ' + ', '.join(f'{a} ({c})' for a, c in notes['conflit_principal']))
    w('')
    w('## Lignes (quêtes)\n')
    officiels = sum(1 for l in lignes if l['officiel'])
    if officiels < len(lignes):
        w('Sans fichier `lignes.csv`, le nom d\'une ligne est fait de ses gares extrêmes (par point kilométrique).\n')
    for l in lignes:
        w(f'- {l["code"]} {l["nom"]} : {len(l["membres"])} noms')
    w('')
    w('## Familles\n')
    for f in familles:
        w(f'- {f["id"]} : {len(f["g"])} noms')
    for fid, nom in notes['famille_inconnue']:
        w(f'- {fid} : « {nom} » n\'est pas un nom du jeu')
    w('')
    w('## Voies dessinées\n')
    w('Seules les voies parcourues par des trains de voyageurs sont dessinées : pour chaque couple d\'arrêts '
      'consécutifs d\'une course du GTFS, le plus court chemin le long des sections exploitées du réseau ferré '
      'national entre les deux gares ; pour une gare gardée sans train, le chemin vers ses deux gares gardées les '
      'plus proches. Les voies de fret, de service et les antennes sans gare ne sont pas dessinées.\n')
    lg = notes['longueurs']
    w(f'- Voies dessinées : {lg["voie"]:.0f} km pris dans le fichier de formes, {lg["liste"]:.0f} km comblés par la '
      f'liste des gares (tracé passant par les points de la ligne : trous du fichier de formes), '
      f'{lg["raccord"]:.0f} km de raccords, {lg["corde"]:.0f} km tout droit en dernier recours.')
    if notes['cordes']:
        w('- Tout droit (aucune voie entre ces deux arrêts consécutifs) :')
        for a, b, km in sorted(notes['cordes'], key=lambda x: -x[2]):
            w(f'  - {a} – {b} : {km:.1f} km')
    w(f'- Voies ajoutées à la main (`manuel/voies.json`, tracé approximatif) : '
      + ('; '.join(notes['voies_manuelles']) or 'aucune') + '.')
    w(f'- Lignes exploitées de plus de 20 km, avec des gares de voyageurs dans la liste de SNCF Réseau, dessinées '
      f'sur moins de la moitié de leur longueur (sans train de voyageurs dans le GTFS, ou à vérifier) : '
      f'{len(notes["ligne_peu_dessinee"])}.')
    for code, km, d in sorted(notes['ligne_peu_dessinee']):
        w(f'  - {code} : {d:.0f} km dessinés sur {km:.0f}')
    w(f'- Extrémités du réseau dessiné vers une gare étrangère : {notes["frontieres"]}.')
    w(f'- Extrémités du réseau dessiné hors d\'une gare (à vérifier) : {len(notes["bout_dans_le_vide"])}.')
    for xy in notes['bout_dans_le_vide']:
        w(f'  - point ({xy[0]:.1f}, {xy[1]:.1f}) de la carte')
    w(f'- Gares gardées loin de toute voie et de la liste des gares : '
      + (', '.join(sorted(g['nom'] for g in notes['gare_sans_voie'])) or 'aucune') + '.')
    w(f'- Gares gardées sur aucune voie dessinée : '
      + (', '.join(sorted(g['nom'] for g in notes['gare_hors_reseau'])) or 'aucune') + '.')
    w(f'- Trajets entre arrêts consécutifs plus de 1,3 fois plus longs qu\'à vol d\'oiseau (à vérifier) : '
      f'{len(set(notes["trajet_long"]))}.')
    for a, b, r, km in sorted(set(notes['trajet_long']), key=lambda x: -x[2]):
        w(f'  - {a} – {b} : {km:.0f} km à vol d\'oiseau, chemin × {r:.2f}')
    w(f'- Couples d\'arrêts consécutifs non reliés : {len(set(notes["paire_non_reliee"]))}.')
    for a, b in sorted(set(notes['paire_non_reliee'])):
        w(f'  - {a} – {b}')
    w('')
    w('## Positions\n')
    w('Chaque gare est placée par sa position (Lambert-93 puis calage sur les contours) ; vérification : sa commune '
      '(code INSEE du fichier SNCF) doit la contenir.\n')
    w(f'- Codes de commune absents des contours (communes fusionnées depuis) : {len(notes["commune_absente"])} '
      f'({", ".join(sorted(g["nom"] + " " + g["commune"] for g in notes["commune_absente"]))}).')
    w('- Gares à plus de 1 km de leur commune :')
    for g, km in sorted(notes['hors_commune'], key=lambda x: -x[1]):
        w(f'  - {g["nom"]} ({g["commune"]}) : {km:.1f} km')
    for nom, avant, apres in notes['dep_corrige']:
        w(f'- {nom} : département {avant} remplacé par {apres} (position)')
    open(chemin, 'w').write('\n'.join(L) + '\n')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
