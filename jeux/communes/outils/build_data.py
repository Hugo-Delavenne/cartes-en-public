"""Construit data/communes.json et data/carte.json pour le quiz.

Usage : python3 build_data.py <dossier_sortie> <decoupage-administratif/sources> <france-geojson> <cities.json>
(git clone https://github.com/etalab/decoupage-administratif, https://github.com/gregoiredavid/france-geojson
 et https://github.com/lutangar/cities.json)

Sources :
- COG 2026 + populations de référence (millésime 2023) : etalab/decoupage-administratif (sources/)
- Contours 2018 (IGN Admin Express, via gregoiredavid/france-geojson) pour le fond de carte et, à défaut,
  la position des communes ;
- centres-villes : GeoNames (villes de plus de 1 000 habitants, via lutangar/cities.json).
"""
import csv, json, math, sys, collections, os

DA = sys.argv[2] if len(sys.argv) > 2 else 'decoupage-administratif/sources'
FG = sys.argv[3] if len(sys.argv) > 3 else 'france-geojson'
GN = sys.argv[4] if len(sys.argv) > 4 else None
OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)

DROM = ['971', '972', '973', '974', '976']

def dep_of(code):
    return code[:3] if code.startswith('97') else code[:2]

# ---------------------------------------------------------------- COG 2026
communes = {}      # code -> dict
arm_parent = {}    # arrondissement municipal -> commune
with open(f'{DA}/communes.csv', encoding='utf-8') as f:
    for r in csv.DictReader(f):
        if r['TYPECOM'] == 'COM':
            communes[r['COM']] = {'code': r['COM'], 'nom': r['LIBELLE'], 'dep': r['DEP'], 'reg': r['REG']}
        elif r['TYPECOM'] == 'ARM':
            arm_parent[r['COM']] = r['COMPARENT']

regions = {}
with open(f'{DA}/regions.csv', encoding='utf-8') as f:
    for r in csv.DictReader(f):
        regions[r['REG']] = r['LIBELLE']
deps = {}
with open(f'{DA}/departements.csv', encoding='utf-8') as f:
    for r in csv.DictReader(f):
        deps[r['DEP']] = [r['LIBELLE'], r['REG']]

# ---------------------------------------------------------------- populations
pop = collections.Counter()
with open(f'{DA}/donnees_communes.csv', encoding='utf-8') as f:
    for r in csv.DictReader(f, delimiter=';'):
        code = r['COM']
        p = int(r['PMUN'].replace(' ', ''))
        code = arm_parent.get(code, code)   # arrondissements -> Paris / Lyon / Marseille
        pop[code] += p
with open(f'{DA}/donnees_communes_mayotte.csv', encoding='utf-8') as f:
    for r in csv.DictReader(f, delimiter=';'):
        pop[(r['DEP'][:2] if len(r['DEP']) == 3 else r['DEP']) + r['CODCOM']] += int(r['PMUN'].replace(' ', ''))

# mouvements postérieurs à la géographie des populations (1er janvier 2025)
moves_after_2025 = []
moves_all = []
with open(f'{DA}/mouvements-communes.csv', encoding='utf-8') as f:
    for r in csv.DictReader(f):
        moves_all.append(r)
        if r['DATE_EFF'] > '2025-01-01':
            moves_after_2025.append(r)
for r in moves_after_2025:
    if r['TYPECOM_AV'] == 'COM' and r['COM_AV'] != r['COM_AP'] and r['COM_AV'] in pop and r['COM_AV'] not in communes:
        print('pop transférée', r['COM_AV'], '->', r['COM_AP'], file=sys.stderr)
        pop[r['COM_AP']] += pop.pop(r['COM_AV'])

missing_pop = [c for c in communes if c not in pop]
print('communes sans population :', len(missing_pop), missing_pop[:20], file=sys.stderr)

# ---------------------------------------------------------------- projection
P1, P2, P0, L0 = map(math.radians, (44, 49, 46.5, 3))
N = math.log(math.cos(P1) / math.cos(P2)) / math.log(math.tan(math.pi/4 + P2/2) / math.tan(math.pi/4 + P1/2))
F = math.cos(P1) * math.tan(math.pi/4 + P1/2) ** N / N
RHO0 = F / math.tan(math.pi/4 + P0/2) ** N

def lcc(lon, lat):
    lo, la = math.radians(lon), math.radians(lat)
    rho = F / math.tan(math.pi/4 + la/2) ** N
    return rho * math.sin(N * (lo - L0)), -(RHO0 - rho * math.cos(N * (lo - L0)))

def eqr(lat0):
    k = math.cos(math.radians(lat0))
    return lambda lon, lat: (lon * k, -lat)

# ---------------------------------------------------------------- géométries
def rings_of(geom):
    if geom['type'] == 'Polygon':
        return [geom['coordinates']]
    return geom['coordinates']

deps_geo = json.load(open(f'{FG}/departements-avec-outre-mer.geojson', encoding='utf-8'))
regs_geo = json.load(open(f'{FG}/regions-avec-outre-mer.geojson', encoding='utf-8'))

raw_proj = {'metro': lcc}
LAT0 = {'971': 16.2, '972': 14.65, '973': 4.0, '974': -21.1, '976': -12.8}
for d in DROM:
    raw_proj[d] = eqr(LAT0[d])

def bbox_of(features, proj):
    b = [1e9, 1e9, -1e9, -1e9]
    for f in features:
        for poly in rings_of(f['geometry']):
            for x, y in (proj(*pt) for pt in poly[0]):
                b = [min(b[0], x), min(b[1], y), max(b[2], x), max(b[3], y)]
    return b

def group_of(code):
    d = dep_of(code)
    return d if d in DROM else 'metro'

# mise en page : métropole à droite, colonne d'encarts à gauche
W = 1000
INSET_W = 150
GAP = 14
metro_feats = [f for f in deps_geo['features'] if group_of(f['properties']['code']) == 'metro']
mb = bbox_of(metro_feats, lcc)
mw, mh = mb[2] - mb[0], mb[3] - mb[1]
box_w = W - INSET_W - GAP
scale_m = box_w / mw
H = round(mh * scale_m + 1)
frames = {'metro': (INSET_W + GAP, 0, box_w, H, scale_m, mb)}

inset_order = ['971', '972', '973', '974', '976']
ih = (H - GAP * (len(inset_order) - 1)) / len(inset_order)
insets = []
for i, d in enumerate(inset_order):
    feats = [f for f in deps_geo['features'] if f['properties']['code'] == d]
    b = bbox_of(feats, raw_proj[d])
    pad = 10
    bw, bh = b[2] - b[0], b[3] - b[1]
    s = min((INSET_W - 2 * pad) / bw, (ih - 2 * pad - 14) / bh)
    x0 = 0
    y0 = i * (ih + GAP)
    # centrer la forme dans la boîte (sous le libellé)
    ox = x0 + (INSET_W - bw * s) / 2
    oy = y0 + 14 + (ih - 14 - bh * s) / 2
    frames[d] = (ox, oy, None, None, s, b)
    insets.append({'dep': d, 'nom': deps[d][0], 'x': x0, 'y': round(y0, 1), 'w': INSET_W, 'h': round(ih, 1)})

def project(code_or_group, lon, lat):
    g = code_or_group if code_or_group in frames else group_of(code_or_group)
    ox, oy, _, _, s, b = frames[g]
    x, y = raw_proj[g](lon, lat)
    return ox + (x - b[0]) * s, oy + (y - b[1]) * s

# ---------------------------------------------------------------- simplification (Douglas-Peucker)
def dp(points, tol):
    if len(points) < 4:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = points[a]; bx, by = points[b]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy)
        best, idx = -1, -1
        for i in range(a + 1, b):
            px, py = points[i]
            if L == 0:
                dist = math.hypot(px - ax, py - ay)
            else:
                dist = abs(dy * px - dx * py + bx * ay - by * ax) / L
            if dist > best:
                best, idx = dist, i
        if best > tol:
            keep[idx] = True
            stack.append((a, idx)); stack.append((idx, b))
    return [p for p, k in zip(points, keep) if k]

def path_of(feature, group, tol=0.35):
    out = []
    for poly in rings_of(feature['geometry']):
        for ring in poly:
            pts = [project(group, *pt) for pt in ring]
            pts = dp(pts, tol)
            if len(pts) < 4:
                continue
            xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
            if max(xs) - min(xs) < 0.8 and max(ys) - min(ys) < 0.8:
                continue  # îlots invisibles
            out.append('M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in pts) + 'Z')
    return ''.join(out)

carte_deps = []
for f in deps_geo['features']:
    code = f['properties']['code']
    g = group_of(code)
    carte_deps.append({'code': code, 'd': path_of(f, g)})
carte_regs = []
for f in regs_geo['features']:
    code = f['properties']['code']
    # régions de métropole uniquement (en outre-mer région = département)
    if int(code) < 10:
        continue
    carte_regs.append({'code': code, 'd': path_of(f, 'metro')})

carte = {'viewBox': [0, 0, W, H], 'insets': insets, 'deps': carte_deps, 'regions': carte_regs,
         'metro': {'x': INSET_W + GAP, 'w': box_w}}
with open(f'{OUT}/carte.json', 'w', encoding='utf-8') as f:
    json.dump(carte, f, ensure_ascii=False, separators=(',', ':'))

# ---------------------------------------------------------------- traits pour l'export PDF
# Les contours des départements sont topologiques (une frontière commune a exactement les mêmes
# sommets des deux côtés). On classe chaque segment : contour du pays (un seul département),
# limite de région (deux départements de régions différentes) ou limite de département,
# puis on enchaîne les segments en lignes, simplifiées une par une (extrémités fixes, donc sans trous).
def build_print_lines(tol=0.25):
    owners = collections.defaultdict(list)
    for f in deps_geo['features']:
        code = f['properties']['code']
        for poly in rings_of(f['geometry']):
            for ring in poly:
                for a, b in zip(ring, ring[1:]):
                    a, b = tuple(a), tuple(b)
                    if a != b:
                        owners[(a, b) if a < b else (b, a)].append(code)

    def kind_of(own):
        if len(own) == 1:
            return 'outline'
        return 'regions' if deps[own[0]][1] != deps[own[1]][1] else 'deps'

    seg_kind = {k: kind_of(v) for k, v in owners.items()}
    adj = collections.defaultdict(list)
    for (a, b) in seg_kind:
        adj[a].append(b)
        adj[b].append(a)

    def key(a, b):
        return (a, b) if a < b else (b, a)

    def is_node(v):
        nb = adj[v]
        return len(nb) != 2 or seg_kind[key(v, nb[0])] != seg_kind[key(v, nb[1])]

    used = set()
    lines = {'outline': [], 'regions': [], 'deps': []}

    def walk(start, nxt):
        kind = seg_kind[key(start, nxt)]
        pts = [start]
        prev, cur = start, nxt
        used.add(key(start, nxt))
        while True:
            pts.append(cur)
            if is_node(cur) or cur == start:
                break
            step = [w for w in adj[cur] if w != prev and key(cur, w) not in used]
            if not step:
                break
            prev, cur = cur, step[0]
            used.add(key(prev, cur))
        return kind, pts

    def emit(kind, pts):
        group = group_of(owners[key(pts[0], pts[1])][0])
        xy = [project(group, lon, lat) for lon, lat in pts]
        xs = [p[0] for p in xy]; ys = [p[1] for p in xy]
        if kind == 'outline' and pts[0] == pts[-1] and max(xs) - min(xs) < 0.8 and max(ys) - min(ys) < 0.8:
            return  # îlots invisibles, comme sur la carte du site
        xy = dp(xy, tol)
        flat = []
        for x, y in xy:
            flat += [round(x * 10), round(y * 10)]
        lines[kind].append(flat)

    for v in list(adj):
        if is_node(v):
            for w in adj[v]:
                if key(v, w) not in used:
                    emit(*walk(v, w))
    for (a, b) in list(seg_kind):          # boucles fermées sans nœud (îles)
        if key(a, b) not in used:
            emit(*walk(a, b))
    return lines

print_lines = build_print_lines()
with open(f'{OUT}/carte-pdf.json', 'w', encoding='utf-8') as f:
    json.dump(dict(print_lines, viewBox=[0, 0, W, H], insets=insets), f, ensure_ascii=False, separators=(',', ':'))
print('traits PDF :', {k: (len(v), sum(len(l) // 2 for l in v)) for k, v in print_lines.items()}, file=sys.stderr)

# ---------------------------------------------------------------- positions des communes
def ring_area_centroid(ring):
    a = cx = cy = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        c = x1 * y2 - x2 * y1
        a += c; cx += (x1 + x2) * c; cy += (y1 + y2) * c
    if a == 0:
        return 0, ring[0][0], ring[0][1]
    return a / 2, cx / (3 * a), cy / (3 * a)

def point_in_ring(x, y, ring):
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside

def interior_point(geom):
    polys = rings_of(geom)
    best = max(polys, key=lambda p: abs(ring_area_centroid(p[0])[0]))
    outer = best[0]
    _, cx, cy = ring_area_centroid(outer)
    if point_in_ring(cx, cy, outer) and not any(point_in_ring(cx, cy, h) for h in best[1:]):
        return cx, cy
    # repli : milieu du plus long segment intérieur sur l'horizontale du centroïde
    xs = []
    for ring in best:
        for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
            if (y1 > cy) != (y2 > cy):
                xs.append((x2 - x1) * (cy - y1) / (y2 - y1) + x1)
    xs.sort()
    segs = [(xs[i], xs[i + 1]) for i in range(0, len(xs) - 1, 2)]
    a, b = max(segs, key=lambda s: s[1] - s[0])
    return (a + b) / 2, cy

com_geo = json.load(open(f'{FG}/communes-avec-outre-mer.geojson', encoding='utf-8'))
pos2018 = {}
for f in com_geo['features']:
    pos2018[f['properties']['code']] = interior_point(f['geometry'])

# remonter les mouvements pour les codes absents de 2018
preds = collections.defaultdict(set)
for r in moves_all:
    if r['DATE_EFF'] >= '2018-01-01' and r['COM_AV'] != r['COM_AP']:
        preds[r['COM_AP']].add(r['COM_AV'])

def find_pos(code, seen=None):
    if code in pos2018:
        return pos2018[code]
    seen = seen or set()
    seen.add(code)
    for p in sorted(preds.get(code, ())):
        if p not in seen:
            r = find_pos(p, seen)
            if r:
                return r
    return None

# ---------------------------------------------------------------- centres-villes (GeoNames)
# Le centroïde du contour peut tomber loin du bourg (Arles, Saint-Laurent-du-Maroni...).
# Quand GeoNames (villes de plus de 1 000 habitants, via lutangar/cities.json) connaît la commune,
# on prend son point, à condition qu'il soit dans le contour de la commune.
import re, unicodedata

def norm_name(s):
    s = s.lower().replace('œ', 'oe').replace('æ', 'ae')
    s = ''.join(ch for ch in unicodedata.normalize('NFD', s) if not unicodedata.combining(ch))
    s = re.sub(r'[^a-z0-9]+', ' ', s).strip()
    s = re.sub(r'\bste\b', 'sainte', s)
    return re.sub(r'\bst\b', 'saint', s)

def strip_article(s):
    return re.sub(r'^(le|la|les|l) ', '', s)

def in_geom(lon, lat, geom):
    for poly in rings_of(geom):
        if point_in_ring(lon, lat, poly[0]) and not any(point_in_ring(lon, lat, h) for h in poly[1:]):
            return True
    return False

def near_geom(lon, lat, geom, tol):
    """Vrai si un sommet du contour est à moins de tol degrés (bourg au bord d'un fleuve frontière)."""
    return any(abs(x - lon) < tol and abs(y - lat) < tol for poly in rings_of(geom) for ring in poly for x, y in ring)

geom2018 = {f['properties']['code']: f['geometry'] for f in com_geo['features']}
nom2018 = {f['properties']['code']: f['properties']['nom'] for f in com_geo['features']}

# communes 2018 -> commune 2026 qui les contient (fusions)
succ = collections.defaultdict(set)
for r in moves_all:
    if r['DATE_EFF'] >= '2018-01-01' and r['COM_AV'] != r['COM_AP']:
        succ[r['COM_AV']].add(r['COM_AP'])
deleguee_parent = {}
with open(f'{DA}/communes.csv', encoding='utf-8') as f:
    for r in csv.DictReader(f):
        if r['TYPECOM'] in ('COMD', 'COMA') and r['COMPARENT']:
            deleguee_parent[r['COM']] = r['COMPARENT']

def to2026(code, seen=()):
    if code in communes:
        return code
    if code in deleguee_parent:
        return deleguee_parent[code]
    for s in sorted(succ.get(code, ())):
        if s not in seen:
            r = to2026(s, seen + (code,))
            if r:
                return r
    return None

members = collections.defaultdict(list)
for code in geom2018:
    target = to2026(code)
    if target:
        members[target].append(code)

GN_COUNTRY = {'GP': '971', 'MQ': '972', 'GF': '973', 'RE': '974', 'YT': '976'}
gn_points = collections.defaultdict(list)
if GN:
    for x in json.load(open(GN, encoding='utf-8')):
        dep = x['admin2'] if x['country'] == 'FR' else GN_COUNTRY.get(x['country'])
        if not dep:
            continue
        n = norm_name(x['name'])
        pt = (float(x['lng']), float(x['lat']))
        gn_points[(n, dep)].append(pt)
        gn_points[(strip_article(n), dep)].append(pt)

# Bourgs de l'intérieur guyanais absents de GeoNames (coordonnées des articles Wikipédia), vérifiés eux aussi.
MANUAL_CENTERS = {
    '97356': (-52.3333, 3.1667),   # Camopi
    '97358': (-53.2833, 4.8167),   # Saint-Élie
    '97352': (-53.2000, 3.6167),   # Saül
    '97362': (-54.1444, 3.8031),   # Papaichton (au bord du Maroni, juste hors du contour simplifié)
    '97314': (-51.6667, 4.2167),   # Ouanary
    '97313': (-52.5000, 4.8833),   # Montsinéry-Tonnegrande
}

def town_center(code):
    info = communes[code]
    geoms = [geom2018[m] for m in members.get(code, [])]
    names = [norm_name(info['nom'])]
    if code in nom2018:
        names.append(norm_name(nom2018[code]))   # ancien nom du chef-lieu d'une commune nouvelle
    for n in names:
        for key in ((n, info['dep']), (strip_article(n), info['dep'])):
            for lon, lat in gn_points.get(key, ()):
                if any(in_geom(lon, lat, g) for g in geoms):
                    return (lon, lat), 'geonames'
    if code in MANUAL_CENTERS:
        lon, lat = MANUAL_CENTERS[code]
        if any(in_geom(lon, lat, g) or near_geom(lon, lat, g, 0.02) for g in geoms):
            return (lon, lat), 'manuel'
    return None, None

# surface (hectares) : somme des contours 2018 de la commune, sur l'ellipsoïde (outils/surfaces.py).
# Les communes rétablies depuis 2018 n'ont pas de contour à elles : surface inconnue (null).
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import surfaces  # noqa: E402

def area_ha(code):
    ms = members.get(code)
    return round(sum(surfaces.geometry_area_ha(geom2018[m]) for m in ms)) if ms else None

rows = []
missing_pos = []
sources = collections.Counter()
for c in sorted(communes):
    info = communes[c]
    p, src = town_center(c)
    if p is None:
        p, src = find_pos(c), 'contour'
    sources[src] += 1
    if p is None:
        missing_pos.append((c, info['nom']))
        continue
    x, y = project(c, *p)
    rows.append([c, info['nom'], info['dep'], pop.get(c, 0), round(x * 10), round(y * 10), area_ha(c)])
print('positions :', dict(sources), file=sys.stderr)
print('communes sans position :', len(missing_pos), missing_pos[:30], file=sys.stderr)

used_deps = sorted({r[2] for r in rows})
data = {
    'source': 'INSEE, COG 2026 et populations de référence 2023 (via etalab/decoupage-administratif) ; '
              'positions : centres-villes GeoNames (via lutangar/cities.json), sinon IGN Admin Express 2018 '
              '(via gregoiredavid/france-geojson) ; surfaces en hectares calculées sur ces contours',
    'regions': {k: v for k, v in regions.items() if any(deps[d][1] == k for d in used_deps)},
    'deps': {d: deps[d] for d in used_deps},
    'communes': rows,
}
with open(f'{OUT}/communes.json', 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, separators=(',', ':'))

total = sum(r[3] for r in rows)
print('communes :', len(rows), 'population totale :', total, file=sys.stderr)
print('viewBox', carte['viewBox'], file=sys.stderr)

# ---------------------------------------------------------------- formes des communes (carte « formes »)
import formes  # noqa: E402

formes.build(com_geo, to2026, communes, project, group_of, dp, OUT, lambda s: print(s, file=sys.stderr))

# ---------------------------------------------------------------- voisinage (surface continue du palmarès)
import voisins  # noqa: E402

voisins.build(com_geo, to2026, [r[0] for r in rows], lambda c: group_of(c) == 'metro',
              f'{OUT}/voisins.json', lambda s: print(s, file=sys.stderr))
