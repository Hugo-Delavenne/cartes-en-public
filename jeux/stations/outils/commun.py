"""Fonctions partagées par les scripts de construction des données."""
import math
import re
import unicodedata

# Modes de arrets-lignes.csv gardés (bus et TER exclus).
MODES = {
    'Metro': 'metro',
    'RapidTransit': 'rer',
    'LocalTrain': 'train',
    'Tramway': 'tram',
    'RailShuttle': 'val',
    'CableWay': 'cable',
    'Funicular': 'funiculaire',
}


def normaliser(nom):
    """Clé de comparaison : casse, accents, tirets, apostrophes et points ignorés ; St/Ste = Saint/Sainte."""
    s = nom.replace('œ', 'oe').replace('Œ', 'Oe').replace('æ', 'ae').replace('Æ', 'Ae')
    s = unicodedata.normalize('NFKD', s)
    s = ''.join(c for c in s if not unicodedata.combining(c)).lower()
    s = re.sub('[\u200b\u200c\u200d\ufeff]', '', s)
    s = re.sub(r"[-‐‑–—'’`./,()]", ' ', s)
    s = re.sub(r'\s+', ' ', s).strip()
    s = re.sub(r'\bst\b', 'saint', s)
    s = re.sub(r'\bste\b', 'sainte', s)
    return s


def formes_acceptees(nom):
    """Clés acceptées pour un nom : le nom complet et, s'il a un sous-titre entre parenthèses, le nom sans lui."""
    cles = {normaliser(nom.replace('(', ' ').replace(')', ' '))}
    sans = re.sub(r'\s*\([^)]*\)', '', nom).strip()
    if sans and sans != nom:
        cles.add(normaliser(sans))
    return cles


def distance_m(a, b):
    """Distance en mètres entre deux points (lon, lat), approximation équirectangulaire."""
    lat = math.radians((a[1] + b[1]) / 2)
    dx = math.radians(b[0] - a[0]) * math.cos(lat)
    dy = math.radians(b[1] - a[1])
    return 6371000 * math.hypot(dx, dy)


def lambert93(lon, lat):
    """Projection conique conforme de Lambert, paramètres de Lambert-93 (EPSG:2154, ellipsoïde GRS80), en mètres.
    Formules : J. P. Snyder, Map Projections — A Working Manual, USGS PP 1395, 1987, § 15."""
    a, f = 6378137.0, 1 / 298.257222101
    e = math.sqrt(2 * f - f * f)
    p0, p1, p2, l0 = map(math.radians, (46.5, 49.0, 44.0, 3.0))

    def m(p):
        return math.cos(p) / math.sqrt(1 - (e * math.sin(p)) ** 2)

    def t(p):
        return math.tan(math.pi / 4 - p / 2) / ((1 - e * math.sin(p)) / (1 + e * math.sin(p))) ** (e / 2)

    n = (math.log(m(p1)) - math.log(m(p2))) / (math.log(t(p1)) - math.log(t(p2)))
    F = m(p1) / (n * t(p1) ** n)
    r0 = a * F * t(p0) ** n
    phi, lam = math.radians(lat), math.radians(lon)
    r = a * F * t(phi) ** n
    th = n * (lam - l0)
    return 700000 + r * math.sin(th), 6600000 + r0 - r * math.cos(th)
