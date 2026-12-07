"""Communes du Japon : construit data/ (communes.json, carte.json, carte-pdf.json, formes/, voisins.json) et
sql/communes.sql à partir des sources officielles.

Usage : python3 build_data.py <codes.xlsx> <b01_01.xlsx> <N03-20260101.geojson> <dossier data/> <communes.sql>

Sources :
- codes.xlsx : « 都道府県コード及び市区町村コード » du ministère de l'Intérieur (総務省), mise à jour du 1er janvier
  2024 (https://www.soumu.go.jp/denshijiti/code.html) : codes, noms en kanji et en kana. Deuxième feuille : les
  arrondissements des villes désignées ;
- b01_01.xlsx : recensement de 2020 (令和２年国勢調査, 人口等基本集計, 第1-1表, e-Stat), population par commune ;
- N03-20260101.geojson : limites administratives au 1er janvier 2026 (国土数値情報 行政区域データ N03, ministère du
  Territoire, https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html), pleine précision.

Communes : les municipalités (市町村) et les 23 arrondissements spéciaux de Tokyo (特別区) ; les arrondissements des
villes désignées (行政区) sont fusionnés dans leur ville. Exclus : les six villages des Kouriles du Sud (administrées par
la Russie), Takeshima (administrée par la Corée du Sud), les îlots des Habomai (Russie) rattachés à Nemuro, et les
îles lointaines d'Ogasawara hors de son encart (Minamitorishima, Okinotorishima), dont la surface compte quand même.

Carte : projection conique conforme de Lambert pour la carte principale ; encarts « Okinawa · Amami » (Okinawa, les
îles Amami et Tokara de Kagoshima) en haut à gauche et « Ogasawara » en bas à droite, en équirectangulaire.
Formes : topologie des contours (une frontière commune a les mêmes sommets des deux côtés), arcs simplifiés une fois
chacun (Douglas-Peucker), comme pour Communes en commun (jeux/communes/outils/formes.py), avec deux niveaux : carte
entière et détail par préfecture. Les îlots trop petits pour être vus à un niveau y sont retirés.
"""
import collections
import json
import math
import os
import re
import sys
import unicodedata

import numpy as np
import openpyxl

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import romaji  # noqa: E402

CODES, RECENSEMENT, N03, OUT, SQL = sys.argv[1:6]
os.makedirs(f'{OUT}/formes', exist_ok=True)


def log(*a):
    print(*a, file=sys.stderr, flush=True)


# ---------------------------------------------------------------- préfectures et régions (romaji, en français)
PREFS = ['Hokkaidō', 'Aomori', 'Iwate', 'Miyagi', 'Akita', 'Yamagata', 'Fukushima', 'Ibaraki', 'Tochigi', 'Gunma',
         'Saitama', 'Chiba', 'Tōkyō', 'Kanagawa', 'Niigata', 'Toyama', 'Ishikawa', 'Fukui', 'Yamanashi', 'Nagano',
         'Gifu', 'Shizuoka', 'Aichi', 'Mie', 'Shiga', 'Kyōto', 'Ōsaka', 'Hyōgo', 'Nara', 'Wakayama', 'Tottori',
         'Shimane', 'Okayama', 'Hiroshima', 'Yamaguchi', 'Tokushima', 'Kagawa', 'Ehime', 'Kōchi', 'Fukuoka', 'Saga',
         'Nagasaki', 'Kumamoto', 'Ōita', 'Miyazaki', 'Kagoshima', 'Okinawa']
REGIONS = {'1': 'Hokkaidō', '2': 'Tōhoku', '3': 'Kantō', '4': 'Chūbu', '5': 'Kinki', '6': 'Chūgoku',
           '7': 'Shikoku', '8': 'Kyūshū-Okinawa'}


def region_of(pref):
    p = int(pref)
    for r, last in (('1', 1), ('2', 7), ('3', 14), ('4', 23), ('5', 30), ('6', 35), ('7', 39), ('8', 47)):
        if p <= last:
            return r


DEPS = {f'{i + 1:02d}': [n, region_of(f'{i + 1:02d}')] for i, n in enumerate(PREFS)}
KOURILES = {'01695', '01696', '01697', '01698', '01699', '01700'}

# ---------------------------------------------------------------- liste des communes (kanji, kana)
SUFFIXES = {'市': ['し'], '区': ['く'], '町': ['まち', 'ちょう'], '村': ['むら', 'そん']}
wb = openpyxl.load_workbook(CODES, read_only=True)
communes = {}                 # code (5 chiffres) -> fiche
for r in list(wb.worksheets[0].iter_rows(values_only=True))[1:]:
    if not r[2]:
        continue
    code = str(r[0]).zfill(6)[:5]
    if code in KOURILES:
        continue
    nom = unicodedata.normalize('NFKC', r[2])
    kana = romaji.hiragana(r[4])
    suf = next(s for s in SUFFIXES[nom[-1]] if kana.endswith(s))
    communes[code] = {'code': code, 'nom': nom, 'dep': code[:2], 'kana': kana[:-len(suf)], 'suf': suf, 'tige': nom[:-1]}
ward_city = {}                # arrondissement d'une ville désignée -> ville
city = None
for r in list(wb.worksheets[1].iter_rows(values_only=True))[1:]:
    if not r[2]:
        continue
    if r[2].endswith('市'):
        city = str(r[0]).zfill(6)[:5]
    else:
        ward_city[str(r[0]).zfill(6)[:5]] = city
by_name = {(c['dep'], c['nom']): code for code, c in communes.items()}
log('communes :', len(communes))

# ---------------------------------------------------------------- population (recensement 2020)
pop = {}
ws = openpyxl.load_workbook(RECENSEMENT, read_only=True).active
for r in ws.iter_rows(values_only=True):
    if r[0] in ('0', '1', '2', '3') and isinstance(r[7], (int, float)) and r[5]:
        pop[r[5]] = int(r[7])
missing = [c for c in communes if c not in pop]
if missing:
    log('communes sans population :', missing)
for c in communes:
    communes[c]['pop'] = pop.get(c, 0)
log('population :', sum(c['pop'] for c in communes.values()))

# ---------------------------------------------------------------- clés de saisie
def cle_kanji(s):
    """Normalisation des noms en kanji (comme normKanji dans assets/pays.js)."""
    s = unicodedata.normalize('NFKC', s).replace('ヶ', 'ケ').replace('ヵ', 'カ').replace('﨑', '崎').replace('髙', '高')
    return re.sub(r'\s', '', s)


for c in communes.values():
    c['alt'] = romaji.majuscule(romaji.hepburn(c['kana'])) + '-' + romaji.hepburn(c['suf'])   # Fuchū-shi
    c['cles'] = ['k:' + cle_kanji(c['tige']), 'r:' + romaji.lache(romaji.hepburn(c['kana']))]

# ---------------------------------------------------------------- projections et cadres
# carte principale : Lambert conique conforme, parallèles 33° et 43°, méridien 137°
P1, P2, P0, L0 = map(math.radians, (33, 43, 37.5, 137.5))
NN = math.log(math.cos(P1) / math.cos(P2)) / math.log(math.tan(math.pi / 4 + P2 / 2) / math.tan(math.pi / 4 + P1 / 2))
FF = math.cos(P1) * math.tan(math.pi / 4 + P1 / 2) ** NN / NN
RHO0 = FF / math.tan(math.pi / 4 + P0 / 2) ** NN


def lcc(lon, lat):
    lo, la = np.radians(lon), np.radians(lat)
    rho = FF / np.tan(np.pi / 4 + la / 2) ** NN
    return rho * np.sin(NN * (lo - L0)), -(RHO0 - rho * np.cos(NN * (lo - L0)))


def eqr(lat0):
    k = math.cos(math.radians(lat0))
    return lambda lon, lat: (np.radians(lon) * k, -np.radians(lat))


# Encarts : chaque groupe d'îles a le sien, serré autour de lui, pour qu'elles y soient grandes (plus grandes qu'à
# l'échelle de la carte principale) : [cadre, nom, préfecture, boîte (x, y, l, h) en unités de carte].
RAW = {'main': lcc, 'sakishima': eqr(24.5), 'senkaku': eqr(25.8), 'okinawa': eqr(26.5), 'amami': eqr(28),
       'tokara': eqr(29.5), 'daito': eqr(25.9), 'ogasawara': eqr(27.1), 'io': eqr(24.8)}
ENCARTS = [
    ('sakishima', 'Miyako · Yaeyama', '47', (0, 0, 404, 186)),
    ('okinawa', 'Okinawa', '47', (410, 0, 258, 236)),
    ('amami', 'Amami', '46', (0, 192, 226, 300)),
    ('tokara', 'Tokara', '46', (232, 192, 112, 180)),
    ('senkaku', 'Senkaku', '47', (350, 242, 100, 84)),
    ('daito', 'Daitō', '47', (232, 378, 112, 114)),
    ('ogasawara', 'Ogasawara', '13', (860, 622, 140, 300)),
    ('io', 'Iō', '13', (860, 928, 140, 156)),
]


def frame_of(code, lon, lat):
    """Cadre d'un point d'une commune (les morceaux d'une commune peuvent être dans deux encarts : Ogasawara)."""
    if code == '13421':
        return 'io' if lat < 25.6 else 'ogasawara'
    if code in ('47357', '47358'):
        return 'daito'
    if code == '47207' and lat > 25.5:
        return 'senkaku'
    if code[:2] == '47':
        return 'sakishima' if lon < 125.6 else 'okinawa'
    if code == '46304':
        return 'tokara'
    if code[:2] == '46' and lat < 29:
        return 'amami'
    return 'main'


def garder(code, lon, lat):
    """Morceaux de contour retirés (voir l'en-tête)."""
    if code == '32528' and lon.min() > 131.8 and lat.min() > 37.2:                # Takeshima
        return False
    if code == '01223' and lon.min() > 145.83:                                   # Habomai, Kaigarajima
        return False
    if code == '13421' and not (140.8 < lon.min() and lon.max() < 142.4 and lat.min() > 24.0):
        return False                                                             # Minamitorishima, Okinotorishima
    if code == '47358' and lat.max() < 25.5:
        return False                                                             # Okidaitōjima (îlot, loin au sud)
    if code == '47361' and lat.min() > 27.5:
        return False                                                             # Iōtorishima (îlot, loin au nord)
    if code == '13421' and lon.max() < 141.0:
        return False                                                             # Nishinoshima (îlot, loin à l'ouest)
    return True


# ---------------------------------------------------------------- surfaces sur l'ellipsoïde (vectorisé)
# Même méthode que jeux/communes/outils/surfaces.py : Lambert azimutale équivalente sur GRS80, centrée sur le
# polygone (J. P. Snyder, Map Projections — A Working Manual, USGS PP 1395, 1987, § 24).
A_ = 6378137.0
F_ = 1 / 298.257222101
E2 = F_ * (2 - F_)
E_ = math.sqrt(E2)


def _q(phi):
    s = np.sin(phi)
    return (1 - E2) * (s / (1 - E2 * s * s) - (1 / (2 * E_)) * np.log((1 - E_ * s) / (1 + E_ * s)))


QP = float(_q(np.array(math.pi / 2)))
RQ = A_ * math.sqrt(QP / 2)


def ring_area(lon, lat, lam0, b0, d):
    lam = np.radians(lon) - lam0
    b = np.arcsin(np.clip(_q(np.radians(lat)) / QP, -1, 1))
    sb0, cb0 = math.sin(b0), math.cos(b0)
    sb, cb, cl = np.sin(b), np.cos(b), np.cos(lam)
    k = RQ * np.sqrt(2 / (1 + sb0 * sb + cb0 * cb * cl))
    x = k * d * cb * np.sin(lam)
    y = (k / d) * (cb0 * sb - sb0 * cb * cl)
    return abs(float(np.dot(x, np.roll(y, -1)) - np.dot(np.roll(x, -1), y))) / 2


def polygon_area_m2(rings):
    lon, lat = rings[0]
    phi0, lam0 = math.radians(float(lat.mean())), math.radians(float(lon.mean()))
    b0 = math.asin(float(_q(np.array(phi0))) / QP)
    d = A_ * math.cos(phi0) / (math.sqrt(1 - E2 * math.sin(phi0) ** 2) * RQ * math.cos(b0))
    a = ring_area(lon, lat, lam0, b0, d)
    for lo, la in rings[1:]:
        a -= ring_area(lo, la, lam0, b0, d)
    return a


# ---------------------------------------------------------------- lecture des contours
QUANT = 10 ** 7
codes_list = sorted(communes)
cidx = {c: i for i, c in enumerate(codes_list)}
keys_parts, owner_parts, ring_len = [], [], []
area = collections.Counter()
cent = collections.defaultdict(lambda: [0.0, 0.0, 0.0])      # somme aire·lon, aire·lat, aire
biggest = {}                                                 # commune -> (aire, anneaux) des plus grands morceaux
ignores = collections.Counter()
retires = collections.Counter()
features = []
with open(N03, encoding='utf-8') as fh:
    for line in fh:
        line = line.strip().rstrip(',')
        if not line.startswith('{ "type": "Feature"'):
            continue
        f = json.loads(line)
        p = f['properties']
        code = p['N03_007']
        code = ward_city.get(code, code)
        if code not in communes and p['N03_005'] and p['N03_004']:
            # arrondissement absent de la liste de 2024 (Hamamatsu, réorganisé en 2024) : sa ville, par son nom
            code = by_name.get((code[:2], p['N03_004']), code)
        if code not in communes:
            ignores[(code, p['N03_004'])] += 1
            continue
        g = f['geometry']
        for poly in ([g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']):
            rings = [(np.array([q[0] for q in r]), np.array([q[1] for q in r])) for r in poly]
            lon, lat = rings[0]
            if not garder(code, lon, lat):
                retires[code] += 1
                continue
            a = polygon_area_m2(rings)
            area[code] += a
            cx, cy = float(lon.mean()), float(lat.mean())
            cent[code][0] += a * cx
            cent[code][1] += a * cy
            cent[code][2] += a
            lst = biggest.setdefault(code, [])
            lst.append((a, rings))
            lst.sort(key=lambda t: -t[0])
            del lst[6:]
            o = cidx[code]
            for lo, la in rings:
                k = (np.round(lo * QUANT).astype(np.int64) << 30) | np.round(la * QUANT).astype(np.int64)
                keys_parts.append(k)
                owner_parts.append(np.full(len(k), o, dtype=np.int32))
                ring_len.append(len(k))
log('ignorés (hors liste) :', dict(ignores))
log('morceaux retirés :', dict(retires))
sans_contour = [c for c in communes if c not in area]
if sans_contour:
    log('communes sans contour :', sans_contour)

# ---------------------------------------------------------------- topologie
K = np.concatenate(keys_parts)
OWN = np.concatenate(owner_parts)
del keys_parts, owner_parts
lens = np.array(ring_len)
ends = np.cumsum(lens)
log('sommets lus :', len(K))
uniq, V = np.unique(K, return_inverse=True)
VLON = (uniq >> 30).astype(np.float64) / QUANT
VLAT = (uniq & ((1 << 30) - 1)).astype(np.float64) / QUANT
del K, uniq
same_ring = np.ones(len(V) - 1, dtype=bool)
same_ring[ends[:-1] - 1] = False
a, b = V[:-1][same_ring], V[1:][same_ring]
o = OWN[:-1][same_ring]
del same_ring, OWN
m = a != b
a, b, o = a[m], b[m], o[m]
lo_, hi_ = np.minimum(a, b).astype(np.int64), np.maximum(a, b).astype(np.int64)
E = (lo_ << 32) | hi_
order = np.argsort(E, kind='stable')
E, o = E[order], o[order]
del a, b, lo_, hi_, order
first = np.ones(len(E), dtype=bool)
first[1:] = E[1:] != E[:-1]
starts = np.flatnonzero(first)
counts = np.diff(np.append(starts, len(E)))
o1 = o[starts]
last = o[starts + counts - 1]
EK = E[starts]
del E, o, first
internal = (counts >= 2) & (o1 == last)
shared = (counts >= 2) & (o1 != last)
EO1 = np.where(shared, np.minimum(o1, last), o1)
EO2 = np.where(shared, np.maximum(o1, last), -1)
keep = ~internal
EK, EO1, EO2 = EK[keep], EO1[keep], EO2[keep]
EA = (EK >> 32).astype(np.int64)
EB = (EK & 0xFFFFFFFF).astype(np.int64)
del EK, counts, o1, last, internal, shared, keep
NE = len(EA)
log('segments :', NE, 'sommets :', len(VLON))

# voisinage
pairs = np.unique(np.stack([EO1[EO2 >= 0], EO2[EO2 >= 0]], axis=1), axis=0)

# incidence : pour chaque sommet, ses segments
NV = len(VLON)
deg = np.bincount(EA, minlength=NV) + np.bincount(EB, minlength=NV)
inc_v = np.concatenate([EA, EB])
inc_e = np.concatenate([np.arange(NE), np.arange(NE)])
order = np.argsort(inc_v, kind='stable')
inc_e = inc_e[order]
off = np.zeros(NV + 1, dtype=np.int64)
off[1:] = np.cumsum(deg)
del inc_v, order
PAIR = EO1.astype(np.int64) * 100000 + (EO2 + 1)
# sommet « nœud » : degré différent de 2, ou ses deux segments n'ont pas les mêmes propriétaires
is_node = deg != 2
two = np.flatnonzero(deg == 2)
e0 = inc_e[off[two]]
e1 = inc_e[off[two] + 1]
is_node[two[PAIR[e0] != PAIR[e1]]] = True
del two, e0, e1

# arcs : on suit les segments d'un nœud à l'autre (listes Python, plus rapides ici que numpy élément par élément)
EAl, EBl, incl, offl, nodel = EA.tolist(), EB.tolist(), inc_e.tolist(), off.tolist(), is_node.tolist()
used = bytearray(NE)
arcs = []                     # (sommets, (propriétaire 1, propriétaire 2 ou -1))


def walk(e, start):
    pts = [start]
    cur = EBl[e] if EAl[e] == start else EAl[e]
    used[e] = 1
    pts.append(cur)
    while cur != start and not nodel[cur]:
        i0 = offl[cur]
        e2 = incl[i0] if incl[i0] != e else incl[i0 + 1]
        if used[e2]:
            break
        used[e2] = 1
        e = e2
        cur = EBl[e] if EAl[e] == cur else EAl[e]
        pts.append(cur)
    return pts


EO1l, EO2l = EO1.tolist(), EO2.tolist()
for v in np.flatnonzero(is_node).tolist():
    for i in range(offl[v], offl[v + 1]):
        e = incl[i]
        if not used[e]:
            arcs.append((walk(e, v), (EO1l[e], EO2l[e])))
for e in range(NE):
    if not used[e]:
        arcs.append((walk(e, EAl[e]), (EO1l[e], EO2l[e])))
del EAl, EBl, incl, offl, nodel, used
log('arcs :', len(arcs))

# ---------------------------------------------------------------- projection et mise en page
arc_frame = [frame_of(codes_list[own[0]], VLON[pts[0]], VLAT[pts[0]]) for pts, own in arcs]


def raw_xy(i):
    idx = np.array(arcs[i][0])
    return RAW[arc_frame[i]](VLON[idx], VLAT[idx])


raw = [None] * len(arcs)
bbox = {f: [math.inf, math.inf, -math.inf, -math.inf] for f in RAW}
for i in range(len(arcs)):
    x, y = raw_xy(i)
    raw[i] = (x, y)
    b = bbox[arc_frame[i]]
    b[0], b[1], b[2], b[3] = min(b[0], x.min()), min(b[1], y.min()), max(b[2], x.max()), max(b[3], y.max())

def RAW_KM(frame, sc):
    return 6371.0088 / sc


W = 1000
mb = bbox['main']
S_MAIN = W / (mb[2] - mb[0])
H = math.ceil((mb[3] - mb[1]) * S_MAIN) + 1
FR = {'main': (0.0, 0.0, S_MAIN, mb)}


def place(frame, box):
    """Cadre d'un encart : la forme centrée dans la boîte (x, y, l, h), sous son libellé."""
    bx, by, bw, bh = box
    b = bbox[frame]
    pad = 8
    s = min((bw - 2 * pad) / (b[2] - b[0]), (bh - 2 * pad - 16) / (b[3] - b[1]))
    ox = bx + (bw - (b[2] - b[0]) * s) / 2
    oy = by + 16 + (bh - 16 - (b[3] - b[1]) * s) / 2
    FR[frame] = (ox, oy, s, b)


def to_map(frame, x, y):
    ox, oy, s, b = FR[frame]
    return ox + (x - b[0]) * s, oy + (y - b[1]) * s


# encarts dans les coins vides de la carte principale : on vérifie qu'aucun sommet de la carte principale n'y tombe
main_pts = np.concatenate([np.stack(to_map('main', *raw[i]), axis=1) for i in range(len(arcs)) if arc_frame[i] == 'main'])


def free(box, margin=4):
    x, y, w, h = box
    inside = ((main_pts[:, 0] > x - margin) & (main_pts[:, 0] < x + w + margin)
              & (main_pts[:, 1] > y - margin) & (main_pts[:, 1] < y + h + margin))
    return int(inside.sum())


insets = []
for frame, nom, dep, box in ENCARTS:
    n = free(box)
    if n:
        x, y, w, h = box
        sel = main_pts[(main_pts[:, 0] > x - 4) & (main_pts[:, 0] < x + w + 4) & (main_pts[:, 1] > y - 4) & (main_pts[:, 1] < y + h + 4)]
        log(f'encart {nom} : {n} sommets de la carte principale dans sa boîte {box} : x {sel[:, 0].min():.0f}-{sel[:, 0].max():.0f}, '
            f'y {sel[:, 1].min():.0f}-{sel[:, 1].max():.0f}')
    place(frame, box)
    insets.append({'dep': dep, 'nom': nom, 'x': box[0], 'y': box[1], 'w': box[2], 'h': box[3]})
for frame, nom, dep, box in ENCARTS:
    ox, oy, sc, b = FR[frame]
    log(f'encart {nom} : {RAW_KM(frame, sc):.2f} km par unité')

XY = [None] * len(arcs)
for i in range(len(arcs)):
    x, y = to_map(arc_frame[i], *raw[i])
    XY[i] = np.stack([x, y], axis=1)
del raw, main_pts


def project_point(code, lon, lat):
    f = frame_of(code, lon, lat)
    x, y = RAW[f](np.array([lon]), np.array([lat]))
    X, Y = to_map(f, x, y)
    return float(X[0]), float(Y[0])


# kilomètres par unité de carte (carte principale) : facteur d'échelle de la projection à 37,5° (milieu du pays)
phi = math.radians(37.5)
k = NN * (FF / math.tan(math.pi / 4 + phi / 2) ** NN) / math.cos(phi)
KM_PAR_UNITE = 6371.0088 * k / S_MAIN
log(f'échelle : {KM_PAR_UNITE:.4f} km par unité ; carte {W} × {H}')

# ---------------------------------------------------------------- Douglas-Peucker (vectorisé)
def dp_idx(pts, tol):
    n = len(pts)
    if n < 3:
        return np.arange(n)
    keep = np.zeros(n, dtype=bool)
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        seg = pts[i + 1:j]
        ax, ay = pts[i]
        bx, by = pts[j]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy)
        if L == 0:
            d = np.hypot(seg[:, 0] - ax, seg[:, 1] - ay)
        else:
            d = np.abs(dy * seg[:, 0] - dx * seg[:, 1] + bx * ay - by * ax) / L
        m = int(np.argmax(d))
        if d[m] > tol:
            keep[i + 1 + m] = True
            stack.append((i, i + 1 + m))
            stack.append((i + 1 + m, j))
    return np.flatnonzero(keep)


def simplify(i, tol):
    xy = XY[i]
    if len(xy) <= 2:
        return xy
    s = xy[dp_idx(xy, tol)]
    if arcs[i][0][0] == arcs[i][0][-1] and len(s) < 4:      # petite boucle : garder un vrai polygone
        n = len(xy) - 1
        s = xy[[0, n // 3, (2 * n) // 3, n]] if n >= 3 else xy
    return s


# ---------------------------------------------------------------- boucles des communes, préfectures, régions
by_code = collections.defaultdict(list)
for i, (pts, own) in enumerate(arcs):
    by_code[own[0]].append(i)
    if own[1] >= 0:
        by_code[own[1]].append(i)
broken = 0


def chain(idxs):
    global broken
    endpts = collections.defaultdict(list)
    for i in idxs:
        pts = arcs[i][0]
        endpts[pts[0]].append(i)
        endpts[pts[-1]].append(i)
    unused = set(idxs)
    loops = []
    for i in idxs:
        if i not in unused:
            continue
        unused.discard(i)
        pts = arcs[i][0]
        loop = [i]
        start, cur = pts[0], pts[-1]
        while cur != start:
            nxt = next((j for j in endpts[cur] if j in unused), None)
            if nxt is None:
                broken += 1
                break
            unused.discard(nxt)
            p2 = arcs[nxt][0]
            if p2[0] == cur:
                loop.append(nxt)
                cur = p2[-1]
            else:
                loop.append(~nxt)
                cur = p2[0]
        loops.append(loop)
    return loops


loops_of = {codes_list[c]: chain(idxs) for c, idxs in by_code.items()}
dep_of = [communes[c]['dep'] for c in codes_list]
reg_of = [DEPS[d][1] for d in dep_of]
dep_arcs = collections.defaultdict(set)
dep_edge = collections.defaultdict(list)
reg_edge = collections.defaultdict(list)
arc_kind = {}
for i, (pts, own) in enumerate(arcs):
    ds = [dep_of[c] for c in own if c >= 0]
    rs = [reg_of[c] for c in own if c >= 0]
    for d in set(ds):
        dep_arcs[d].add(i)
        if ds.count(d) == 1:
            dep_edge[d].append(i)
    for r in set(rs):
        if rs.count(r) == 1:
            reg_edge[r].append(i)
    if own[1] < 0:
        arc_kind[i] = 2
    elif rs[0] != rs[1]:
        arc_kind[i] = 1
    elif ds[0] != ds[1]:
        arc_kind[i] = 0
dep_loops = {d: chain(sorted(v)) for d, v in dep_edge.items()}
reg_loops = {r: chain(sorted(v)) for r, v in reg_edge.items()}
if broken:
    log('boucles non fermées :', broken)


# ---------------------------------------------------------------- niveaux de détail
def loop_pts(loop, get):
    pts = []
    for r in loop:
        a = get(r if r >= 0 else ~r)
        seq = a if r >= 0 else a[::-1]
        pts.append(seq if not pts else seq[1:])
    return np.concatenate(pts)


def area_of(pts):
    x, y = pts[:, 0], pts[:, 1]
    return abs(float(np.dot(x, np.roll(y, -1)) - np.dot(np.roll(x, -1), y))) / 2


def islet(i, size):
    """Arc fermé d'une seule commune (île, îlot) plus petit que size dans les deux sens : retiré à ce niveau."""
    pts, own = arcs[i]
    if pts[0] != pts[-1] or own[1] >= 0:
        return False
    xy = XY[i]
    return (xy[:, 0].max() - xy[:, 0].min()) < size and (xy[:, 1].max() - xy[:, 1].min()) < size


def level(tol, codes, drop):
    """Arcs simplifiés de ces communes (îlots trop petits retirés), comme formes.py : on affine les arcs des
    communes dont l'aire change de plus de 30 %."""
    dropped = set()
    loops = {}
    for c in codes:
        ls = loops_of.get(c, [])
        kept = [l for l in ls if not (len(l) == 1 and islet(l[0] if l[0] >= 0 else ~l[0], drop))]
        if not kept and ls:                                  # commune faite d'îlots : on garde le plus grand
            kept = [max(ls, key=lambda l: area_of(loop_pts(l, lambda i: XY[i])))]
        for l in ls:
            if l not in kept and len(l) == 1:
                dropped.add(l[0] if l[0] >= 0 else ~l[0])
        loops[c] = kept
    need = sorted({(r if r >= 0 else ~r) for c in codes for l in loops[c] for r in l})
    tols = {i: tol for i in need}
    simp = {i: simplify(i, tol) for i in need}
    for _ in range(4):
        badc = []
        for c in codes:
            if not loops[c]:
                continue
            a0 = sum(area_of(loop_pts(l, lambda i: XY[i])) for l in loops[c])
            a1 = sum(area_of(loop_pts(l, lambda i: simp[i])) for l in loops[c])
            if a0 > 0 and not (0.7 * a0 <= a1 <= 1.3 * a0):
                badc.append(c)
        if not badc:
            break
        for c in badc:
            for l in loops[c]:
                for r in l:
                    i = r if r >= 0 else ~r
                    tols[i] /= 4
                    simp[i] = simplify(i, tols[i])
    return need, simp, loops, dropped


def encode(need, simp, loops, codes, q, dep_list, dropped):
    index = {}
    out_arcs = []
    for i in need:
        flat, px, py = [], None, None
        for x, y in simp[i]:
            qx, qy = int(round(x * q)), int(round(y * q))
            if px is None:
                flat += [qx, qy]
            elif (qx, qy) != (px, py):
                flat += [qx - px, qy - py]
            px, py = qx, qy
        if len(flat) == 2:
            flat += [0, 0]
        index[i] = len(out_arcs)
        out_arcs.append(flat)

    def ref(ls):
        return [[index[r] if r >= 0 else ~index[~r] for r in l] for l in ls
                if all((r if r >= 0 else ~r) in index for r in l)]

    out_c = {c: ref(loops[c]) for c in codes if loops.get(c)}
    out_d, out_l = {}, {}
    for d in dep_list:
        out_d[d] = ref(dep_loops.get(d, []))
        kinds = [[], [], []]
        for i in sorted(dep_arcs[d]):
            if i in arc_kind and i in index:
                kinds[arc_kind[i]].append(index[i])
        out_l[d] = kinds
    return {'q': q, 'a': out_arcs, 'c': out_c, 'd': out_d, 'l': out_l}


def frame_bboxes(codes, loops):
    """Emprise d'une préfecture, une par cadre (Tōkyō et Kagoshima ont des communes dans un encart)."""
    bb = {}
    for c in codes:
        for l in loops.get(c, []):
            for r in l:
                i = r if r >= 0 else ~r
                f = arc_frame[i]
                b = bb.setdefault(f, [math.inf, math.inf, -math.inf, -math.inf])
                xy = XY[i]
                b[0], b[1] = min(b[0], xy[:, 0].min()), min(b[1], xy[:, 1].min())
                b[2], b[3] = max(b[2], xy[:, 0].max()), max(b[3], xy[:, 1].max())
    out = [[round(float(v), 1) for v in b] for b in bb.values()]
    return out[0] if len(out) == 1 else out


COARSE_TOL, COARSE_Q, COARSE_DROP = 0.3, 10, 1.0
FINE_TOL, FINE_Q, FINE_DROP = 0.06, 40, 0.15
all_codes = [c for c in codes_list if loops_of.get(c)]
deps = collections.defaultdict(list)
for c in all_codes:
    deps[communes[c]['dep']].append(c)
need, simp, loops, dropped = level(COARSE_TOL, all_codes, COARSE_DROP)
coarse = encode(need, simp, loops, all_codes, COARSE_Q, sorted(deps), dropped)
coarse['deps'] = {d: frame_bboxes(cs, loops) for d, cs in sorted(deps.items())}
coarse['fine'] = {'tol': FINE_TOL}
with open(f'{OUT}/formes/communes.json', 'w', encoding='utf-8') as f:
    json.dump(coarse, f, separators=(',', ':'))
coarse_simp, coarse_loops = simp, loops
sizes = {}
for d, cs in sorted(deps.items()):
    n2, s2, l2, dr2 = level(FINE_TOL, cs, FINE_DROP)
    fine = encode(n2, s2, l2, cs, FINE_Q, [d], dr2)
    path = f'{OUT}/formes/dep-{d}.json'
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(fine, f, separators=(',', ':'))
    sizes[d] = os.path.getsize(path)
log(f'formes : carte entière {os.path.getsize(OUT + "/formes/communes.json") / 1e6:.2f} Mo '
    f'({sum(len(a) // 2 for a in coarse["a"])} sommets) ; détail {sum(sizes.values()) / 1e6:.1f} Mo en {len(sizes)} '
    f'fichiers (le plus gros {max(sizes.values()) / 1e6:.2f} Mo, {max(sizes, key=sizes.get)})')

# ---------------------------------------------------------------- carte.json et carte-pdf.json (sans les formes)
def svg_path(ls):
    out = []
    for l in ls:
        if not all((r if r >= 0 else ~r) in coarse_simp for r in l):
            continue
        pts = loop_pts(l, lambda i: coarse_simp[i])
        if len(pts) < 4:
            continue
        out.append('M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in pts) + 'Z')
    return ''.join(out)


carte = {'viewBox': [0, 0, W, H], 'insets': insets,
         'deps': [{'code': d, 'd': svg_path(dep_loops.get(d, []))} for d in sorted(deps)],
         'regions': [{'code': r, 'd': svg_path(reg_loops.get(r, []))} for r in sorted(reg_loops)],
         'metro': {'x': 0, 'w': W}}
# barre d'échelle : en bas, au sud de Shikoku (océan), plutôt qu'au coin sud-ouest (îles d'Osumi)
carte['metro']['x'] = round(float(to_map('main', *lcc(np.array([132.6]), np.array([31.0])))[0][0]), 1)
with open(f'{OUT}/carte.json', 'w', encoding='utf-8') as f:
    json.dump(carte, f, ensure_ascii=False, separators=(',', ':'))
pdf = {'deps': [], 'regions': [], 'outline': [], 'viewBox': [0, 0, W, H], 'insets': insets}
for i, kind in arc_kind.items():
    if i not in coarse_simp:
        continue
    flat = []
    for x, y in coarse_simp[i]:
        flat += [int(round(x * 10)), int(round(y * 10))]
    pdf[['deps', 'regions', 'outline'][kind]].append(flat)
with open(f'{OUT}/carte-pdf.json', 'w', encoding='utf-8') as f:
    json.dump(pdf, f, separators=(',', ':'))

# ---------------------------------------------------------------- positions, communes.json, voisins.json


def point_in(x, y, lon, lat):
    lj, laj = np.roll(lon, 1), np.roll(lat, 1)
    with np.errstate(divide='ignore', invalid='ignore'):
        c = ((lat > y) != (laj > y)) & (x < (lj - lon) * (y - lat) / (laj - lat) + lon)
    return bool(np.count_nonzero(c) % 2)


def in_poly(x, y, rings):
    return point_in(x, y, *rings[0]) and not any(point_in(x, y, *h) for h in rings[1:])


def interior(rings):
    lon, lat = rings[0]
    cx, cy = float(lon.mean()), float(lat.mean())
    if in_poly(cx, cy, rings):
        return cx, cy
    xs = []
    for lo, la in rings:
        a0, a1, b0, b1 = lo[:-1], lo[1:], la[:-1], la[1:]
        m2 = (b0 > cy) != (b1 > cy)
        xs += (a0[m2] + (a1[m2] - a0[m2]) * (cy - b0[m2]) / (b1[m2] - b0[m2])).tolist()
    xs.sort()
    segs = [(xs[i], xs[i + 1]) for i in range(0, len(xs) - 1, 2)]
    a2, b2 = max(segs, key=lambda s: s[1] - s[0])
    return (a2 + b2) / 2, cy


def position(code):
    sx, sy, sa = cent[code]
    if sa > 0:
        x, y = sx / sa, sy / sa
        if any(in_poly(x, y, r) for _, r in biggest[code]):
            return x, y
    return interior(biggest[code][0][1])


rows = []
for c in all_codes:
    info = communes[c]
    lon, lat = position(c)
    x, y = project_point(c, lon, lat)
    rows.append([c, info['nom'], info['dep'], info['pop'], round(x * 10), round(y * 10), round(area[c] / 1e4),
                 info['alt'], info['cles']])
data = {
    'source': 'Ministère de l\'Intérieur (総務省), codes des collectivités au 1er janvier 2024 ; recensement de 2020 '
              '(令和２年国勢調査) ; ministère du Territoire, limites administratives N03 au 1er janvier 2026 ; '
              'surfaces en hectares calculées sur ces contours',
    'regions': REGIONS,
    'deps': {d: DEPS[d] for d in sorted(deps)},
    'communes': rows,
}
with open(f'{OUT}/communes.json', 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
log('communes écrites :', len(rows), 'population', sum(r[3] for r in rows), 'surface km²', round(sum(r[6] for r in rows) / 100))

order_idx = {c: i for i, c in enumerate(all_codes)}
adj = collections.defaultdict(list)
for p, q in pairs.tolist():
    i, j = order_idx[codes_list[p]], order_idx[codes_list[q]]
    if i > j:
        i, j = j, i
    adj[i].append(j)


def b36(n):
    digits = '0123456789abcdefghijklmnopqrstuvwxyz'
    s = ''
    while True:
        n, r = divmod(n, 36)
        s = digits[r] + s
        if not n:
            return s


parts = [','.join(b36(j - i) for j in sorted(set(adj[i]))) for i in range(len(all_codes))]
with open(f'{OUT}/voisins.json', 'w', encoding='utf-8') as f:
    json.dump({'n': len(all_codes), 'v': ';'.join(parts).rstrip(';')}, f, separators=(',', ':'))
log('voisins :', len(pairs), 'paires')

# ---------------------------------------------------------------- SQL du référentiel


def sq(s):
    return "'" + str(s).replace("\\", "\\\\").replace("'", "''") + "'"


with open(SQL, 'w', encoding='utf-8') as f:
    f.write('-- Communes du Japon : référentiel (généré par outils/build_data.py). Base sélectionnée, après setup.sql.\n')
    f.write('SET NAMES utf8mb4;\n')
    for k2 in range(0, len(rows), 500):
        vals = ',\n'.join(f'({sq(r[0])},{sq(r[1])},{sq(r[2])},{int(r[3])},{sq(" ".join(r[8]))})' for r in rows[k2:k2 + 500])
        f.write(f'INSERT INTO communes (code, nom, dep, pop, cles) VALUES\n{vals};\n')
log('SQL :', SQL)
