"""Topologie simplifiée des communes, pour la carte « formes ».

Les contours IGN de 2018 sont topologiques : une frontière commune a les mêmes sommets des deux côtés.
On en tire des arcs (morceaux de frontière entre deux mêmes communes, ou côte/frontière du pays),
simplifiés une seule fois chacun : deux communes voisines gardent exactement la même frontière,
donc une zone entièrement trouvée se remplit sans trou.

Sorties (dans <sortie>/formes/) :
  communes.json      niveau « carte entière » : tous les arcs, toutes les communes
  dep-XX.json        niveau détaillé d'un département, chargé seulement quand on zoome dessus
Format : {"q": facteur de quantification, "a": arcs, "c": {code: [boucles]}, ...}
  un arc = [x0, y0, dx1, dy1, ...] en unités de carte × q (deltas entiers) ;
  une boucle = liste d'arcs, ~i (= -i-1) pour un arc parcouru à l'envers.
Les boucles se remplissent en règle pair-impair (les enclaves forment des trous).
"""
import collections
import json
import math
import os


def build(com_geo, to2026, communes, project, group_of, dp, out_dir, log,
          coarse_tol=0.3, coarse_q=10, fine_tol=0.06, fine_q=40):
    # ---------------------------------------------------------------- sommets et segments
    vid = {}
    lon, lat = [], []

    def vertex(pt):
        k = (pt[0], pt[1])
        i = vid.get(k)
        if i is None:
            i = len(lon)
            vid[k] = i
            lon.append(pt[0])
            lat.append(pt[1])
        return i

    seg = {}
    no_shape = set(communes)
    for f in com_geo['features']:
        code = to2026(f['properties']['code'])
        if not code:
            continue
        no_shape.discard(code)
        g = f['geometry']
        polys = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
        for poly in polys:
            for ring in poly:
                prev = vertex(ring[0])
                for pt in ring[1:]:
                    cur = vertex(pt)
                    if cur != prev:
                        k = (prev << 32 | cur) if prev < cur else (cur << 32 | prev)
                        seg.setdefault(k, []).append(code)
                    prev = cur

    owners = {}
    for k, lst in seg.items():
        if len(lst) == 2 and lst[0] == lst[1]:
            continue                      # frontière intérieure d'une commune fusionnée depuis 2018
        owners[k] = tuple(sorted(set(lst)))
    del seg

    adj = collections.defaultdict(list)
    for k in owners:
        a, b = k >> 32, k & 0xFFFFFFFF
        adj[a].append(b)
        adj[b].append(a)

    def key(a, b):
        return (a << 32 | b) if a < b else (b << 32 | a)

    def is_node(u):
        nb = adj[u]
        return len(nb) != 2 or owners[key(u, nb[0])] != owners[key(u, nb[1])]

    # ---------------------------------------------------------------- arcs
    used = set()
    arcs = []                             # (sommets, propriétaires)

    def walk(start, nxt):
        own = owners[key(start, nxt)]
        pts = [start]
        prev, cur = start, nxt
        used.add(key(start, nxt))
        while True:
            pts.append(cur)
            if cur == start or is_node(cur):
                break
            nb = adj[cur]
            w = nb[0] if nb[1] == prev else nb[1]
            k2 = key(cur, w)
            if k2 in used:
                break
            used.add(k2)
            prev, cur = cur, w
        return pts, own

    for u in list(adj):
        if is_node(u):
            for w in adj[u]:
                if key(u, w) not in used:
                    arcs.append(walk(u, w))
    for k in owners:
        if k not in used:
            arcs.append(walk(k >> 32, k & 0xFFFFFFFF))
    log(f'formes : {len(lon)} sommets, {len(owners)} segments, {len(arcs)} arcs, '
        f'{len(no_shape)} communes sans contour {sorted(no_shape)[:10]}')

    # ---------------------------------------------------------------- projection
    proj = {}

    def arc_xy(i):
        r = proj.get(i)
        if r is None:
            pts, own = arcs[i]
            group = group_of(own[0])
            r = [project(group, lon[p], lat[p]) for p in pts]
            proj[i] = r
        return r

    # ---------------------------------------------------------------- boucles de chaque commune
    by_code = collections.defaultdict(list)
    for i, (pts, own) in enumerate(arcs):
        for c in own:
            by_code[c].append(i)

    broken = 0

    def chain(idxs):
        nonlocal broken
        ends = collections.defaultdict(list)
        for i in idxs:
            pts = arcs[i][0]
            ends[pts[0]].append(i)
            ends[pts[-1]].append(i)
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
                nxt = next((j for j in ends[cur] if j in unused), None)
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

    loops_of = {code: chain(idxs) for code, idxs in by_code.items()}

    # départements : leur contour est fait des arcs qui n'ont qu'un côté dans le département
    dep_of = {code: communes[code]['dep'] for code in by_code}
    reg_of = {code: communes[code]['reg'] for code in by_code}
    dep_arcs = collections.defaultdict(set)      # tous les arcs des communes du département
    dep_edge = collections.defaultdict(list)     # arcs du contour du département
    arc_kind = {}
    for i, (pts, own) in enumerate(arcs):
        ds = [dep_of[c] for c in own]
        for d in set(ds):
            dep_arcs[d].add(i)
            if ds.count(d) == 1:
                dep_edge[d].append(i)
        if len(own) == 1:
            arc_kind[i] = 2                      # côte ou frontière du pays
        elif reg_of[own[0]] != reg_of[own[1]]:
            arc_kind[i] = 1                      # limite de région
        elif ds[0] != ds[1]:
            arc_kind[i] = 0                      # limite de département
    dep_loops = {d: chain(sorted(idxs)) for d, idxs in dep_edge.items()}
    if broken:
        log(f'formes : {broken} boucles non fermées')

    # ---------------------------------------------------------------- simplification
    def simplify(i, tol):
        xy = arc_xy(i)
        if len(xy) <= 2:
            return xy
        s = dp(xy, tol)
        if xy[0] == xy[-1] and len(s) < 4:   # petite boucle fermée : garder un vrai polygone
            n = len(xy) - 1
            s = [xy[0], xy[n // 3], xy[(2 * n) // 3], xy[-1]] if n >= 3 else xy
        return s

    def loop_area(loop, arc_pts):
        pts = []
        for r in loop:
            a = arc_pts(r if r >= 0 else ~r)
            seq = a if r >= 0 else a[::-1]
            pts.extend(seq if not pts else seq[1:])
        s = 0.0
        for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
            s += x1 * y2 - x2 * y1
        return abs(s) / 2

    def level(tol, codes):
        """Arcs simplifiés pour ces communes ; on affine les arcs des communes qui fondraient."""
        need = sorted({(r if r >= 0 else ~r) for c in codes for loop in loops_of.get(c, []) for r in loop})
        tols = {i: tol for i in need}
        simp = {i: simplify(i, tol) for i in need}
        for _ in range(4):
            bad = []
            for c in codes:
                loops = loops_of.get(c)
                if not loops:
                    continue
                a0 = sum(loop_area(l, arc_xy) for l in loops)
                a1 = sum(loop_area(l, lambda i: simp[i]) for l in loops)
                if a0 > 0 and not (0.7 * a0 <= a1 <= 1.3 * a0):
                    bad.append(c)
            if not bad:
                break
            for c in bad:
                for loop in loops_of[c]:
                    for r in loop:
                        i = r if r >= 0 else ~r
                        tols[i] /= 4
                        simp[i] = simplify(i, tols[i])
        return need, simp

    def encode(need, simp, codes, q, dep_list):
        index = {}
        out_arcs = []
        for i in need:
            pts = simp[i]
            flat = []
            px = py = None
            for x, y in pts:
                qx, qy = round(x * q), round(y * q)
                if px is None:
                    flat += [qx, qy]
                elif (qx, qy) != (px, py):
                    flat += [qx - px, qy - py]
                px, py = qx, qy
            if len(flat) == 2:                       # arc réduit à un point par la quantification
                flat += [0, 0]
            index[i] = len(out_arcs)
            out_arcs.append(flat)
        def ref(loops):
            return [[index[r] if r >= 0 else ~index[~r] for r in loop] for loop in loops]

        out_c = {c: ref(loops_of[c]) for c in codes if loops_of.get(c)}
        out_d, out_l = {}, {}
        for d in dep_list:
            out_d[d] = ref(dep_loops.get(d, []))
            kinds = [[], [], []]
            for i in sorted(dep_arcs[d]):
                if i in arc_kind and i in index:
                    kinds[arc_kind[i]].append(index[i])
            out_l[d] = kinds
        return {'q': q, 'a': out_arcs, 'c': out_c, 'd': out_d, 'l': out_l}

    def bbox(codes):
        b = [math.inf, math.inf, -math.inf, -math.inf]
        for c in codes:
            for loop in loops_of.get(c, []):
                for r in loop:
                    for x, y in arc_xy(r if r >= 0 else ~r):
                        b = [min(b[0], x), min(b[1], y), max(b[2], x), max(b[3], y)]
        return [round(v, 1) for v in b]

    os.makedirs(f'{out_dir}/formes', exist_ok=True)
    all_codes = sorted(c for c in communes if c in loops_of)
    deps = collections.defaultdict(list)
    for c in all_codes:
        deps[communes[c]['dep']].append(c)
    need, simp = level(coarse_tol, all_codes)
    coarse = encode(need, simp, all_codes, coarse_q, sorted(deps))
    coarse['deps'] = {d: bbox(cs) for d, cs in sorted(deps.items())}
    coarse['fine'] = {'tol': fine_tol}
    with open(f'{out_dir}/formes/communes.json', 'w', encoding='utf-8') as f:
        json.dump(coarse, f, separators=(',', ':'))
    sizes = {'communes.json': os.path.getsize(f'{out_dir}/formes/communes.json')}
    nv = sum(len(a) // 2 for a in coarse['a'])

    nv_fine = 0
    for d, cs in sorted(deps.items()):
        need, simp = level(fine_tol, cs)
        fine = encode(need, simp, cs, fine_q, [d])
        nv_fine += sum(len(a) // 2 for a in fine['a'])
        path = f'{out_dir}/formes/dep-{d}.json'
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(fine, f, separators=(',', ':'))
        sizes[d] = os.path.getsize(path)
    fine_total = sum(v for k, v in sizes.items() if k != 'communes.json')
    log(f'formes : carte entière {nv} sommets, {sizes["communes.json"] / 1e6:.2f} Mo ; '
        f'détail {nv_fine} sommets, {fine_total / 1e6:.1f} Mo en {len(deps)} fichiers '
        f'(le plus gros {max(v for k, v in sizes.items() if k != "communes.json") / 1e6:.2f} Mo)')
    return sorted(no_shape)
