"""Lecture des fichiers dep-XX.json du site des communes (topologie quantifiée, arcs en deltas)."""
import json


def arcs(d):
    q = float(d['q'])
    out = []
    for a in d['a']:
        x, y = a[0], a[1]
        pts = [(x / q, y / q)]
        for i in range(2, len(a), 2):
            x += a[i]
            y += a[i + 1]
            pts.append((x / q, y / q))
        out.append(pts)
    return out


def anneau(A, idx):
    pts = []
    for i in idx:
        seg = A[i] if i >= 0 else A[~i][::-1]
        pts.extend(seg if not pts else seg[1:])
    return pts


def charger(chemin):
    d = json.load(open(chemin))
    A = arcs(d)
    communes = {k: [anneau(A, r) for r in rings] for k, rings in d['c'].items()}
    deps = {k: [anneau(A, r) for r in rings] for k, rings in d['d'].items()}
    return communes, deps
