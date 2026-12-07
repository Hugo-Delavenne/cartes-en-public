"""Surface des contours de communes (GeoJSON en longitude/latitude WGS84), en hectares.

Chaque polygone est projeté en Lambert azimutale équivalente sur l'ellipsoïde GRS80 / WGS84,
centrée sur le polygone : cette projection conserve les aires, l'aire plane du polygone projeté
est donc celle du polygone sur l'ellipsoïde (aux côtés près, droits dans la projection).
Formules : J. P. Snyder, Map Projections — A Working Manual, USGS Professional Paper 1395 (1987),
§ 24, p. 187-190 (https://doi.org/10.3133/pp1395).
"""
import math

A = 6378137.0                    # demi-grand axe (m)
F = 1 / 298.257222101            # aplatissement GRS80
E2 = F * (2 - F)
E = math.sqrt(E2)


def _q(phi):
    s = math.sin(phi)
    return (1 - E2) * (s / (1 - E2 * s * s) - (1 / (2 * E)) * math.log((1 - E * s) / (1 + E * s)))


QP = _q(math.pi / 2)
RQ = A * math.sqrt(QP / 2)


def _beta(phi):
    return math.asin(max(-1.0, min(1.0, _q(phi) / QP)))


def _ring_area(ring, lam0, phi0, b0, d):
    sb0, cb0 = math.sin(b0), math.cos(b0)
    pts = []
    for lon, lat in ring:
        lam = math.radians(lon) - lam0
        b = _beta(math.radians(lat))
        sb, cb, cl = math.sin(b), math.cos(b), math.cos(lam)
        k = RQ * math.sqrt(2 / (1 + sb0 * sb + cb0 * cb * cl))
        pts.append((k * d * cb * math.sin(lam), (k / d) * (cb0 * sb - sb0 * cb * cl)))
    s = 0.0
    for (x1, y1), (x2, y2) in zip(pts, pts[1:] + pts[:1]):
        s += x1 * y2 - x2 * y1
    return abs(s) / 2


def polygon_area_m2(poly):
    """Polygone GeoJSON (anneau extérieur puis trous) -> m²."""
    outer = poly[0]
    lon0 = sum(p[0] for p in outer) / len(outer)
    lat0 = sum(p[1] for p in outer) / len(outer)
    phi0, lam0 = math.radians(lat0), math.radians(lon0)
    b0 = _beta(phi0)
    d = A * math.cos(phi0) / (math.sqrt(1 - E2 * math.sin(phi0) ** 2) * RQ * math.cos(b0))
    area = _ring_area(outer, lam0, phi0, b0, d)
    for hole in poly[1:]:
        area -= _ring_area(hole, lam0, phi0, b0, d)
    return area


def geometry_area_ha(geom):
    polys = [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates']
    return sum(polygon_area_m2(p) for p in polys) / 1e4
