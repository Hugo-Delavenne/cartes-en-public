"""Donne leur forme aux communes rétablies depuis 2018 (défusions), absentes des contours IGN 2018.

Usage : python3 outils/defusion.py data <communes-du-departement.geojson> <code> [<code>…]

Le GeoJSON est celui de geo.api.gouv.fr, par exemple
  https://geo.api.gouv.fr/departements/85/communes?format=geojson&geometry=contour
Les codes sont ceux des communes rétablies du département (85165 85212 pour L'Oie et Sainte-Florence).

Méthode : la commune 2026 dont la forme 2018 contient les communes rétablies (Essarts-en-Bocage) est découpée
le long de leurs limites actuelles (lignes partagées entre ces communes dans le GeoJSON, projetées, simplifiées à la
tolérance du niveau, raccrochées au sommet le plus proche du contour 2018). Le contour 2018 garde ses arcs, coupés
aux points de raccord (les voisines les partagent toujours) : rien ne bouge autour. Modifie en place
data/formes/communes.json, data/formes/dep-XX.json, data/communes.json (position, surface) et data/voisins.json.
- Projection : celle de build_data.py (conique conforme de Lambert, puis mise à l'échelle de la carte) ; l'échelle
  et le décalage sont recalés par moindres carrés sur les centres des autres communes du département.
- Position : centre du contour (comme build_data.py faute de centre-ville GeoNames) ; la commune découpée garde la
  sienne si elle tombe encore dans sa forme.
- Surfaces : surfaces.py sur les contours du GeoJSON, ramenées au total 2018 de la commune découpée.
- Voisins : communes qui partagent un arc du niveau détaillé.
À relancer après build_data.py (qui repart des contours 2018).
"""
import collections
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import surfaces  # noqa: E402

DATA, GEOJSON, NEW = sys.argv[1], sys.argv[2], sys.argv[3:]

P1, P2, P0, L0 = map(math.radians, (44, 49, 46.5, 3))
N = math.log(math.cos(P1) / math.cos(P2)) / math.log(math.tan(math.pi/4 + P2/2) / math.tan(math.pi/4 + P1/2))
F = math.cos(P1) * math.tan(math.pi/4 + P1/2) ** N / N
RHO0 = F / math.tan(math.pi/4 + P0/2) ** N


def lcc(lon, lat):
    lo, la = math.radians(lon), math.radians(lat)
    rho = F / math.tan(math.pi/4 + la/2) ** N
    return rho * math.sin(N * (lo - L0)), -(RHO0 - rho * math.cos(N * (lo - L0)))


def decode(d):
    out = []
    for a in d['a']:
        x, y = a[0], a[1]
        pts = [(x, y)]
        for j in range(2, len(a), 2):
            x += a[j]
            y += a[j + 1]
            pts.append((x, y))
        out.append(pts)
    return out


def encode(pts):
    a = [pts[0][0], pts[0][1]]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        a += [x1 - x0, y1 - y0]
    return a


def loop_pts(loop, arcs):
    pts = []
    for r in loop:
        p = arcs[r] if r >= 0 else arcs[~r][::-1]
        pts += p[1:] if pts and pts[-1] == p[0] else p
    return pts[:-1] if pts[0] == pts[-1] else pts


def area_centroid(ring):
    a = cx = cy = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        c = x1 * y2 - x2 * y1
        a += c
        cx += (x1 + x2) * c
        cy += (y1 + y2) * c
    return a / 2, cx / (3 * a), cy / (3 * a)


def pip(x, y, ring):
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def in_loops(x, y, rings):           # règle pair-impair, comme le dessin
    return sum(pip(x, y, r) for r in rings) % 2 == 1


def dp(pts, tol):
    if len(pts) < 3:
        return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1
    L = math.hypot(dx, dy) or 1e-12
    best, bi = -1, 0
    for i in range(1, len(pts) - 1):
        dd = abs(dy * (pts[i][0] - x1) - dx * (pts[i][1] - y1)) / L
        if dd > best:
            best, bi = dd, i
    if best <= tol:
        return [pts[0], pts[-1]]
    return dp(pts[:bi + 1], tol)[:-1] + dp(pts[bi:], tol)


def crosses(p, q, r, s):
    def o(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    return o(p, q, r) * o(p, q, s) < 0 and o(r, s, p) * o(r, s, q) < 0


def rings_of(g):
    return [r for poly in ([g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']) for r in poly]


geo = {f['properties']['code']: f['geometry'] for f in json.load(open(GEOJSON, encoding='utf-8'))['features']}
dep = NEW[0][:2]
fine_path = f'{DATA}/formes/dep-{dep}.json'
coarse_path = f'{DATA}/formes/communes.json'
fine = json.load(open(fine_path, encoding='utf-8'))
coarse = json.load(open(coarse_path, encoding='utf-8'))
if any(c in fine['c'] for c in NEW):
    raise SystemExit('ces communes ont déjà une forme : rien à faire (relancer après build_data.py)')
TOL = {'fin': coarse.get('fine', {}).get('tol', 0.06), 'ensemble': 0.3}

# ---------------------------------------------------------------- recalage de la projection
farcs, fq = decode(fine), fine['q']
pairs = []
for c, g in geo.items():
    if c in NEW or c not in fine['c'] or len(fine['c'][c]) != 1 or len(rings_of(g)) != 1:
        continue
    _, mx, my = area_centroid([(x / fq, y / fq) for x, y in loop_pts(fine['c'][c][0], farcs)])
    _, gx, gy = area_centroid([lcc(*p) for p in rings_of(g)[0][:-1]])
    pairs.append((gx, gy, mx, my))
for _ in range(2):          # second passage sans les communes qui ont changé depuis 2018 (écart > 0,2)
    n = len(pairs)
    sx, sy = sum(p[0] for p in pairs) / n, sum(p[1] for p in pairs) / n
    mX, mY = sum(p[2] for p in pairs) / n, sum(p[3] for p in pairs) / n
    S = (sum((p[0] - sx) * (p[2] - mX) + (p[1] - sy) * (p[3] - mY) for p in pairs)
         / sum((p[0] - sx) ** 2 + (p[1] - sy) ** 2 for p in pairs))
    A, B = mX - S * sx, mY - S * sy
    res = [math.hypot(S * p[0] + A - p[2], S * p[1] + B - p[3]) for p in pairs]
    pairs = [p for p, e in zip(pairs, res) if e <= 0.2]
print(f'projection recalée sur {n} communes : écart moyen {sum(res) / n:.3f}, max {max(res):.3f} unité de carte',
      file=sys.stderr)


def proj(lon, lat):
    x, y = lcc(lon, lat)
    return S * x + A, S * y + B


# ---------------------------------------------------------------- commune 2018 à découper
def parent_of(code):
    _, cx, cy = area_centroid([proj(*p) for p in rings_of(geo[code])[0][:-1]])
    for c, lps in fine['c'].items():
        if c not in NEW and in_loops(cx * fq, cy * fq, [loop_pts(l, farcs) for l in lps]):
            return c
    raise SystemExit(f'{code} : aucune commune 2018 ne la contient')


OLD = {parent_of(c) for c in NEW}
assert len(OLD) == 1, OLD
OLD = OLD.pop()
T = [OLD] + NEW
assert OLD in geo, OLD
print('commune découpée :', OLD, '->', T, file=sys.stderr)

# ---------------------------------------------------------------- limites intérieures (GeoJSON)
segs = collections.defaultdict(set)
for c in T:
    for r in rings_of(geo[c]):
        for a, b in zip(r, r[1:]):
            a, b = tuple(a), tuple(b)
            if a != b:
                segs[(a, b) if a < b else (b, a)].add(c)
inner = [(s, tuple(sorted(cs))) for s, cs in segs.items() if len(cs) == 2]
adj = collections.defaultdict(list)
for (a, b), k in inner:
    adj[a].append((b, k))
    adj[b].append((a, k))
nodes = {v for v in adj if len(adj[v]) != 2 or adj[v][0][1] != adj[v][1][1]}
LINES = []                           # (paire, [sommets lon/lat]) ; coupées aux nœuds (bouts, jonctions)
used = set()
for v0 in nodes:
    for w, k in adj[v0]:
        if (v0, w) in used:
            continue
        line, prev, cur = [v0], v0, w
        used.add((v0, w))
        used.add((w, v0))
        line.append(cur)
        while cur not in nodes:
            nxt = [x for x, kk in adj[cur] if x != prev][0]
            used.add((cur, nxt))
            used.add((nxt, cur))
            prev, cur = cur, nxt
            line.append(cur)
        LINES.append((k, line))
assert len(used) == 2 * len(inner), 'boucle intérieure isolée (enclave) : non prévu'
ends = collections.Counter(p for _, L in LINES for p in (L[0], L[-1]))


def process(d, tol, label):
    q = d['q']
    arcs = decode(d)
    assert len(d['c'][OLD]) == 1, 'commune découpée en plusieurs morceaux : non prévu'
    ring = loop_pts(d['c'][OLD][0], arcs)
    new_lines = []
    for k, line in LINES:
        pts = [(round(x * q), round(y * q)) for x, y in dp([proj(*p) for p in line], tol)]
        for end in (0, 1):
            src = line[-1] if end else line[0]
            if ends[src] > 1:
                continue                                  # jonction entre lignes intérieures : gardée
            if end:
                pts = pts[::-1]
            orig = pts[0]
            while pts and not pip(pts[0][0] + .5e-3, pts[0][1] + .3e-3, ring):
                pts = pts[1:]
            V = min(ring, key=lambda v: (v[0] - orig[0]) ** 2 + (v[1] - orig[1]) ** 2)
            while len(pts) > 1 and math.hypot(pts[0][0] - V[0], pts[0][1] - V[1]) < tol * q:
                pts = pts[1:]
            pts = [V] + pts
            if end:
                pts = pts[::-1]
        for a, b in zip(pts, pts[1:]):
            for i in range(len(ring)):
                r, s = ring[i], ring[(i + 1) % len(ring)]
                if a not in (r, s) and b not in (r, s):
                    assert not crosses(a, b, r, s), (label, k, 'la limite croise le contour 2018')
        new_lines.append((k, pts))
    snaps = {p for k, L in new_lines for p, src in ((L[0], None), (L[-1], None)) if p in ring}

    def replace_refs(i, j):
        def rep(seq):
            out = []
            for r in seq:
                out += [i, j] if r == i else [~j, ~i] if r == ~i else [r]
            return out
        for key in ('c', 'd'):
            for code, lps in d[key].items():
                d[key][code] = [rep(lp) for lp in lps]
        for dd, ls in d['l'].items():
            d['l'][dd] = [[x for r in L for x in ([r, j] if r == i else [r])] for L in ls]

    for v in snaps:                                       # coupe les arcs du contour aux points de raccord
        for r in d['c'][OLD][0]:
            i = r if r >= 0 else ~r
            if v in arcs[i][1:-1]:
                k = arcs[i].index(v)
                arcs.append(arcs[i][k:])
                arcs[i] = arcs[i][:k + 1]
                replace_refs(i, len(arcs) - 1)
                break

    def start(r): return arcs[r][0] if r >= 0 else arcs[~r][-1]
    def end(r): return arcs[r][-1] if r >= 0 else arcs[~r][0]

    refs = d['c'][OLD][0]
    k0 = next(i for i, r in enumerate(refs) if start(r) in snaps)
    refs = refs[k0:] + refs[:k0]
    pieces = []
    for r in refs:
        if start(r) in snaps:
            pieces.append([])
        pieces[-1].append(r)
    gp = {c: [[(x * q, y * q) for x, y in (proj(*p) for p in r[:-1])] for r in rings_of(geo[c])] for c in T}

    def owner(pt):
        for c in T:
            if in_loops(pt[0], pt[1], gp[c]):
                return c
        return min(T, key=lambda c: min(math.hypot(v[0] - pt[0], v[1] - pt[1]) for r in gp[c] for v in r))

    owners = []
    for pc in pieces:
        pts = [p for r in pc for p in (arcs[r] if r >= 0 else arcs[~r][::-1])]
        owners.append(owner(pts[len(pts) // 2]))
    idx = []
    for k, L in new_lines:
        idx.append((k, len(arcs)))
        arcs.append(L)
    for c in T:
        edges = [pc for o, pc in zip(owners, pieces) if o == c] + [[i] for k, i in idx if c in k]
        loops = []
        while edges:
            loop = list(edges.pop(0))
            while end(loop[-1]) != start(loop[0]):
                e = end(loop[-1])
                for n_, ed in enumerate(edges):
                    if start(ed[0]) == e:
                        loop += ed
                        break
                    if end(ed[-1]) == e:
                        loop += [~r for r in reversed(ed)]
                        break
                else:
                    raise SystemExit(f'{label} {c} : contour impossible à fermer')
                edges.pop(n_)
            loops.append(loop)
        d['c'][c] = loops
    d['a'] = [encode(p) for p in arcs]
    print(f'{label} : {len(new_lines)} limites, {len(pieces)} morceaux du contour 2018 '
          f'({", ".join(owners)})', file=sys.stderr)
    return arcs


fa = process(fine, TOL['fin'], 'détail')
process(coarse, TOL['ensemble'], 'ensemble')
json.dump(fine, open(fine_path, 'w', encoding='utf-8'), separators=(',', ':'))
json.dump(coarse, open(coarse_path, 'w', encoding='utf-8'), separators=(',', ':'))

# ---------------------------------------------------------------- positions et surfaces
com_path = f'{DATA}/communes.json'
com = json.load(open(com_path, encoding='utf-8'))
rows = com['communes']
at = {r[0]: i for i, r in enumerate(rows)}
old_area = rows[at[OLD]][6]
ha = {c: surfaces.geometry_area_ha(geo[c]) for c in T}
k = old_area / sum(ha.values()) if old_area else 1
area = {c: round(ha[c] * k) for c in T}
if old_area:
    area[OLD] += old_area - sum(area.values())
for c in T:
    r = rows[at[c]]
    rings = [[(x / fq, y / fq) for x, y in loop_pts(lp, fa)] for lp in fine['c'][c]]
    if not (c == OLD and in_loops(r[4] / 10, r[5] / 10, rings)):
        big = max(rings, key=lambda rr: abs(area_centroid(rr)[0]))
        _, cx, cy = area_centroid(big)
        if not in_loops(cx, cy, rings):
            raise SystemExit(f'{c} : centre hors de la forme')
        r[4], r[5] = round(cx * 10), round(cy * 10)
    r[6] = area[c]
    print('commune', r, file=sys.stderr)
with open(com_path, 'w', encoding='utf-8') as f:
    json.dump(com, f, ensure_ascii=False, separators=(',', ':'))

# ---------------------------------------------------------------- voisins
vpath = f'{DATA}/voisins.json'
v = json.load(open(vpath, encoding='utf-8'))
nn = v['n']
parts = v['v'].split(';')
parts += [''] * (nn - len(parts))
graph = collections.defaultdict(set)
for i, p in enumerate(parts):
    for t in filter(None, p.split(',')):
        j = i + int(t, 36)
        graph[i].add(j)
        graph[j].add(i)
arc_owners = collections.defaultdict(set)
for code, lps in fine['c'].items():
    for lp in lps:
        for r in lp:
            arc_owners[r if r >= 0 else ~r].add(code)
for c in T:
    i = at[c]
    for j in graph.pop(i, ()):
        graph[j].discard(i)
for cs in arc_owners.values():
    for a in cs & set(T):
        for b in cs - {a}:
            if b in at:
                graph[at[a]].add(at[b])
                graph[at[b]].add(at[a])


def b36(x):
    s = ''
    while True:
        x, r = divmod(x, 36)
        s = '0123456789abcdefghijklmnopqrstuvwxyz'[r] + s
        if not x:
            return s


out = [','.join(b36(j - i) for j in sorted(graph[i]) if j > i) for i in range(nn)]
with open(vpath, 'w', encoding='utf-8') as f:
    json.dump({'n': nn, 'v': ';'.join(out).rstrip(';')}, f, separators=(',', ':'))
for c in T:
    print('voisins', c, sorted(rows[j][0] for j in graph[at[c]]), file=sys.stderr)
