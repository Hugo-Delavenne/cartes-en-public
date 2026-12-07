"""Graphe de voisinage des communes (métropole et Corse), pour la « surface continue » du palmarès.

Deux communes sont voisines si leurs contours 2018 (IGN Admin Express via gregoiredavid/france-geojson)
partagent au moins un segment. Ces contours ont été simplifiés par Mapshaper en gardant la topologie
(arcs communs simplifiés une seule fois), donc une frontière commune y reste une suite de segments
identiques des deux côtés. Un simple point de contact (quadripoint) ne compte pas.
Les communes 2026 issues de fusions héritent des voisins de toutes leurs communes 2018.

Sortie data/voisins.json : {"n": nombre de communes, "v": "..."}, où "v" donne, commune par commune
dans l'ordre de data/communes.json et séparées par « ; », les écarts d'indice (en base 36, séparés par
« , ») vers les voisines d'indice plus grand. Chaque arête n'est écrite qu'une fois.
"""
import collections
import json


def _segments(geom):
    polys = [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates']
    for poly in polys:
        for ring in poly:
            for a, b in zip(ring, ring[1:]):
                a, b = tuple(a), tuple(b)
                if a != b:
                    yield (a, b) if a < b else (b, a)


def _b36(n):
    digits = '0123456789abcdefghijklmnopqrstuvwxyz'
    s = ''
    while True:
        n, r = divmod(n, 36)
        s = digits[r] + s
        if not n:
            return s


def build(com_geo, to2026, codes, is_metro, out_path, log=print):
    """codes : codes 2026 dans l'ordre de communes.json ; is_metro(code) : métropole ou Corse."""
    index = {c: i for i, c in enumerate(codes)}
    owner = {}                                  # segment -> commune 2026 (première vue)
    edges = set()
    for f in com_geo['features']:
        c = to2026(f['properties']['code'])
        if c is None or c not in index or not is_metro(c):
            continue
        i = index[c]
        for s in _segments(f['geometry']):
            j = owner.setdefault(s, i)
            if j != i:
                edges.add((i, j) if i < j else (j, i))
    adj = collections.defaultdict(list)
    for i, j in edges:
        adj[i].append(j)
    parts = []
    for i in range(len(codes)):
        parts.append(','.join(_b36(j - i) for j in sorted(adj[i])))
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump({'n': len(codes), 'v': ';'.join(parts).rstrip(';')}, f, separators=(',', ':'))
    deg = collections.Counter()
    for i, j in edges:
        deg[i] += 1
        deg[j] += 1
    log(f'voisins : {len(edges)} paires, {sum(1 for c in codes if is_metro(c) and index[c] not in deg)} communes '
        f'de métropole sans voisine (îles, communes sans contour)')
