"""Communes du Groland : construit les données du jeu depuis la photo de la carte du livre.

    python3 jeux/groland/outils/build.py

Entrées (outils/source/) : carte-du-livre.jpg (photo de la « Carte du Groland »), villes.py (communes relevées : place
du repère et taille du point, régions). Sorties : data/communes.json, data/carte.json, data/carte-pdf.json,
data/voisins.json, data/formes/communes.json et dep-XX.json (même format que les autres jeux du moteur « territoires »),
sql/communes.sql.

Étapes :
 1. photo redressée (cadre de la carte -> rectangle de 2 100 x 1 440 px) ;
 2. contour du Groland (tout ce qui n'est pas le fond saumon des pays voisins), pays voisins (zones du fond saumon
    séparées par leurs frontières), îles de l'encart ;
 3. communes : diagramme de Voronoï pondéré (gros point = commune plus grande) et déformé (le plan est tordu par un
    bruit lisse avant de chercher le repère le plus proche), coupé au contour du Groland ;
 4. topologie : limites entre communes en arcs partagés, lissés puis simplifiés.
Régions : chaque commune va dans la région (part entre les pointillés de la carte, LIMITES de villes.py) où tombe
son repère ; la limite de région est faite des limites de communes. Groville, au carrefour, est sa propre région. Taille des cases : selon la hauteur des lettres du nom sur la carte.
Ni population ni surface : le livre n'en donne pas (pop = 0, surface absente). Tirage du bruit fixé (graine) : relancer
le script redonne les mêmes communes.
"""
import collections
import json
import math
import os
import sys

import cv2
import numpy as np
from scipy import ndimage as ndi

ICI = os.path.dirname(os.path.abspath(__file__))
JEU = os.path.dirname(ICI)
sys.path.insert(0, os.path.join(ICI, 'source'))
from villes import VILLES, REGIONS, LIMITES, GROVILLE  # noqa: E402

W, H = 2100, 1440          # photo redressée (px) ; unité de carte = 2 px
U = 2.0


def k(n):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))


def log(*a):
    print(*a, file=sys.stderr)


# ---------------------------------------------------------------- 1. photo redressée
photo = cv2.imread(os.path.join(ICI, 'source', 'carte-du-livre.jpg'))
coins = np.float32([[97, 203], [2150, 157], [2195, 1647], [42, 1572]])   # coins intérieurs du cadre sur la photo
M = cv2.getPerspectiveTransform(coins, np.float32([[0, 0], [W, 0], [W, H], [0, H]]))
img = cv2.warpPerspective(photo, M, (W, H), borderValue=(255, 255, 255))
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
Hh, S, V = hsv[..., 0].astype(int), hsv[..., 1], hsv[..., 2]
gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

# ---------------------------------------------------------------- 2. Groland, pays voisins, encart
saumon = ((S >= 50) & (S <= 135) & (V > 120) & (Hh >= 5) & (Hh <= 20)).astype(np.uint8)
ferme = cv2.morphologyEx(cv2.morphologyEx(saumon, cv2.MORPH_OPEN, k(7)), cv2.MORPH_CLOSE, k(35))
lab, n = ndi.label(1 - ferme)
tailles = ndi.sum(np.ones_like(lab), lab, range(1, n + 1))
gro = ndi.binary_fill_holes(lab == 1 + int(np.argmax(tailles))).astype(np.uint8)
gro = cv2.morphologyEx(gro, cv2.MORPH_OPEN, k(41))             # noms de villes collés à la côte
pli = np.zeros_like(gro)
pli[:, 990:1110] = 1                                            # pli du livre
gro = (gro | (cv2.morphologyEx(gro, cv2.MORPH_CLOSE, k(81)) & pli)).astype(np.uint8)
gro = cv2.morphologyEx(gro, cv2.MORPH_CLOSE, k(15))

encart_poly = np.array([(1722, 1034), (2100, 1028), (2100, 1440), (1620, 1440), (1620, 1162)], np.int32)
encart = np.zeros((H, W), np.uint8)
cv2.fillPoly(encart, [encart_poly], 1)

# frontières des pays : traits fins sombres (les lettres, petites, sont écartées)
bh = cv2.morphologyEx(gray, cv2.MORPH_BLACKHAT, k(15))
traits = (bh > 20).astype(np.uint8)
lt, nt = ndi.label(traits, structure=np.ones((3, 3)))
garder = np.zeros(nt + 1, bool)
for i, sl in enumerate(ndi.find_objects(lt)):
    if max(sl[0].stop - sl[0].start, sl[1].stop - sl[1].start) > 90:
        garder[i + 1] = True
traits = cv2.dilate(garder[lt].astype(np.uint8), k(5))
libre = ((gro == 0) & (traits == 0) & (cv2.dilate(encart, k(15)) == 0)).astype(np.uint8)
libre[:6, :] = libre[-6:, :] = 0
libre[:, :6] = libre[:, -6:] = 0
lp, n = ndi.label(libre)
tailles = ndi.sum(np.ones_like(lp), lp, range(1, n + 1))
# zones des pays : plus de 8 000 px, sans le cartouche du titre (en haut au milieu)
zones = [i + 1 for i in range(n) if tailles[i] > 8000]
zones = [z for z in zones if np.argwhere(lp == z)[:, 0].max() > 100]
_, (iy, ix) = ndi.distance_transform_edt(~np.isin(lp, zones), return_indices=True)
pays_lab = lp[iy, ix]
# Côtes et frontières dentelées : Groland et pays voisins sont tordus ensemble par un même champ (petites et moyennes
# échelles seulement), donc la forme vue de loin ne change pas et les frontières restent communes
_bruit_cote = np.random.default_rng(11)


def tordre_bord():
    f = sum(a * (g := ndi.gaussian_filter(_bruit_cote.standard_normal((H, W)), sg)) / g.std()
            for sg, a in ((22, 8), (8, 4), (3, 2), (1.3, 1)))
    return f


ty, tx = np.mgrid[0:H, 0:W]
TY = np.clip(np.rint(ty + tordre_bord()), 0, H - 1).astype(int)
TX = np.clip(np.rint(tx + tordre_bord()), 0, W - 1).astype(int)
gro = gro[TY, TX]
pays_lab = pays_lab[TY, TX]
seul = np.zeros((H, W), bool)                                  # miettes de pays nées de la torsion : au voisin
for z in np.unique(pays_lab):
    lz, nz = ndi.label(pays_lab == z)
    if nz > 1:
        tz = np.bincount(lz.ravel())
        tz[0] = 0
        seul |= (lz > 0) & (lz != tz.argmax())
if seul.any():
    _, (iy, ix) = ndi.distance_transform_edt(seul, return_indices=True)
    pays_lab = pays_lab[iy, ix]
lg, _ = ndi.label(gro)                                          # un seul morceau, sans trou
gro = ndi.binary_fill_holes(lg == np.bincount(lg[lg > 0]).argmax()).astype(np.uint8)
# noms des pays : places des noms sur la carte du livre (px de la photo redressée)
NOMS_PAYS = {
    'FRANCE': (260, 130), 'CORÉE': (524, 44), 'U.S.A.': (920, 76), 'INDE': (780, 116), 'LAOS': (1080, 144),
    'SUÈDE': (1250, 90), 'ANTARTIQUE': (1530, 36), 'IRLANDE': (1580, 176), 'ANGOULÊME': (1800, 254),
    'JAPON': (136, 390), 'POLOGNE': (1900, 474), 'BURKINA\nFASO': (150, 644), 'MONACO': (1910, 640),
    'SERBIE': (160, 840), 'EX-U.R.S.S.': (1860, 840), 'AUSTRALIE': (1740, 994), 'GRANDE\nBRETAGNE': (190, 1116),
    'ARCTIQUE': (160, 1314), 'CHINE': (456, 1330), 'VÉLIZY': (660, 1400), 'CANADA': (874, 1370),
    'GRÈCE': (986, 1414), 'DIVERS': (1170, 1366), 'MAROC': (1280, 1420), 'AFRIQUE': (1480, 1376),
}
pays_de_nom = {}
for nom, (x, y) in NOMS_PAYS.items():
    v, c = np.unique(pays_lab[y - 3:y + 4, x - 3:x + 4], return_counts=True)
    pays_de_nom[int(v[np.argmax(c)])] = nom

# îles de l'encart : tout ce qui n'est pas la mer bleue
mer = ((Hh >= 75) & (Hh <= 110) & (S >= 10) & (V > 60)).astype(np.uint8)
iles = ((cv2.morphologyEx(mer, cv2.MORPH_CLOSE, k(3)) == 0) & (cv2.erode(encart, k(25)) > 0)).astype(np.uint8)
iles[1034:1100, :] = 0                                          # titre de l'encart
iles = cv2.morphologyEx(iles, cv2.MORPH_OPEN, k(23))
li, ni = ndi.label(iles)
si = ndi.sum(np.ones_like(li), li, range(1, ni + 1))
iles = ndi.binary_fill_holes(np.isin(li, [i + 1 for i in range(ni) if si[i] > 1500])).astype(np.uint8)
iles = ndi.binary_fill_holes(iles[TY, TX] & (cv2.erode(encart, k(9)) > 0)).astype(np.uint8)   # côtes dentelées aussi

# ---------------------------------------------------------------- 3. communes (Voronoï pondéré et déformé)
noms = list(VILLES)
P = np.array([VILLES[v][:2] for v in noms], float)
# importance = hauteur des lettres du nom sur la carte : distances divisées par elle (Voronoï à poids multiplicatifs),
# poids = police^1,5 : la case grandit comme la police au cube (moyenne x 2,2, grande x 6,3 par rapport à une petite)
poids = np.array([(VILLES[v][2] / 17) ** 1.2 for v in noms])
alea = np.random.default_rng(7)


def bruit(sig, amp):
    f = ndi.gaussian_filter(alea.standard_normal((H, W)), sig)
    return f / f.std() * amp


# déformation fractale (grandes courbes, sinuosités, petits crochets comme les limites de parcelles), puis le plan
# déformé est lui-même tordu une seconde fois (« domain warping ») : méandres et avancées, pas des segments ondulés
def champ():
    return bruit(90, 24) + bruit(36, 12) + bruit(14, 6) + bruit(5, 3) + bruit(2, 1.2)


dx, dy = champ(), champ()
ex, ey = champ(), champ()
iyy, ixx = np.mgrid[0:H, 0:W]
sx = np.clip(np.rint(ixx + 0.6 * dx), 0, W - 1).astype(int)
sy = np.clip(np.rint(iyy + 0.6 * dy), 0, H - 1).astype(int)
dx, dy = dx + 0.6 * ex[sy, sx], dy + 0.6 * ey[sy, sx]

# rivières et lacs de la carte (bleu) : les limites de communes les suivent volontiers, comme en France
eau = ((Hh >= 85) & (Hh <= 115) & (S >= 35) & (V > 90)).astype(np.uint8) & cv2.erode(gro, k(9))
eau = cv2.morphologyEx(eau, cv2.MORPH_OPEN, k(3))
le, ne = ndi.label(eau)
te = ndi.sum(eau, le, range(1, ne + 1))
eau = np.isin(le, [i + 1 for i in range(ne) if te[i] > 150]).astype(np.uint8)

# régions : parts du Groland entre les pointillés (traits de 3 px), nommées par leur inscription en filigrane
bar = np.zeros((H, W), np.uint8)
for ligne in LIMITES:
    cv2.polylines(bar, [np.array(ligne, np.int32)], False, 1, 3)
lr, nr = ndi.label((gro > 0) & (bar == 0))
reg_codes = list(REGIONS)
part = {}
for d, (_, x, y) in REGIONS.items():
    part[int(lr[y, x])] = reg_codes.index(d)
assert len(part) == len(REGIONS) and 0 not in part, 'inscriptions des régions hors des parts'
R = np.full((H, W), -1, int)
for l, ki in part.items():
    R[lr == l] = ki
_, (iy, ix) = ndi.distance_transform_edt(R < 0, return_indices=True)
Rtout = R[iy, ix]
R = np.where(gro > 0, Rtout, -1)                          # traits et petits morceaux : région la plus proche
GV = noms.index('Groville')
reg_graine = [int(Rtout[int(y), int(x)]) for x, y in P]

# Distance (pondérée, sur le plan déformé) à la graine la plus proche, puis partage des eaux
# depuis les graines sur ce relief, où les rivières font des crêtes : une limite proche d'une rivière s'y accroche.
from skimage.segmentation import watershed  # noqa: E402
L = np.full((H, W), -1, int)
yy, xx = np.nonzero(gro)
X, Y = xx + dx[yy, xx], yy + dy[yy, xx]
pres = np.zeros((H, W), np.uint8)                              # pas de crête près d'un repère (sinon commune minuscule)
for px, py in P:
    cv2.circle(pres, (int(px), int(py)), 30, 1, -1)
crete = 28 * ndi.gaussian_filter(cv2.dilate(eau, k(5)).astype(float), 2) * ndi.gaussian_filter(1.0 - pres, 6)
# repère placé là où le plan déformé le met (creux de son bassin), pas à sa place sur la photo
Wx, Wy = np.arange(W)[None, :] + dx, np.arange(H)[:, None] + dy
graines = np.zeros((H, W), np.int32)
for i, (px, py) in enumerate(P):
    x0, y0 = int(max(0, px - 90)), int(max(0, py - 90))
    fx, fy = Wx[y0:int(py) + 91, x0:int(px) + 91], Wy[y0:int(py) + 91, x0:int(px) + 91]
    ok = gro[y0:int(py) + 91, x0:int(px) + 91] > 0
    dd = np.where(ok, np.hypot(fx - px, fy - py), np.inf)
    cy, cx = np.unravel_index(int(np.argmin(dd)), dd.shape)
    disque = np.zeros((H, W), np.uint8)
    cv2.circle(disque, (x0 + int(cx), y0 + int(cy)), 8, 1, -1)
    if i != GV:                                                # Groville : la ville seulement (plus bas)
        graines[(disque > 0) & (gro > 0)] = i + 1
# Partage, puis rattrapage des trop petites cases (coincées contre la côte ou un gros voisin) : leur poids monte
# tant qu'elles font moins d'un tiers de la case médiane (3 passes au plus)
m = gro > 0
for passe in range(4):
    meilleur = np.full(len(yy), np.inf)                    # tout le pays d'un coup : les régions suivent les communes
    for i, (px, py) in enumerate(P):
        if i != GV:
            meilleur = np.minimum(meilleur, np.hypot(X - px, Y - py) / poids[i])
    relief = np.zeros((H, W))
    relief[yy, xx] = meilleur
    relief += crete
    w = watershed(relief, np.where(m, graines, 0), mask=m)
    L[m] = w[m] - 1
    aire = np.bincount(L[L >= 0], minlength=len(P)).astype(float)
    petites = [i for i in range(len(P)) if i != GV and aire[i] < np.median(aire) / 3]
    if not petites or passe == 3:
        break
    for i in petites:
        poids[i] *= 1.35
# Groville : la ville dessinée sur la carte (tache rose au carrefour des pointillés), bords lissés. Les grandes lettres
# GROVILLE cachent la tache : elles comptent dedans, mais seulement dans l'enveloppe convexe du rose visible.
zone = np.zeros((H, W), np.uint8)
zone[480:880, 780:1260] = 1
rose = (((Hh <= 12) | (Hh >= 168)) & (S >= 35) & (S <= 120) & (V >= 95) & (V <= 215)).astype(np.uint8) & zone
rose = cv2.morphologyEx(rose, cv2.MORPH_OPEN, k(5))
lv, nv = ndi.label(cv2.morphologyEx(rose, cv2.MORPH_CLOSE, k(15)))
coeur = (lv == 1 + int(np.argmax(ndi.sum(np.ones_like(lv), lv, range(1, nv + 1))))).astype(np.uint8)
enveloppe = np.zeros_like(coeur)
cv2.fillPoly(enveloppe, [cv2.convexHull(cv2.findNonZero(coeur))], 1)
mot = np.zeros_like(zone)
mot[648:712, 840:1150] = 1
lettres = ((V < 140) & (S < 110)).astype(np.uint8) & mot & enveloppe
ville = cv2.morphologyEx(coeur | lettres, cv2.MORPH_CLOSE, k(31))
lv, _ = ndi.label(ville)
ville = ndi.binary_fill_holes(lv == lv[int(P[GV][1]), int(P[GV][0])]).astype(np.uint8)
ville = cv2.morphologyEx(ville, cv2.MORPH_OPEN, k(25))
# bord de la ville crénelé à petite échelle : vue de loin, la forme reste celle du livre
gx, gy = bruit(10, 4) + bruit(3, 1.5), bruit(10, 4) + bruit(3, 1.5)   # petite échelle : silhouette du livre
ville = ville[np.clip(np.rint(iyy + gy), 0, H - 1).astype(int), np.clip(np.rint(ixx + gx), 0, W - 1).astype(int)]
lv, _ = ndi.label(ville)
ville = ndi.binary_fill_holes(lv == lv[int(P[GV][1]), int(P[GV][0])]).astype(np.uint8)
L[(ville > 0) & (gro > 0)] = GV
trou = (gro > 0) & (L < 0)                                     # morceaux de région sans graine : commune voisine
if trou.any():
    _, (iy, ix) = ndi.distance_transform_edt(L < 0, return_indices=True)
    L[trou] = L[iy, ix][trou]
for i in range(len(P)):                                         # un seul morceau par commune
    lc, nc = ndi.label(L == i)
    if nc > 1:
        s = ndi.sum(np.ones_like(lc), lc, range(1, nc + 1))
        L[(lc > 0) & (lc != 1 + int(np.argmax(s)))] = -2
if (L == -2).any():
    _, (iy, ix) = ndi.distance_transform_edt(L < 0, return_indices=True)
    seul = L == -2
    L[seul] = L[iy, ix][seul]
L[gro == 0] = -1
manque = [noms[i] for i in range(len(P)) if not (L == i).any()]
assert not manque, f'communes sans case : {manque} {[reg_graine[noms.index(m)] for m in manque]}'

if os.environ.get('GROLAND_CASES'):                             # aperçu : cases et régions
    np.save(os.environ['GROLAND_CASES'], np.stack([L, np.array(reg_graine + [-1])[L]]))
# Les Isles Coufouë (encart) : une commune à trouver, seule dans sa région, en plusieurs îles
ILES = ('IC', 'Les Isles Coufouë')
L[iles > 0] = len(noms)
noms.append(ILES[1])
codes = [f'GR{i + 1:03d}' for i in range(len(noms))]
# Groville : région où tombe la plus grande part de sa case
dep_de = [reg_codes[k] for k in reg_graine]
dep_de[GV] = GROVILLE[0]                                       # Groville : sa propre région
dep_de.append(ILES[0])
NOM_REG = {d: v[0] for d, v in REGIONS.items()}
NOM_REG[GROVILLE[0]] = GROVILLE[1]
NOM_REG[ILES[0]] = ILES[1]

# ---------------------------------------------------------------- 4. topologie : arcs partagés entre cases


def arcs_de_grille(G):
    """Limites entre étiquettes d'une grille (-1 : dehors) : arcs [(points de coins), (étiquette a, étiquette b)]."""
    h, w = G.shape
    Gp = np.full((h + 2, w + 2), -1, int)
    Gp[1:-1, 1:-1] = G
    aretes = collections.defaultdict(list)                      # coin -> [(autre coin, paire)]
    # arêtes horizontales (entre la ligne y-1 et y) : coins (x, y)-(x+1, y)
    a, b = Gp[:-1, 1:-1], Gp[1:, 1:-1]
    for y, x in zip(*np.nonzero(a != b)):
        p, q = (x, y), (x + 1, y)
        pr = (int(min(a[y, x], b[y, x])), int(max(a[y, x], b[y, x])))
        aretes[p].append((q, pr))
        aretes[q].append((p, pr))
    a, b = Gp[1:-1, :-1], Gp[1:-1, 1:]
    for y, x in zip(*np.nonzero(a != b)):
        p, q = (x, y), (x, y + 1)
        pr = (int(min(a[y, x], b[y, x])), int(max(a[y, x], b[y, x])))
        aretes[p].append((q, pr))
        aretes[q].append((p, pr))
    noeud = {c for c, l in aretes.items() if len(l) != 2}
    vu = set()
    out = []

    def suivre(depart, q, pr):
        pts = [depart, q]
        vu.add(frozenset((depart, q)))
        prec, cur = depart, q
        while cur not in noeud and cur != depart:
            nxt = next((o for o, _ in aretes[cur] if o != prec and frozenset((cur, o)) not in vu), None)
            if nxt is None:
                nxt = next(o for o, _ in aretes[cur] if o != prec)
            vu.add(frozenset((cur, nxt)))
            pts.append(nxt)
            prec, cur = cur, nxt
        return pts

    for c in sorted(noeud):
        for q, pr in aretes[c]:
            if frozenset((c, q)) not in vu:
                out.append((suivre(c, q, pr), pr))
    for c in sorted(aretes):                                    # anneaux sans nœud (case enclavée)
        for q, pr in aretes[c]:
            if frozenset((c, q)) not in vu:
                noeud.add(c)
                out.append((suivre(c, q, pr), pr))
    return out


def lisser(pts, ferme):
    """Escaliers des pixels effacés : moyenne glissante sur 11 points (extrémités fixes ; anneau : en boucle), puis
    Chaikin deux fois ; en unités de carte."""
    p = np.array(pts, float) / U
    if len(p) > 4:
        n = 2                                                   # 5 points : escaliers effacés, crochets gardés
        if ferme:
            q = np.vstack([p[-1 - n:-1], p, p[1:n + 1]])
            p = np.array([q[i:i + 2 * n + 1].mean(0) for i in range(len(p))])
            p[-1] = p[0]
        else:
            q = p.copy()
            for i in range(1, len(p) - 1):
                m = min(n, i, len(p) - 1 - i)
                q[i] = p[i - m:i + m + 1].mean(0)
            p = q
    for _ in range(2):
        if len(p) < 3:
            break
        q = np.empty((2 * (len(p) - 1), 2))
        q[0::2] = 0.75 * p[:-1] + 0.25 * p[1:]
        q[1::2] = 0.25 * p[:-1] + 0.75 * p[1:]
        p = np.vstack([p[:1], q, p[-1:]])
    return p


def dp(p, tol):
    if len(p) <= 2:
        return p
    garde = np.zeros(len(p), bool)
    garde[0] = garde[-1] = True
    pile = [(0, len(p) - 1)]
    while pile:
        i, j = pile.pop()
        if j <= i + 1:
            continue
        a, b = p[i], p[j]
        ab = b - a
        n2 = float(ab @ ab)
        seg = p[i + 1:j] - a
        if n2 == 0:
            d = np.hypot(seg[:, 0], seg[:, 1])
        else:
            d = np.abs(seg[:, 0] * ab[1] - seg[:, 1] * ab[0]) / math.sqrt(n2)
        m = int(np.argmax(d))
        if d[m] > tol:
            garde[i + 1 + m] = True
            pile += [(i, i + 1 + m), (i + 1 + m, j)]
    if garde.sum() == 2 and np.allclose(p[0], p[-1]):            # anneau : au moins 4 points
        garde[len(p) // 3] = garde[2 * len(p) // 3] = True
    return p[garde]


brut = arcs_de_grille(L)
arcs = [(lisser(pts, pts[0] == pts[-1]), pr, (tuple(pts[0]), tuple(pts[-1]))) for pts, pr in brut]
log('arcs :', len(arcs))


def chainer(idxs, arcs=None):
    arcs = arcs if arcs is not None else globals()['arcs']
    bouts = collections.defaultdict(list)
    for i in idxs:
        bouts[arcs[i][2][0]].append(i)
        bouts[arcs[i][2][1]].append(i)
    reste = set(idxs)
    boucles = []
    for i in idxs:
        if i not in reste:
            continue
        reste.discard(i)
        boucle = [i]
        debut, cur = arcs[i][2]
        while cur != debut:
            j = next((j for j in bouts[cur] if j in reste), None)
            if j is None:
                raise SystemExit('boucle non fermée')
            reste.discard(j)
            if arcs[j][2][0] == cur:
                boucle.append(j)
                cur = arcs[j][2][1]
            else:
                boucle.append(~j)
                cur = arcs[j][2][0]
        boucles.append(boucle)
    return boucles


de_case = collections.defaultdict(list)
for i, (_, (a, b), _) in enumerate(arcs):
    for c in (a, b):
        if c >= 0:
            de_case[c].append(i)
boucles = {codes[c]: chainer(v) for c, v in de_case.items()}
dep_arcs = collections.defaultdict(set)
dep_bord = collections.defaultdict(list)
genre = {}                   # 1 : limite de région, 2 : côte (pas de limite de département à part : région = département)
for i, (_, (a, b), _) in enumerate(arcs):
    ds = [dep_de[c] for c in (a, b) if c >= 0]
    for d in set(ds):
        dep_arcs[d].add(i)
        if ds.count(d) == 1:
            dep_bord[d].append(i)
    if a < 0:
        genre[i] = 2
    elif ds[0] != ds[1]:
        genre[i] = 1
dep_boucles = {d: chainer(sorted(v)) for d, v in dep_bord.items()}


def niveau(tol):
    return {i: dp(p, tol) for i, (p, _, _) in enumerate(arcs)}


def encoder(simp, q, cs, deps_liste):
    index, sortie = {}, []
    besoin = sorted({(r if r >= 0 else ~r) for c in cs for l in boucles[c] for r in l}
                    | {i for d in deps_liste for l in dep_boucles[d] for r in l for i in [r if r >= 0 else ~r]})
    for i in besoin:
        plat, px, py = [], None, None
        for x, y in simp[i]:
            qx, qy = int(round(x * q)), int(round(y * q))
            if px is None:
                plat += [qx, qy]
            elif (qx, qy) != (px, py):
                plat += [qx - px, qy - py]
            px, py = qx, qy
        if len(plat) == 2:
            plat += [0, 0]
        index[i] = len(sortie)
        sortie.append(plat)

    def ref(ls):
        return [[index[r] if r >= 0 else ~index[~r] for r in l] for l in ls]

    out_l = {}
    for d in deps_liste:
        genres = [[], [], []]
        for i in sorted(dep_arcs[d]):
            if i in genre:
                genres[genre[i]].append(index[i])
        out_l[d] = genres
    return {'q': q, 'a': sortie, 'c': {c: ref(boucles[c]) for c in cs},
            'd': {d: ref(dep_boucles[d]) for d in deps_liste}, 'l': out_l}


def boite(cs, simp):
    b = [math.inf, math.inf, -math.inf, -math.inf]
    for c in cs:
        for l in boucles[c]:
            for r in l:
                p = simp[r if r >= 0 else ~r]
                b = [min(b[0], p[:, 0].min()), min(b[1], p[:, 1].min()), max(b[2], p[:, 0].max()), max(b[3], p[:, 1].max())]
    return [round(float(v), 1) for v in b]


DATA = os.path.join(JEU, 'data')
os.makedirs(os.path.join(DATA, 'formes'), exist_ok=True)
gros, fin = niveau(0.35), niveau(0.15)
par_dep = collections.defaultdict(list)
for i, c in enumerate(codes):
    par_dep[dep_de[i]].append(c)
grossier = encoder(gros, 10, codes, sorted(par_dep))
grossier['deps'] = {d: boite(cs, gros) for d, cs in sorted(par_dep.items())}
grossier['fine'] = {'tol': 0.15}
with open(os.path.join(DATA, 'formes', 'communes.json'), 'w') as f:
    json.dump(grossier, f, separators=(',', ':'))
for d, cs in sorted(par_dep.items()):
    with open(os.path.join(DATA, 'formes', f'dep-{d}.json'), 'w') as f:
        json.dump(encoder(fin, 40, cs, [d]), f, separators=(',', ':'))


# ---------------------------------------------------------------- carte.json, carte-pdf.json (fond : pays voisins)
def chemin_svg(ls, simp):
    out = []
    for l in ls:
        pts = []
        for r in l:
            p = simp[r if r >= 0 else ~r]
            p = p if r >= 0 else p[::-1]
            pts += p.tolist() if not pts else p[1:].tolist()
        out.append('M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in pts) + 'Z')
    return ''.join(out)


def contours_svg(masque, tol=0.6, aire_min=200):
    m = cv2.morphologyEx(masque.astype(np.uint8), cv2.MORPH_OPEN, k(5))
    cs, _ = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    out = []
    for c in cs:
        if cv2.contourArea(c) < aire_min:
            continue
        p = dp(c.reshape(-1, 2).astype(float) / U, tol)
        out.append('M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in p) + 'Z')
    return ''.join(out)


# couleurs des pays : 5 teintes, deux voisins jamais pareils (le tour du Groland dans l'ordre)
zones_p = sorted(set(pays_lab[(gro == 0) & (encart == 0)].ravel().tolist()) & set(zones))
masques = {z: (pays_lab == z) & (gro == 0) & (encart == 0) for z in zones_p}
vois = {z: {w for w in zones_p if w != z and (cv2.dilate(masques[z].astype(np.uint8), k(9)).astype(bool) & masques[w]).any()}
        for z in zones_p}


def angle(z):
    ys, xs = np.nonzero(masques[z])
    return math.atan2(ys.mean() - 720, xs.mean() - 1050)


teinte = {}
for i, z in enumerate(sorted(zones_p, key=angle)):
    prises = {teinte.get(w) for w in vois[z]}
    teinte[z] = next(t for t in [(i + j) % 5 for j in range(5)] if t not in prises)


def place_nom(masque, lignes, x0, y0):
    """Place et taille (unités) du nom d'un pays : le plus près de sa place dans le livre, tout entier dans le pays."""
    m = masque.astype(np.uint8)
    m[:8, :] = m[-8:, :] = 0
    m[:, :8] = m[:, -8:] = 0
    for fs in [40, 36, 32, 28, 25, 22, 19]:
        e = cv2.erode(m, cv2.getStructuringElement(cv2.MORPH_RECT, (int(0.66 * fs * max(map(len, lignes))) + 16,
                                                                     int(fs * 1.05 * len(lignes)) + 10)))
        if e.any():
            break
    ys, xs = np.nonzero(e)
    j = int(np.argmin((xs - x0) ** 2 + (ys - y0) ** 2))
    return round(xs[j] / U, 1), round(ys[j] / U, 1), round(fs / U, 1)


# contours des pays : arcs partagés (une seule frontière entre deux pays, pas de vide), pays prolongés sous le Groland
# (caché par lui) jusqu'au cadre et à l'encart
grille = np.where(encart > 0, -1, pays_lab)
arcs_p = [(dp(lisser(pts, pts[0] == pts[-1]), 0.5), pr, (tuple(pts[0]), tuple(pts[-1])))
          for pts, pr in arcs_de_grille(grille)]
de_pays = collections.defaultdict(list)
for i, (_, (a, b), _) in enumerate(arcs_p):
    for c in (a, b):
        if c >= 0:
            de_pays[c].append(i)


def chemin_pays(z):
    out = []
    for l in chainer(de_pays[z], arcs_p):
        pts = []
        for r in l:
            q = arcs_p[r if r >= 0 else ~r][0]
            q = q if r >= 0 else q[::-1]
            pts += q.tolist() if not pts else q[1:].tolist()
        out.append('M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in pts) + 'Z')
    return ''.join(out)


fond_pays = []
for z in zones_p:
    item = {'d': chemin_pays(z), 't': teinte[z]}
    if z in pays_de_nom:
        lignes = pays_de_nom[z].split('\n')
        x, y, fs = place_nom(masques[z], lignes, *NOMS_PAYS[pays_de_nom[z]])
        item.update({'nom': lignes, 'x': x, 'y': y, 'fs': fs})
    fond_pays.append(item)
fond = {
    'pays': fond_pays,
    'terre': contours_svg(((L >= 0) & (iles == 0)).astype(np.uint8), 0.4),   # PDF : le Groland en blanc sur les pays
    # cadre seul : les îles sont une commune (sans nom affiché, c'est à trouver)
    'encart': {'d': 'M' + 'L'.join(f'{x / U:.1f},{y / U:.1f}' for x, y in encart_poly) + 'Z'},
}
VB = [0, 0, W / U, H / U]
carte = {'viewBox': VB, 'insets': [],
         'deps': [{'code': d, 'd': chemin_svg(dep_boucles[d], gros)} for d in sorted(par_dep)],
         'regions': [{'code': d, 'd': chemin_svg(dep_boucles[d], gros)} for d in sorted(par_dep)],
         'metro': {'x': 0, 'w': W / U}, 'fond': fond}
with open(os.path.join(DATA, 'carte.json'), 'w') as f:
    json.dump(carte, f, ensure_ascii=False, separators=(',', ':'))
pdf = {'deps': [], 'regions': [], 'outline': [], 'viewBox': VB, 'insets': [], 'fond': fond}
for i, g in genre.items():
    pdf[['deps', 'regions', 'outline'][g]].append([int(round(v * 10)) for v in gros[i].ravel()])
with open(os.path.join(DATA, 'carte-pdf.json'), 'w') as f:
    json.dump(pdf, f, ensure_ascii=False, separators=(',', ':'))

# ---------------------------------------------------------------- communes.json, voisins.json, sql
lignes = []
for i, c in enumerate(codes):
    m = (L == i).astype(np.uint8)
    dt = cv2.distanceTransform(m, cv2.DIST_L2, 5)
    y, x = np.unravel_index(int(np.argmax(dt)), dt.shape)       # point le plus loin des bords (nom, centrage)
    lignes.append([c, noms[i], dep_de[i], 0, round(x / U * 10), round(y / U * 10), None])
data = {
    'source': 'Carte du Groland (livre de Groland, Canal+), relevée à la main ; limites des communes et des régions '
              'imaginées (diagramme de Voronoï déformé)',
    'regions': {d: NOM_REG[d] for d in sorted(par_dep)},
    'deps': {d: [NOM_REG[d], d] for d in sorted(par_dep)},
    'communes': lignes,
}
with open(os.path.join(DATA, 'communes.json'), 'w') as f:
    json.dump(data, f, ensure_ascii=False, separators=(',', ':'))

paires = sorted({(min(a, b), max(a, b)) for _, (a, b), _ in arcs if a >= 0 and b >= 0})
adj = collections.defaultdict(list)
for a, b in paires:
    adj[a].append(b)


def b36(n):
    s, chiffres = '', '0123456789abcdefghijklmnopqrstuvwxyz'
    while True:
        n, r = divmod(n, 36)
        s = chiffres[r] + s
        if not n:
            return s


with open(os.path.join(DATA, 'voisins.json'), 'w') as f:
    json.dump({'n': len(codes), 'v': ';'.join(','.join(b36(j - i) for j in sorted(adj[i])) for i in range(len(codes))).rstrip(';')},
              f, separators=(',', ':'))


def sq(s):
    return "'" + str(s).replace('\\', '\\\\').replace("'", "''") + "'"


with open(os.path.join(JEU, 'sql', 'communes.sql'), 'w', encoding='utf-8') as f:
    f.write('-- Communes du Groland : référentiel (généré par outils/build.py). Base sélectionnée, après setup.sql.\n')
    f.write('SET NAMES utf8mb4;\nINSERT INTO communes (code, nom, dep, pop) VALUES\n')
    f.write(',\n'.join(f'  ({sq(c)}, {sq(noms[i])}, {sq(dep_de[i])}, 0)' for i, c in enumerate(codes)))
    f.write('\nON DUPLICATE KEY UPDATE nom = VALUES(nom), dep = VALUES(dep), pop = VALUES(pop);\n')

log('communes :', len(codes), {d: len(v) for d, v in sorted(par_dep.items())}, 'voisinages :', len(paires))
log('pays voisins :', len(fond_pays), 'nommés :', sum('nom' in p for p in fond_pays))
for nom in ('formes/communes.json', 'carte.json', 'communes.json'):
    log(nom, os.path.getsize(os.path.join(DATA, nom)) // 1000, 'ko')
