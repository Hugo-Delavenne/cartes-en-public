#!/usr/bin/env python3
"""Favicons de Cartes en commun : une punaise de carte par jeu (commun/favicon.svg pour le site,
jeux/<jeu>/assets/favicon.svg), dessin dans la tête. Formes de la France et du Japon tirées des cartes des jeux
(régions, sans la Corse, l'outre-mer ni les petites îles), simplifiées.

    python3 outils/favicons.py

Chaque fichier n'a qu'une couleur (attribut data-couleur de <svg>) : commun/favicon.js la remplace par celle du joueur
de l'appareil dans les pages de partie.
"""
import json, math, os, re

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COULEURS = {   # couleur par défaut de chaque jeu (avant que le joueur ait choisi la sienne)
    'site': '#c8102e', 'communes': '#1f5fd1', 'japon': '#c8102e', 'groland': '#8a1c1c', 'stations': '#178a45', 'sncf': '#7b3fc4',
    'restaurants': '#e06c00',
}


def anneaux_d(d):
    out = []
    for sub in re.findall(r'M[^M]*', d):
        pts = [(float(a), float(b)) for a, b in re.findall(r'(-?[\d.]+),(-?[\d.]+)', sub)]
        if len(pts) > 2:
            out.append(pts)
    return out


def aire(r):
    return abs(sum(r[i][0] * r[i - 1][1] - r[i - 1][0] * r[i][1] for i in range(len(r)))) / 2


def dp(pts, tol):
    """Douglas-Peucker (anneau fermé : premier point = dernier, distance au point)."""
    if len(pts) < 3:
        return pts
    a, b = pts[0], pts[-1]
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dy)
    i, m = 0, -1
    for k in range(1, len(pts) - 1):
        x, y = pts[k]
        e = abs(dy * (x - a[0]) - dx * (y - a[1])) / L if L > 1e-9 else math.hypot(x - a[0], y - a[1])
        if e > m:
            i, m = k, e
    if m <= tol:
        return [a, b]
    return dp(pts[:i + 1], tol)[:-1] + dp(pts[i:], tol)


def silhouette(anneaux, tol=0.9):
    """Anneaux → chemin SVG dans le carré 0..100 (forme centrée, 4 de marge)."""
    xs = [p[0] for r in anneaux for p in r]
    ys = [p[1] for r in anneaux for p in r]
    x0, y0, w, h = min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys)
    k = 92 / max(w, h)
    ox, oy = (100 - w * k) / 2, (100 - h * k) / 2
    d = ''
    for r in anneaux:
        q = dp([((x - x0) * k + ox, (y - y0) * k + oy) for x, y in r], tol)
        if len(q) >= 3:
            d += 'M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in q) + 'Z'
    return d


def france():
    c = json.load(open(os.path.join(RACINE, 'jeux/communes/data/carte.json')))
    x0 = c['metro']['x']
    rs = [r for g in c['regions'] if g['code'] not in ('94', '01', '02', '03', '04', '06')
          for r in anneaux_d(g['d']) if min(p[0] for p in r) >= x0]
    tot = sum(aire(r) for r in rs)
    return silhouette([r for r in rs if aire(r) > 0.01 * tot])


def japon():
    c = json.load(open(os.path.join(RACINE, 'jeux/japon/data/carte.json')))
    def encart(r):
        xs = [p[0] for p in r]; ys = [p[1] for p in r]
        return any(i['x'] <= min(xs) and max(xs) <= i['x'] + i['w'] and i['y'] <= min(ys) and max(ys) <= i['y'] + i['h']
                   for i in c['insets'])
    rs = [r for g in c['regions'] for r in anneaux_d(g['d']) if not encart(r)]
    tot = sum(aire(r) for r in rs)
    return silhouette([r for r in rs if aire(r) > 0.004 * tot])


def groland():
    """Amphore du drapeau du Groland (jeux/groland/outils/source/amphore.svg, tracée d'après Wikimedia Commons)."""
    t = open(os.path.join(RACINE, 'jeux/groland/outils/source/amphore.svg')).read()
    return t.split(' d="', 1)[1].split('"', 1)[0]


def dessins():
    F, J, G = france(), japon(), groland()
    return {   # dessins dans le carré 0..100, couleur {c}
        'site': lambda c: f'<path d="M24 72 L50 26 L78 64" fill="none" stroke="{c}" stroke-width="9" stroke-linejoin="round"/>'
                          f'<circle cx="24" cy="72" r="14" fill="{c}"/><circle cx="50" cy="26" r="14" fill="{c}"/><circle cx="78" cy="64" r="14" fill="{c}"/>',
        'communes': lambda c: f'<path d="{F}" fill="{c}" stroke="{c}" stroke-width="2" stroke-linejoin="round"/>',
        'japon': lambda c: f'<path d="{J}" fill="{c}" stroke="{c}" stroke-width="3" stroke-linejoin="round"/>',
        'groland': lambda c: f'<path d="{G}" fill="{c}" fill-rule="evenodd"/>',
        # ligne avec un coude, quatre stations dont une correspondance (rond évidé)
        'stations': lambda c: f'<path d="M12 70 H40 L62 32 H88" fill="none" stroke="{c}" stroke-width="10" stroke-linejoin="round" stroke-linecap="round"/>'
                              f'<circle cx="14" cy="70" r="11" fill="{c}"/><circle cx="62" cy="32" r="11" fill="{c}"/><circle cx="86" cy="32" r="11" fill="{c}"/>'
                              f'<circle cx="40" cy="70" r="12" fill="#fff" stroke="{c}" stroke-width="8"/>',
        'sncf': lambda c: f'<path d="M40 10 L20 90 M60 10 L80 90" stroke="{c}" stroke-width="9" stroke-linecap="round"/>'
                          f'<path d="M36 26 H64 M31 46 H69 M26 66 H74 M21 86 H79" stroke="{c}" stroke-width="7" stroke-linecap="round"/>',
        'restaurants': lambda c: f'<path d="M26 10 V40 M38 10 V40 M50 10 V40 M24 40 Q38 56 52 40 M38 46 V92" stroke="{c}" stroke-width="8" fill="none" stroke-linecap="round"/>'
                                 f'<path d="M68 10 Q86 28 80 58 H70 V92" stroke="{c}" stroke-width="8" fill="{c}" stroke-linejoin="round" stroke-linecap="round"/>',
    }


ECHELLE = {'japon': 0.52, 'communes': 0.46, 'groland': 0.56}   # dessin dans la tête (rond de rayon 30) : 0.44 par défaut


def punaise(dessin, c, k=0.44):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" data-couleur="{c}">'
            f'<path d="M50 99 C40 82 11 66 11 40 A39 39 0 0 1 89 40 C89 66 60 82 50 99 Z" fill="{c}"/>'
            f'<circle cx="50" cy="40" r="30" fill="#fff"/>'
            f'<g transform="translate(50 40) scale({k}) translate(-50 -50)">{dessin(c)}</g></svg>\n')


def main():
    for jeu, dessin in dessins().items():
        chemin = os.path.join(RACINE, 'commun/favicon.svg' if jeu == 'site' else f'jeux/{jeu}/assets/favicon.svg')
        with open(chemin, 'w') as f:
            f.write(punaise(dessin, COULEURS[jeu], ECHELLE.get(jeu, 0.44)))
        print(chemin, os.path.getsize(chemin))


if __name__ == '__main__':
    main()
