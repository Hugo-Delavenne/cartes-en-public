"""Lignes qui partagent les mêmes voies : tracés côte à côte.

Quand n lignes empruntent le même couloir (tracés IDFM à moins de TOL km et parallèles), chacune est dessinée
avec une largeur de couloir/n, décalée de part et d'autre d'une ligne médiane commune.

Entrée : pour chaque ligne, ses morceaux de tracé en km (Lambert-93 centré sur Paris).
Sortie : pour chaque ligne, des morceaux [(points en km, q, w, W)] où, pour chaque point,
  q = décalage latéral (en largeurs de trait, vers la gauche du sens des points, dans le repère de la carte),
  w = largeur du trait sur ce morceau (None : largeur normale de la ligne),
  W = largeur totale du couloir si ce morceau doit dessiner le liseré du couloir (le premier dessiné), sinon None.
Le décalage est appliqué au moment du dessin, en pixels : il ne grossit pas avec le zoom, comme les traits.

Ordre dans un couloir : ordre fixe des lignes (métro, RER, Transilien, tram…), compté de gauche à droite dans le
sens de référence de la première ligne du couloir. Le sens de référence d'un tracé va vers l'extérieur de Paris
(ou, pour un tracé qui tourne autour de Paris, dans le sens inverse des aiguilles d'une montre). Toutes les lignes
d'un couloir lisent le même repère, donc ne se recouvrent pas.
"""
import math

import numpy as np
from scipy.spatial import cKDTree

PAS = 0.02          # km entre deux points rééchantillonnés
TOL = 0.03          # km : deux tracés plus proches que ça et parallèles partagent les voies
COS_PARALLELE = 0.9
TROU_MAX = 5        # points : un trou plus court dans un partage est bouché
PARTAGE_MIN = 15    # points : un partage plus court est ignoré (croisements, bifurcations)
ELARGIR = 0.3       # largeur du couloir = largeur max × (1 + ELARGIR × (n − 1)), plafonnée
ELARGIR_MAX = 2.2
FENETRE = 50       # points (1 km) de part et d'autre pour orienter un tracé


def chainer(morceaux, eps=0.005):
    """Recolle bout à bout les morceaux d'une ligne là où exactement deux se touchent."""
    morceaux = [np.asarray(m, dtype=float) for m in morceaux if len(m) >= 2]
    cle = lambda p: (round(p[0] / eps), round(p[1] / eps))
    noeuds = {}
    for i, m in enumerate(morceaux):
        for bout in (0, 1):
            noeuds.setdefault(cle(m[0] if bout == 0 else m[-1]), []).append((i, bout))
    vu = [False] * len(morceaux)
    chaines = []

    def suivant(p):
        ici = noeuds[cle(p)]
        libres = [x for x in ici if not vu[x[0]]]
        if len(ici) == 2 and len(libres) == 1:
            return libres[0]
        return None

    for i in range(len(morceaux)):
        if vu[i]:
            continue
        vu[i] = True
        ch = morceaux[i]
        # vers l'avant
        while True:
            s = suivant(ch[-1])
            if s is None:
                break
            j, bout = s
            vu[j] = True
            m = morceaux[j] if bout == 0 else morceaux[j][::-1]
            ch = np.vstack([ch, m[1:]])
        # vers l'arrière
        while True:
            s = suivant(ch[0])
            if s is None:
                break
            j, bout = s
            vu[j] = True
            m = morceaux[j] if bout == 1 else morceaux[j][::-1]
            ch = np.vstack([m[:-1], ch])
        chaines.append(ch)
    return chaines


def reechantillonner(P, h=PAS):
    out = [P[0]]
    for a, b in zip(P, P[1:]):
        n = max(1, int(math.ceil(np.hypot(*(b - a)) / h)))
        for k in range(1, n + 1):
            out.append(a + (b - a) * k / n)
    Q = np.array(out)
    garde = np.ones(len(Q), bool)
    garde[1:] = np.hypot(*(Q[1:] - Q[:-1]).T) > 1e-9
    return Q[garde]


def dedoubler(chaines):
    """Une même ligne a parfois plusieurs tracés sur les mêmes voies (branches) : on ne garde chaque voie qu'une fois.
    Les chaînes les plus longues passent d'abord ; les parties d'une chaîne déjà couvertes sont retirées."""
    gardees, arbres = [], []
    for Q in sorted((q for q in chaines if len(q) >= 2), key=len, reverse=True):
        T = tangentes(Q)
        couvert = np.zeros(len(Q), bool)
        for arbre, Tg in arbres:
            d, i = arbre.query(Q, distance_upper_bound=TOL)
            ok = np.isfinite(d)
            if ok.any():
                ii = np.where(ok, i, 0)
                couvert |= ok & (np.abs((T * Tg[ii]).sum(1)) > COS_PARALLELE)
        couvert = nettoyer(couvert)
        k = 0
        while k < len(Q):
            j = k
            while j < len(Q) and couvert[j] == couvert[k]:
                j += 1
            if not couvert[k]:
                # on garde un point de recouvrement de chaque côté pour que le tracé reste raccordé
                a, b = max(0, k - 1), min(len(Q), j + 1)
                if b - a >= 2:
                    P = Q[a:b]
                    gardees.append(P)
                    arbres.append((cKDTree(P), tangentes(P)))
            k = j
    return gardees


def tangentes(Q):
    d = np.gradient(Q, axis=0) if len(Q) > 1 else np.array([[1.0, 0.0]])
    return d / (np.linalg.norm(d, axis=1)[:, None] + 1e-12)


def nettoyer(b):
    """Bouche les petits trous, retire les partages trop courts."""
    b = b.copy()
    n = len(b)
    i = 0
    while i < n:  # trous
        if not b[i]:
            j = i
            while j < n and not b[j]:
                j += 1
            if i > 0 and j < n and j - i <= TROU_MAX:
                b[i:j] = True
            i = j
        else:
            i += 1
    i = 0
    while i < n:  # partages courts
        if b[i]:
            j = i
            while j < n and b[j]:
                j += 1
            if j - i < PARTAGE_MIN:
                b[i:j] = False
            i = j
        else:
            i += 1
    return b


def sens_canonique(debut, fin, T_local):
    """+1 si le sens debut → fin est le sens de référence du couloir, −1 sinon."""
    T = fin - debut
    if np.hypot(*T) < 1e-6:
        T = T_local
    T = T / (np.hypot(*T) + 1e-12)
    mil = (debut + fin) / 2
    r = mil / (np.hypot(*mil) + 1e-12)
    radial = float(T @ r)
    if abs(radial) >= 0.5:
        return 1 if radial > 0 else -1
    tour = r[0] * T[1] - r[1] * T[0]   # sens inverse des aiguilles d'une montre (y vers le nord)
    return 1 if tour > 0 else -1


def lisser(s, v, longueur):
    """Moyenne glissante de v sur une fenêtre de `longueur` en abscisse curviligne s : rampes linéaires."""
    if longueur <= 0 or len(v) < 3:
        return v
    c = np.concatenate([[0.0], np.cumsum(v)])
    a = np.searchsorted(s, s - longueur / 2, side='left')
    b = np.searchsorted(s, s + longueur / 2, side='right')
    return (c[b] - c[a]) / np.maximum(1, b - a)


def faisceaux(traces_km, rang, largeur, ordre_dessin, projeter, rampe):
    """traces_km : {ligne: [polylignes km]} ; rang : {ligne: entier} (ordre gauche → droite) ;
    largeur : {ligne: largeur normale} ; ordre_dessin : {ligne: clé} (le plus petit est dessiné d'abord) ;
    projeter : km (N×2) → carte (N×2) ; rampe : longueur des transitions, en unités de carte.
    Renvoie {ligne: [(points carte N×2, q N, w, W)]} et des statistiques."""
    ech = {}
    for lid, ps in traces_km.items():
        ch = []
        for Q in dedoubler([reechantillonner(c) for c in chainer(ps)]):
            T = tangentes(Q)
            # sens de référence en chaque point, d'après la corde sur ±FENETRE points
            n = len(Q)
            sens = np.array([sens_canonique(Q[max(0, k - FENETRE)], Q[min(n - 1, k + FENETRE)], T[k])
                             for k in range(n)], dtype=float)
            ch.append((Q, T, sens))
        ech[lid] = ch
    # tangentes orientées dans le sens de référence de chaque chaîne : elles servent de repère commun
    tout = {lid: (np.vstack([c[0] for c in ch]), np.vstack([c[1] * c[2][:, None] for c in ch]))
            for lid, ch in ech.items() if ch}
    arbres = {lid: cKDTree(v[0]) for lid, v in tout.items()}

    sortie, stats = {}, {}
    for lid, chaines in ech.items():
        res = []
        for Q, Tq, sens_chaine in chaines:
            n = len(Q)
            membres, proches = {}, {}
            for autre, arbre in arbres.items():
                if autre == lid:
                    continue
                d, i = arbre.query(Q, distance_upper_bound=TOL)
                ok = np.isfinite(d)
                b = np.zeros(n, bool)
                if ok.any():
                    ii = np.where(ok, i, 0)
                    par = np.abs((Tq * tout[autre][1][ii]).sum(1)) > COS_PARALLELE
                    b = ok & par
                b = nettoyer(b)
                if b.any():
                    membres[autre] = b
                    _, i2 = arbre.query(Q)
                    proches[autre] = tout[autre][0][i2]
            # ensemble des lignes en chaque point
            noms = sorted(membres)
            ens = [frozenset([lid] + [a for a in noms if membres[a][k]]) for k in range(n)]
            centre = Q.copy()
            nb = np.ones(n)
            for a in noms:
                m = membres[a]
                centre[m] += proches[a][m]
                nb[m] += 1
            centre /= nb[:, None]
            # tronçons de même ensemble
            q = np.zeros(n)
            w = [None] * n
            W = [None] * n
            dedans = np.zeros(n)
            k = 0
            while k < n:
                j = k
                while j < n and ens[j] == ens[k]:
                    j += 1
                E = ens[k]
                if len(E) > 1:
                    # Repère du couloir : la tangente orientée de sa première ligne (même choix pour toutes
                    # les lignes du couloir, donc même côté gauche pour toutes).
                    gd = sorted(E, key=lambda x: rang[x])
                    ref = gd[0]
                    if ref == lid:
                        sens = sens_chaine[k:j]
                    else:
                        _, ir = arbres[ref].query(Q[k:j])
                        sens = np.sign((Tq[k:j] * tout[ref][1][ir]).sum(1))
                        sens[sens == 0] = 1
                    nn = len(gd)
                    Wc = max(largeur[x] for x in E) * min(ELARGIR_MAX, 1 + ELARGIR * (nn - 1))
                    pas = Wc / nn
                    q[k:j] = sens * (gd.index(lid) - (nn - 1) / 2) * pas
                    premier = min(E, key=lambda x: ordre_dessin[x])
                    for t in range(k, j):
                        w[t] = pas
                        W[t] = Wc if premier == lid else None
                    dedans[k:j] = 1
                    stats.setdefault(tuple(gd), 0)
                    stats[tuple(gd)] += (j - k) * PAS
                k = j
            # passage en coordonnées de carte, rampes aux transitions
            P_propre = projeter(Q)
            P_centre = projeter(centre)
            s = np.concatenate([[0.0], np.cumsum(np.hypot(*(P_propre[1:] - P_propre[:-1]).T))])
            bl = lisser(s, dedans, rampe)
            ql = lisser(s, q, rampe)
            P = P_propre + (P_centre - P_propre) * bl[:, None]
            # découpe là où la largeur change
            k = 0
            while k < n:
                j = k
                while j < n and w[j] == w[k] and W[j] == W[k]:
                    j += 1
                fin = min(n, j + 1)  # le point de jonction appartient aux deux morceaux
                if fin - k >= 2:
                    res.append((P[k:fin], ql[k:fin], w[k], W[k]))
                k = j
        sortie[lid] = res
    return sortie, stats
