#!/usr/bin/env python3
"""Restaurants en commun : construction des données du jeu.

    python3 outils/build.py OSM CADASTRE FOND VERTS

OSM : dossier des exports Overpass (JSON, réponse brute ; plusieurs fichiers possibles, les doublons sont retirés) ;
CADASTRE : dossier des 20 fichiers cadastre-751NN-batiments.json.gz (Etalab) ; FOND : dossier de arrondissements.geojson,
plan-de-voirie-voies-deau.geojson (Ville de Paris) ; VERTS : exports Overpass (out geom) des parcs, jardins, bois,
pelouses, cimetières et plans d'eau. Écrit data/restaurants.json (référentiel), data/carte.json (fond de carte : arrondissements,
eau, espaces verts, îlots),
sql/noms.sql et manuel/rapport.md. Voir README.md.
"""
import collections
import glob
import gzip
import io
import json
import math
import os
import re
import sys
import unicodedata

import contourpy
import numpy as np
from scipy import ndimage
from matplotlib.path import Path
from PIL import Image, ImageDraw

ICI = os.path.dirname(os.path.abspath(__file__))
JEU = os.path.dirname(ICI)

# --- Saisie ----------------------------------------------------------------------------------------------------------
# normaliser() est celle de commun/partie.js (règles de tous les jeux « noms ») ; cle() ajoute ce qui est propre au jeu,
# comme cle() dans assets/jeu.js : « & » = « et », tout ce qui n'est ni lettre ni chiffre ignoré, article facultatif.


def normaliser(s):
    s = s.replace('œ', 'oe').replace('Œ', 'Oe').replace('æ', 'ae').replace('Æ', 'Ae')
    s = unicodedata.normalize('NFKD', s)
    s = ''.join(c for c in s if not unicodedata.category(c).startswith('M')).lower()
    s = re.sub('[​‌‍﻿]', '', s)
    s = re.sub(r"[-‐‑–—'’`./,()]", ' ', s)
    s = re.sub(r'\s+', ' ', s).strip()
    s = re.sub(r'(^| )st(?= |$)', r'\1saint', s)
    s = re.sub(r'(^| )ste(?= |$)', r'\1sainte', s)
    return s


def nettoyer(k):
    """Après normaliser() : « & » = « et », tout ce qui n'est ni lettre ni chiffre devient une espace."""
    k = k.replace('&', ' et ')
    k = ''.join(c if (unicodedata.category(c)[0] in 'LN' or c == ' ') else ' ' for c in k)
    return re.sub(r'\s+', ' ', k).strip()


ARTICLE = re.compile(r'^(le|la|les|l) (?=.)')


def sans_article(k):
    return ARTICLE.sub('', k)


# --- Projection : équirectangulaire locale, en mètres (écart < 0,1 % sur Paris), y vers le bas --------------------------
LON0, LAT0 = 2.2241, 48.9022          # coin nord-ouest du cadre
R = 6371008.8 * math.pi / 180
KX = R * math.cos(math.radians(48.8566))


def proj(lon, lat):
    return (np.asarray(lon) - LON0) * KX, (LAT0 - np.asarray(lat)) * R


def proj_anneau(a):
    a = np.asarray(a, dtype=float)[:, :2]
    x, y = proj(a[:, 0], a[:, 1])
    return np.column_stack([x, y])


def dp(pts, tol):
    """Douglas-Peucker (anneau fermé : premier point = dernier) ; renvoie les points gardés."""
    n = len(pts)
    if n <= 4:
        return pts
    garde = np.zeros(n, bool)
    garde[0] = garde[-1] = True
    # anneau : on coupe aussi au point le plus loin du premier
    loin = int(np.argmax(((pts - pts[0]) ** 2).sum(1)))
    garde[loin] = True
    pile = [(0, loin), (loin, n - 1)]
    while pile:
        i, j = pile.pop()
        if j <= i + 1:
            continue
        a, b = pts[i], pts[j]
        seg = pts[i + 1:j]
        d = b - a
        L = math.hypot(d[0], d[1])
        if L == 0:
            dist = np.hypot(seg[:, 0] - a[0], seg[:, 1] - a[1])
        else:
            dist = np.abs(d[0] * (seg[:, 1] - a[1]) - d[1] * (seg[:, 0] - a[0])) / L
        k = int(np.argmax(dist))
        if dist[k] > tol:
            m = i + 1 + k
            garde[m] = True
            pile.append((i, m))
            pile.append((m, j))
    return pts[garde]


def aire(p):
    x, y = p[:, 0], p[:, 1]
    return 0.5 * (np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))


def encoder(p, sens=None):
    """Anneau → [x0, y0, dx1, dy1, …] en mètres entiers (dernier point = premier : omis). sens : +1 ou -1 pour imposer
    l'orientation (aire signée, y vers le bas), afin que le remplissage « nonzero » fasse des trous des cours."""
    q = np.round(p).astype(int)
    keep = np.ones(len(q), bool)
    keep[1:] = np.any(q[1:] != q[:-1], axis=1)
    q = q[keep]
    if len(q) > 1 and (q[0] == q[-1]).all():
        q = q[:-1]
    if len(q) < 3:
        return None
    if sens is not None and np.sign(aire(q.astype(float))) != sens:
        q = q[::-1]
    out = [int(q[0, 0]), int(q[0, 1])]
    d = np.diff(q, axis=0)
    out.extend(int(v) for v in d.ravel())
    return out


def anneaux(geom):
    if not geom:
        return []
    if geom['type'] == 'Polygon':
        return [geom['coordinates']]
    if geom['type'] == 'MultiPolygon':
        return geom['coordinates']
    return []


# --- Catégories -------------------------------------------------------------------------------------------------------
TYPES = ['restaurant', 'fast_food', 'cafe', 'bar', 'boulangerie', 'patisserie', 'glacier', 'chocolatier']
TYPE_OSM = {('amenity', 'restaurant'): 0, ('amenity', 'fast_food'): 1, ('amenity', 'cafe'): 2,
            ('amenity', 'bar'): 3, ('amenity', 'pub'): 3, ('amenity', 'biergarten'): 3,
            ('shop', 'bakery'): 4, ('shop', 'pastry'): 5, ('amenity', 'ice_cream'): 6, ('shop', 'chocolate'): 7}

# familles de cuisines (valeurs de cuisine=* d'OSM) ; un lieu peut en avoir plusieurs
CUISINES = [
    ('francaise', ['french', 'regional', 'brasserie', 'savoyard', 'auvergne', 'alsatian', 'breton', 'basque',
                   'corsican', 'lyonnaise', 'provencal', 'southwest_france']),
    ('italienne', ['italian', 'pizza', 'italian_pizza', 'pasta', 'neapolitan', 'sicilian', 'sardinian']),
    ('japonaise', ['japanese', 'sushi', 'ramen', 'udon', 'yakitori', 'japanese_curry', 'izakaya', 'donburi',
                   'okonomiyaki', 'onigiri', 'gyoza', 'tonkatsu']),
    ('chinoise', ['chinese', 'cantonese', 'sichuan', 'dim_sum', 'hunan', 'shanghai', 'taiwanese', 'teochew',
                  'hot_pot', 'dumpling', 'dumplings', 'noodle', 'noodles']),
    ('vietthai', ['vietnamese', 'thai', 'pho', 'banh_mi', 'cambodian', 'laotian']),
    ('coreenne', ['korean']),
    ('indienne', ['indian', 'pakistani', 'sri_lankan', 'nepalese', 'bangladeshi', 'tamil']),
    ('libanaise', ['lebanese']),
    ('burger', ['burger']),
    ('kebab', ['kebab']),
    ('crepe', ['crepe', 'crepes', 'galette', 'crêpe']),
    ('bubble_tea', ['bubble_tea']),
    ('africaine', ['african', 'senegalese', 'ethiopian', 'ivorian', 'cameroonian', 'west_african', 'congolese',
                   'malian', 'eritrean', 'nigerian', 'guinean']),
    ('mediterraneenne', ['greek', 'mediterranean']),
    ('mexicaine', ['mexican', 'tex-mex', 'tex_mex']),
]
CUISINE_DE = {v: i for i, (_, vs) in enumerate(CUISINES) for v in vs}

# familles de noms, pour les palmarès (sur la clé, article retiré) : (id, expression, exclusions éventuelles)
PAS_PRENOMS = ('ami amis an baba basilic bogato chouette copain coquille divine eating fiston gusto he hl lcopain '
               'litalien lui mademoiselle mamane mamie mamy meme monsieur moineau nouilles nous orange papa papy plume '
               'plumeau prince prune pulpe santa soi tante tartar tonton trois troquette vous you').split()
# villes, régions et pays étrangers ; pas Anvers, Liège, Louxor, Florence, Cork (stations, rues, salles de Paris,
# prénoms) ni Xian (mot chinois courant)
VILLES = ('rome roma naples napoli milan milano firenze venise venezia turin torino palerme bologne bologna sienne '
          'verone amalfi capri sorrento tokyo osaka kyoto nara sapporo hokkaido nagoya kobe hiroshima fukuoka okinawa '
          'seoul busan pekin beijing shanghai canton hong.kong macao taipei chengdu xi.an wuhan sichuan yunnan hanoi '
          'saigon hue bangkok chiang.mai phnom.penh vientiane singapour kuala.lumpur manille jakarta djakarta bali '
          'bombay mumbai delhi calcutta madras goa kerala jaipur agra benares karachi lahore kaboul teheran ispahan '
          'beyrouth byblos damas alep bagdad jerusalem tel.aviv amman petra istanbul ankara izmir antalya cappadoce '
          'bodrum athenes thessalonique crete mykonos santorin corfou lisbonne lisboa porto madere madrid barcelone '
          'barcelona seville sevilla valence valencia grenade cordoue bilbao ibiza malaga tolede londres london '
          'manchester liverpool dublin galway edimbourg glasgow brooklyn new.york manhattan chicago boston '
          'san.francisco los.angeles miami las.vegas texas nashville new.orleans memphis detroit seattle hollywood '
          'montreal quebec toronto vancouver mexico oaxaca tulum acapulco cancun havane rio sao.paulo bahia '
          'buenos.aires lima cuzco bogota caracas santiago berlin munich hambourg vienne prague budapest varsovie '
          'cracovie moscou kiev odessa tbilissi erevan bakou stockholm oslo copenhague helsinki amsterdam rotterdam '
          'bruxelles bruges geneve zurich bale lausanne berne marrakech fes fez casablanca rabat tanger essaouira '
          'agadir alger oran constantine tunis djerba sfax caire alexandrie dakar abidjan bamako addis.abeba lagos '
          'nairobi zanzibar tombouctou kinshasa douala yaounde tananarive le.cap sydney melbourne tahiti bora.bora'
          ).split()
# animaux ; pas « chicken », « fish », « bœuf », « hot dog » : ce sont des plats
ANIMAUX = ('chats? chatons? chiens? lapins? cochons? ours lions? lionnes? loups? renards? coqs? poules? poulettes? '
           'vaches? veaux chevaux cheval elephants? singes? tigres? chouettes? hiboux hibou canards? oies? poissons? '
           'baleines? requins? zebres? girafes? grenouilles? escargots? abeilles? papillons? souris moutons? chevres? '
           'taureaux taureau buffles? biches? cerfs? sangliers? ecureuils? herissons? tortues? crocodiles? '
           'serpents? dragons? aigles? corbeaux corbeau pigeons? moineaux moineau merles? rossignols? cigales? '
           'fourmis? grillons? homards? crabes? poulpes? pieuvres? dauphins? phoques? pingouins? manchots? '
           'flamants? paons? perroquets? toucans? pandas? koalas? kangourous? chameaux chameau dromadaires? yaks? '
           'lamas? alpagas? pantheres? jaguars? leopards? guepards? gazelles? antilopes? rhinoceros hippopotames? '
           'mouettes? goelands? cygnes? pelicans? faucons? bisons? ane anes dindes? dindons? pintades? cailles? '
           'faisans? lievres? marmottes? blaireaux loutres? castors? morses? bichon caniches? matous? minous? '
           'ibis grues? cigognes? herons? mammouths? licornes? griffons? phenix cat dog pig bear bull fox wolf horse '
           'duck rabbit monkey tiger owl bird cow cock rooster panda tortoise turtle whale shark').split()
FAMILLE_ = ('papa maman mamie mamy mammy mami papi papy pepe meme tonton tata tatie tante oncle cousins? cousines? '
            'freres? soeurs? fils filles? grand.mere grand.pere grands.parents mere pere parrain marraine neveu niece '
            'frangin frangine mama mamma nonna nonno abuela abuelo').split()
def mots(liste):
    return r'(^| )(' + '|'.join(m.replace('.', ' ') for m in liste) + r')( |$)'
FAMILLES = [
    ('cafe', r'^cafe '),
    ('chez', r'^chez (?!(' + '|'.join(PAS_PRENOMS) + r')$)[a-z]+$'),   # Chez + un prénom (un seul mot)
    ('villes', mots(VILLES)),
    ('animaux', mots(ANIMAUX), r'hot dog'),
    ('parente', mots(FAMILLE_), r'(^| )(e|et|sale) pepe( |$)'),
]
# Restaurants étoilés du Guide Michelin 2026 à Paris (127 adresses : liste de Wikipédia,
# https://en.wikipedia.org/wiki/List_of_Michelin-starred_restaurants_in_Paris, nouveautés recoupées avec
# https://www.jds.fr/actu/palmares-guide-michelin-france-2026-1430020_A), sous leur nom dans OpenStreetMap ; absents
# d'OSM (ou introuvables sous un nom sûr), donc pas dans les quêtes : 3 étoiles Plénitude ; 2 étoiles Blanc,
# L'Abysse, L'Oiseau Blanc, L'Orangerie, Sushi Yoshinaga, Table Bruno Verjus ; 1 étoile Aldehyde, Armani Ristorante,
# AT, Bellefeuille, Don Juan II, Episodes, Galanga, Gaya, Geoélia, Hanada, Héritages, Il Carpaccio, Imperial Treasure,
# Irwin, Jacques Faussat, L'Arôme, La Scène Thélème, Le Baudelaire, Lucas Carton, Maison Ruggieri (Palais-Royal ;
# celle d'OSM est dans le 8e), Onor, Oxte, Pavyllon, Pilgrim, Prévelle, Trente-Trois, Zostera ; les homonymes d'OSM
# de L'Oiseau Blanc, L'Orangerie et Galanga sont d'autres lieux (autre arrondissement). Le Pavillon Ledoyen (un seul
# lieu dans OSM) compte pour Alléno Paris (3 étoiles).
# Meilleurs ouvriers de France : boutiques (boulangeries, pâtisseries, glaciers, chocolatiers) tenues par un MOF,
# vérifiées une à une : Arnaud Larher (pâtissier, 2007), Laurent Duchêne (pâtissier, Gault & Millau), Une Glace à
# Paris (Emmanuel Ryon, glacier), La Glacerie (David Wesmaël, glacier), Jean-Paul Hévin (chocolatier, 1986), Patrick
# Roger (chocolatier, 2000), Franck Kestener (2004), Pascal Caffet (pâtissier, 1989), Georges Larnicol (pâtissier,
# 1993), Yves Thuriès (pâtissier 1976, confiseur 1978).
QUETES = [
    ('michelin3', ['Pavillon Ledoyen', "L'Arpège", 'Epicure', 'Kei', 'Le Cinq', 'Gabriel', 'Le Pré Catelan',
                   'Pierre Gagnaire']),
    ('michelin2', ['Alliance', 'Restaurant David Toutain', 'Restaurant Guy Savoy', 'Hakuba', "L'Ambroisie", 'La Scène',
                   'Le Clarence', 'Le Grand Restaurant', 'Le Jules Verne', 'Le Taillevent', 'Maison Rostang', 'Marsan',
                   'Le Meurice Alain Ducasse', 'Virtus']),
    ('michelin1', ['114 Faubourg', 'Accents', 'Aida', 'Agapé', 'Akrame', 'Alain Geaam', 'Amâlia', 'Anne', 'Anona',
                   'Apicius', 'Astrance', 'Auguste', 'Automne', 'Baieta', 'Akiyoshi', 'Comice', 'Contraste', 'Datil',
                   'Divellec', 'ES', 'Espadon', 'FIEF', 'Fleur de Pavé', 'Frédéric Simonin', 'Frenchie', 'Geosmine',
                   'Granite', 'Jin', 'Restaurant Jean Imbert au Plaza Athénée', 'Archeste',
                   "L'Atelier de Joël Robuchon", 'La Grande Cascade', 'Restaurant Lasserre', 'Le Faham', 'George',
                   'Le Tout Paris', "Le Violon d'Ingres", 'Maison Dubois', 'Mallory Gabsi', 'Mavrommatis',
                   'Monsieur Dior', 'Mosuke', 'Nakatani', "Neige d'Été", 'NESO', 'Nhome', 'Nomicos', 'Omar Dhiab',
                   'Origines', "L'Ortensia", 'Pages', 'Pertinence', "Le Pur'", 'Qui Plume la Lune', 'Quinsou',
                   'Relais Louis XIII', 'Restaurant H', 'Septime', 'Shabour', 'Sola', 'Le Solstice', 'Substance',
                   'Sushi B', 'Shunei', 'Tomy & Co', "La Tour d'Argent", 'Restaurant Vaisseau', 'Yoshinori',
                   'Ze Kitchen Galerie', 'Le Sergent recruteur', 'Pantagruel']),
    ('mof', ['Arnaud Larher', 'atelier Arnaud larher', 'Larher', 'Maison Arnaud Larher', 'Laurent Duchêne',
             'Une Glace à Paris', 'La glacerie', 'Jean-Paul Hévin', 'Patrick Roger', 'Franck Kestener', 'Maison Caffet',
             'Maison Georges Larnicol', 'Yves Thuriès', 'Les chocolats Yves Thuriès']),
]
# Noms d'au moins MIN_CHAINE lieux qui ne sont pas des enseignes, vérifiés à la main (22 novembre 2026) : noms communs
# portés par des lieux indépendants (types ou quartiers sans rapport), ou enseigne mêlée à des homonymes indépendants
PAS_CHAINES = {
    'Sakura', 'Boulangerie Pâtisserie', 'Le Rallye', 'Boulangerie', "L'Annexe", "L'Escale", 'La Terrasse', "L'atelier",
    'Le Balto', 'Le Diplomate', 'Le Fontenoy', 'Liberté', 'Le Marigny', 'Le Royal', 'Copains', 'Le Cristal',
    'Restaurant Émeraude', "Saveurs d'Asie", 'Artisan Boulanger Pâtissier', 'Au Bon Coin', 'Café du Théâtre',
    "L'Imprévu", 'Louise', 'Le Lutetia', 'Le Narval', 'Paristanbul', 'La Royale', 'La Source', 'Le Village',
    'Le Week-End', 'Artisan Boulanger', 'Au Métro', 'Café de la Poste', 'La Cantina', 'La Cantine', 'Le Chiquito',
    'Le Comptoir', 'La Crêperie', 'Le Gavroche', 'Le Havane', 'Hokkaido', 'Istanbul Grill', 'Le Lutèce', 'Le Maryland',
    'Le Métro', 'Nagoya', "O' Délices", 'La Place', 'Poké Shop', 'Popotes', 'La Renaissance', 'La Rotonde',
    'Le Saint-Claude', 'Sandwicherie', 'Taj Mahal', 'Traiteur Asiatique',
    # enseignes probables, mais pas vérifiées : retirées dans le doute (demande de l'utilisateur)
    'Cuvée noire', 'Léonie', 'Secco', 'Gana', 'La Parisienne', 'Junk', "Chicken's King", 'Shifu', 'Yatai Ramen',
    'La Taverne de Zhao', 'Lorette', 'Crêperie Elo',
}
# carte : verdure « grande » (vue d'ensemble) à partir de VERT_GRAND m² ; îlots : fermeture de ILOT_R m (comble les
# écarts entre bâtiments de moins de 2 × ILOT_R m, pas les rues), plus petit îlot gardé ILOT_MIN m² ; cases du détail
VERT_GRAND = 2000
ILOT_R = 4
RUE_L = 7          # largeur (m) des rues creusées dans les îlots (FOND/rues.geojson), la même pour toutes
ILOT_MIN = 400
ILOT_TOL = 5.0     # simplification des îlots (m)
LOIN_TOL, LOIN_MIN = 10.0, 1000   # îlots de la vue d'ensemble : simplification (m), plus petit gardé (m²)
VERT_MIN = 500     # plus petit espace vert gardé (m²)
CASE = 1000
MIN_GRANDE = 15   # « grandes chaînes » : noms d'au moins 15 lieux
MIN_CHAINE = 5    # « chaînes » : noms d'au moins 5 lieux


def main(osm_dir, cad_dir, fond_dir, verts_dir):
    rapport = ['# Restaurants en commun : rapport de construction', '']

    # ---- arrondissements
    arr = json.load(open(os.path.join(fond_dir, 'arrondissements.geojson'), encoding='utf-8'))['features']
    arr.sort(key=lambda f: f['properties']['c_ar'])
    arrs = []
    for f in arr:
        rings = [proj_anneau(r) for poly in anneaux(f['geometry']) for r in poly[:1]]
        arrs.append({'c': f['properties']['c_ar'], 'insee': f['properties']['c_arinsee'], 'rings': rings,
                     'path': [Path(r) for r in rings]})
    tous = np.vstack([r for a in arrs for r in a['rings']])
    X1, Y1 = tous.max(0)
    X0, Y0 = tous.min(0)

    def arr_de(xy):
        res = np.full(len(xy), -1)
        for i, a in enumerate(arrs):
            dedans = np.zeros(len(xy), bool)
            for p in a['path']:
                dedans |= p.contains_points(xy)
            res[(res < 0) & dedans] = i
        return res

    # ---- lieux OSM
    E = {}
    for f in sorted(glob.glob(os.path.join(osm_dir, '*.json')) + glob.glob(os.path.join(osm_dir, '*.geojson'))):
        d = json.load(open(f, encoding='utf-8'))
        if 'features' in d:   # export GeoJSON d'overpass-turbo : remis sous la forme d'Overpass
            d = {'osm3s': {'timestamp_osm_base': d.get('timestamp', '?')}, 'elements': [
                {'type': x['id'].split('/')[0], 'id': int(x['id'].split('/')[1]),
                 'lon': x['geometry']['coordinates'][0], 'lat': x['geometry']['coordinates'][1],
                 'tags': {k: v for k, v in x['properties'].items() if not k.startswith('@')}}
                for x in d['features'] if x.get('geometry', {}).get('type') == 'Point']}
        dates = d.get('osm3s', {}).get('timestamp_osm_base', '?')
        rapport.append(f'- {os.path.basename(f)} : {len(d["elements"])} éléments, état d’OSM au {dates}')
        for e in d['elements']:
            E.setdefault((e['type'], e['id']), e)   # un même élément dans deux exports : le premier lu
    # corrections à la main (manuel/ajouts-osm.json) : remplacent l'élément de même identifiant
    ajouts = json.load(open(os.path.join(JEU, 'manuel', 'ajouts-osm.json'), encoding='utf-8'))['elements']
    for e in ajouts:
        E[(e['type'], e['id'])] = e
    rapport.append(f'- manuel/ajouts-osm.json : {len(ajouts)} éléments ajoutés ou corrigés à la main')
    rapport.append(f'- {len(E)} éléments distincts')
    lieux = []
    sans_nom = hors = sans_type = 0
    for (t, i), e in sorted(E.items()):
        tg = e.get('tags', {})
        typ = TYPE_OSM.get(('amenity', tg.get('amenity')))
        if typ is None:
            typ = TYPE_OSM.get(('shop', tg.get('shop')))
        if typ is None:
            sans_type += 1
            continue
        nom = (tg.get('name') or '').strip()
        if not nom:
            sans_nom += 1
            continue
        lon = e.get('lon', e.get('center', {}).get('lon'))
        lat = e.get('lat', e.get('center', {}).get('lat'))
        if tg.get('amenity') == 'cafe' and set(tg.get('cuisine', '').split(';')) & {'tea', 'bubble_tea'} \
                and False:
            pass
        cu = sorted({CUISINE_DE[c.strip().lower()] for c in tg.get('cuisine', '').split(';')
                     if c.strip().lower() in CUISINE_DE})
        lieux.append({'osm': f'{t}/{i}', 'nom': nom, 'lon': lon, 'lat': lat, 'type': typ, 'cu': cu,
                      'cuisine': bool(tg.get('cuisine', '').strip())})
    xy = np.column_stack(proj([l['lon'] for l in lieux], [l['lat'] for l in lieux]))
    a_de = arr_de(xy)
    gardes = []
    for l, p, a in zip(lieux, xy, a_de):
        if a < 0:
            hors += 1
            continue
        l['x'], l['y'], l['arr'] = int(round(p[0])), int(round(p[1])), int(a)
        gardes.append(l)
    lieux = gardes
    rapport += ['', f'- {len(lieux)} lieux gardés ; écartés : {sans_nom} sans nom, {hors} hors de Paris, '
                    f'{sans_type} d’un autre type', '']

    # ---- noms : un nom = tous les lieux qu'une même saisie trouve. Clés d'un lieu : apostrophe tapée comme une espace
    # (« l hotel », ce que donne normaliser()) ou omise (« lhotel »), avec et sans article. Deux lieux qui partagent une
    # clé ont le même nom (union-find) : « La Boul'Ange » et « La Boulange », « Le Comptoir » et « Comptoir ».
    parent = list(range(len(lieux)))

    def racine(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    proprio = {}
    for j, l in enumerate(lieux):
        a = nettoyer(normaliser(l['nom']))
        b = nettoyer(normaliser(re.sub(r"['’`]", '', l['nom'])))
        l['cles'] = {k for k in (a, b, sans_article(a), sans_article(b)) if k}
        for k in l['cles']:
            if k in proprio:
                parent[racine(j)] = racine(proprio[k])
            else:
                proprio[k] = j
    groupes = collections.defaultdict(list)
    for j, l in enumerate(lieux):
        if l['cles']:
            groupes[racine(j)].append(l)
    def cle_tri(ls):
        return min(sans_article(nettoyer(normaliser(l['nom']))) for l in ls)
    ordre = sorted(groupes.values(), key=cle_tri)
    # identifiants stables (manuel/ids.json : clé du nom → identifiant) : les parties en cours y font référence ; un
    # nom nouveau prend le premier identifiant libre, un nom disparu garde le sien (jamais réutilisé)
    f_ids = os.path.join(JEU, 'manuel', 'ids.json')
    ids = json.load(open(f_ids, encoding='utf-8')) if os.path.exists(f_ids) else {}
    suivant = max(ids.values(), default=0) + 1
    nouveaux = []
    for ls in ordre:
        if cle_tri(ls) not in ids:
            ids[cle_tri(ls)] = suivant
            nouveaux.append(cle_tri(ls))
            suivant += 1
    with open(f_ids, 'w', encoding='utf-8') as f:
        json.dump(dict(sorted(ids.items(), key=lambda x: x[1])), f, ensure_ascii=False, indent=0)
        f.write('\n')
    noms = []
    fusions = []
    for ls in ordre:
        i = ids[cle_tri(ls)]
        graphies = collections.Counter(l['nom'] for l in ls)
        n = sorted(graphies.items(), key=lambda g: (-g[1], g[0]))[0][0]
        ks = sorted(set().union(*(l['cles'] for l in ls)), key=lambda k: (len(k), k))
        if len({nettoyer(normaliser(g)) for g in graphies}) > 1:
            fusions.append(' / '.join(sorted(graphies)))
        ls.sort(key=lambda l: (l['arr'], l['y'], l['x']))
        p = []
        for l in ls:
            v = [l['x'], l['y'], l['arr'], l['type']]
            if l['cu']:
                v.append(l['cu'])
            p.append(v)
        # cuisine d'un nom : celle de la majorité de ses lieux dont la cuisine est indiquée dans OSM (quelle qu'elle
        # soit) ; sinon trois O'Tacos étiquetés « mexican », contre 23 « french_tacos », en feraient un mexicain
        connus = [l for l in ls if l['cuisine']]
        cu_nom = [j for j in range(len(CUISINES)) if 2 * sum(1 for l in connus if j in l['cu']) > len(connus)]
        noms.append({'i': i, 'n': n, 'k': ks, 'p': p, '_cu': cu_nom})
    par_id = {n['i']: n for n in noms}
    rapport.append(f'- {len(noms)} noms ; {len(nouveaux)} nouveaux depuis la construction précédente (manuel/ids.json)')
    rapport += ['', f'## Graphies réunies sous un même nom ({len(fusions)})', '',
                'Une même saisie les trouve toutes (article facultatif, apostrophe omise ou tapée comme une espace).', '']
    rapport += ['- ' + f for f in sorted(fusions, key=str.lower)]

    # ---- quêtes
    def ids_si(cond):
        return [n['i'] for n in noms if any(cond(p) for p in n['p'])]

    quart = []
    for i, a in enumerate(arrs):
        b = np.vstack(a['rings'])
        quart.append({'c': a['c'], 'g': ids_si(lambda p, i=i: p[2] == i),
                      'b': [int(b[:, 0].min()), int(b[:, 1].min()), int(b[:, 0].max()), int(b[:, 1].max())],
                      'x': int(round(b[:, 0].mean())), 'y': int(round(b[:, 1].mean()))})
    # centre des étiquettes : point le plus « intérieur » approché par le centre des lieux, sinon de l'emprise
    for q, a in zip(quart, arrs):
        pts = np.array([[p[0], p[1]] for n in noms for p in n['p'] if p[2] == arrs.index(a)])
        if len(pts):
            q['x'], q['y'] = int(np.median(pts[:, 0])), int(np.median(pts[:, 1]))
    types = [{'id': t, 'g': ids_si(lambda p, j=j: p[3] == j)} for j, t in enumerate(TYPES)]
    cuisines = [{'id': c, 'g': [n['i'] for n in noms if j in n['_cu']]} for j, (c, _) in enumerate(CUISINES)]
    for n in noms:
        del n['_cu']
    par_nb = sorted(noms, key=lambda n: (-len(n['p']), n['k'][0]))
    inconnus = PAS_CHAINES - {n['n'] for n in noms}
    assert not inconnus, f'PAS_CHAINES : noms inconnus {inconnus}'
    chaines = [n['i'] for n in par_nb if len(n['p']) >= MIN_CHAINE and n['n'] not in PAS_CHAINES]
    grandes = [i for i in chaines if len(par_id[i]['p']) >= MIN_GRANDE]
    familles = [{'id': f[0], 'g': [n['i'] for n in noms if re.search(f[1], n['k'][0])
                                   and not (len(f) > 2 and re.search(f[2], n['k'][0]))]} for f in FAMILLES]
    # quêtes faites à la main : noms exacts du jeu
    par_nom = {n['n']: n['i'] for n in noms}
    inconnus = {x for _, l in QUETES for x in l if x not in par_nom}
    assert not inconnus, f'QUETES : noms inconnus {inconnus}'
    quetes = [{'id': q, 'g': [par_nom[x] for x in l]} for q, l in QUETES]
    quetes.insert(0, {'id': 'bouillons', 'g': [n['i'] for n in noms if re.match(r'bouillon ', n['k'][0])]})
    rapport += ['', '## Quêtes', '']
    rapport += [f'- {q["c"]}e arrondissement : {len(q["g"])} noms' for q in quart]
    rapport += [f'- type {t["id"]} : {len(t["g"])} noms' for t in types]
    rapport += [f'- cuisine {c["id"]} : {len(c["g"])} noms' for c in cuisines]
    rapport += [f'- famille {f["id"]} : {len(f["g"])} noms' for f in familles]
    rapport += [f'- quête {q["id"]} : ' + ', '.join(par_id[i]['n'] for i in q['g']) for q in quetes]
    rapport += [f'- chaînes (au moins {MIN_CHAINE} lieux) : {len(chaines)} ; grandes chaînes : '
                + ', '.join(f'{par_id[i]["n"]} ({len(par_id[i]["p"])})' for i in grandes)]

    ref = {'noms': noms, 'arrs': quart, 'types': types, 'cuisines': cuisines, 'familles': familles,
           'chaines': chaines, 'grandes': grandes, 'quetes': quetes}
    ecrire_json(os.path.join(JEU, 'data', 'restaurants.json'), ref)

    # ---- fond de carte : arrondissements, eau, verdure
    fond = {'cadre': [int(X0), int(Y0), int(math.ceil(X1)), int(math.ceil(Y1))], 'echelle': 1, 'km': 0.001}
    fond['arrs'] = [[encoder(dp(r, 1.0)) for r in a['rings']] for a in arrs]
    paris = [p for a in arrs for p in a['path']]

    def dans_paris(r):
        c = r.mean(0)
        return any(p.contains_point(c) for p in paris)

    eau = []
    for f in json.load(open(os.path.join(fond_dir, 'plan-de-voirie-voies-deau.geojson'), encoding='utf-8'))['features']:
        for poly in anneaux(f['geometry']):
            for j, r in enumerate(poly):
                e = encoder(dp(proj_anneau(r), 3.0), 1 if j == 0 else -1)
                if e:
                    eau.append(e)
    fond['eau'] = eau
    # ---- verdure et plans d'eau : OpenStreetMap (parcs et jardins de la Ville comme de l'État, bois, pelouses,
    # cimetières ; lacs et bassins). Grands espaces dans carte.json (vue d'ensemble), petits dans les cases de détail.
    vert_grand, vert_petit, eau_osm = [], [], []
    vus = set()
    for f in sorted(glob.glob(os.path.join(verts_dir, '*.json'))):
        for e in json.load(open(f, encoding='utf-8'))['elements']:
            if (e['type'], e['id']) in vus:
                continue
            vus.add((e['type'], e['id']))
            tg = e.get('tags', {})
            est_eau = tg.get('natural') == 'water'
            for ext, trous in polygones_osm(e):
                pe = proj_anneau(ext)
                ae = abs(aire(pe))
                if ae < (500 if est_eau else VERT_MIN) or not dans_paris(pe):
                    continue
                grand = ae >= VERT_GRAND
                anns = [encoder(dp(pe, 3.0), 1)]
                for t in trous:
                    pt = proj_anneau(t)
                    if abs(aire(pt)) >= VERT_MIN:
                        anns.append(encoder(dp(pt, 3.0), -1))
                anns = [x for x in anns if x]
                if est_eau:
                    eau_osm += anns
                elif grand:
                    vert_grand += anns
                else:
                    vert_petit += anns
    fond['eau'] += eau_osm
    fond['vert'] = vert_grand + vert_petit
    rapport += ['', f'- verdure : {len(vert_grand)} grands anneaux, {len(vert_petit)} petits ; eau OSM : {len(eau_osm)}']

    # ---- bâti : îlots seulement (bâtiments réunis par une fermeture morphologique de ILOT_R m, trous bouchés : ce
    # qui est entre les rues), pas les bâtiments un par un. Îlots fins rangés par case de CASE m, îlots simplifiés pour
    # la vue d'ensemble.
    for vieux in glob.glob(os.path.join(JEU, 'data', 'bati', '*')) + [os.path.join(JEU, 'data', 'bati.png')]:
        if os.path.exists(vieux):
            os.remove(vieux)
    if os.path.isdir(os.path.join(JEU, 'data', 'bati')):
        os.rmdir(os.path.join(JEU, 'data', 'bati'))
    yy, xx = np.mgrid[-int(ILOT_R):int(ILOT_R) + 1, -int(ILOT_R):int(ILOT_R) + 1]
    disque = (xx ** 2 + yy ** 2) <= ILOT_R ** 2
    # rues (FOND/rues.geojson, export Overpass des voies « highway », facultatif) : creusées dans les îlots sur RUE_L m,
    # pour que chaque rue se voie même quand la fermeture l'a comblée ; pas les tunnels, voies couvertes, souterraines
    # ni passages sous les immeubles ; places piétonnes (polygones) creusées entières
    rues_l, rues_p = [], []
    f_rues = os.path.join(fond_dir, 'rues.geojson')
    if os.path.exists(f_rues):
        for ft in json.load(open(f_rues, encoding='utf-8'))['features']:
            pr, g = ft['properties'], ft['geometry']
            if pr.get('tunnel') or pr.get('covered') == 'yes' or str(pr.get('layer', '0')).startswith('-'):
                continue
            if g['type'] == 'LineString':
                rues_l.append(proj_anneau(g['coordinates']))
            elif g['type'] == 'Polygon':
                rues_p.append(proj_anneau(g['coordinates'][0]))
    rapport.append(f'- rues creusées dans les îlots : {len(rues_l)} tronçons, {len(rues_p)} places piétonnes')
    ilots = collections.defaultdict(list)   # îlots par case (case « I_J »)
    ilots_loin = []                        # îlots simplifiés pour la vue d'ensemble
    total_b = 0
    for f in sorted(glob.glob(os.path.join(cad_dir, '*.json.gz'))):
        feats = json.load(gzip.open(f, 'rt', encoding='utf-8'))['features']
        exts = []
        for ft in feats:
            for poly in anneaux(ft['geometry']):
                for j, r in enumerate(poly):
                    pr = proj_anneau(r)
                    if abs(aire(pr)) < (8 if j == 0 else 15):
                        continue
                    if j == 0:
                        exts.append(pr)
                        total_b += 1
        # îlots de l'arrondissement : image à 1 m par pixel, fermeture, trous bouchés, contours
        tout = np.vstack(exts)
        x0, y0 = np.floor(tout.min(0)) - 20
        x1, y1 = np.ceil(tout.max(0)) + 20
        im = Image.new('1', (int(x1 - x0) + 1, int(y1 - y0) + 1), 0)
        dr = ImageDraw.Draw(im)
        for r in exts:
            dr.polygon([(x - x0, y - y0) for x, y in r], fill=1)
        m = ndimage.binary_fill_holes(ndimage.binary_closing(np.array(im, bool), structure=disque))
        if rues_l or rues_p:
            rim = Image.new('1', im.size, 0)
            rdr = ImageDraw.Draw(rim)
            for r in rues_l:
                if r[:, 0].max() < x0 or r[:, 0].min() > x1 or r[:, 1].max() < y0 or r[:, 1].min() > y1:
                    continue
                pts = [(x - x0, y - y0) for x, y in r]
                rdr.line(pts, fill=1, width=RUE_L, joint='curve')
                for x, y in (pts[0], pts[-1]):
                    rdr.ellipse((x - RUE_L / 2, y - RUE_L / 2, x + RUE_L / 2, y + RUE_L / 2), fill=1)
            for r in rues_p:
                if r[:, 0].max() < x0 or r[:, 0].min() > x1 or r[:, 1].max() < y0 or r[:, 1].min() > y1:
                    continue
                rdr.polygon([(x - x0, y - y0) for x, y in r], fill=1)
            m &= ~np.array(rim, bool)
        lab, n = ndimage.label(m)
        tailles = ndimage.sum(m, lab, range(1, n + 1))
        m = np.isin(lab, 1 + np.where(tailles >= ILOT_MIN)[0])
        for ligne in contourpy.contour_generator(z=m.astype(np.float32), line_type='Separate').lines(0.5):
            pl = ligne + [x0, y0]
            ai = abs(aire(pl))
            if ai >= ILOT_MIN:
                e = encoder(dp(pl, ILOT_TOL), 1)
                if e:
                    ilots[f'{e[0] // CASE}_{e[1] // CASE}'].append(e)
            if ai >= LOIN_MIN:
                e = encoder(dp(pl, LOIN_TOL), 1)
                if e:
                    ilots_loin.append(e)
    fond['ilots'] = ilots
    fond['ilots_loin'] = ilots_loin
    fond['case'] = CASE
    rapport += [f'- bâtiments : {total_b} ; îlots : {sum(map(len, ilots.values()))} ({len(ilots_loin)} de loin)']
    ecrire_json(os.path.join(JEU, 'data', 'carte.json'), fond)

    # ---- SQL
    with open(os.path.join(JEU, 'sql', 'noms.sql'), 'w', encoding='utf-8') as s:
        s.write('-- Référentiel des noms de Restaurants en commun, généré par outils/build.py. Ne pas modifier à la '
                'main.\n-- Réimporter met à jour les noms existants et ajoute les nouveaux ; rien n\'est supprimé.\n'
                '-- À importer par l\'onglet « Importer » de phpMyAdmin (pas par copier-coller dans l\'onglet SQL).\n'
                'SET NAMES utf8mb4;\n')
        for k in range(0, len(noms), 500):
            lot = noms[k:k + 500]
            s.write('INSERT INTO noms (id, nom) VALUES\n')
            s.write(',\n'.join("  (%d, '%s')" % (n['i'], n['n'][:150].replace('\\', '\\\\').replace("'", "''"))
                               for n in lot))
            s.write('\nON DUPLICATE KEY UPDATE nom = VALUES(nom);\n')
    with open(os.path.join(JEU, 'manuel', 'rapport.md'), 'w', encoding='utf-8') as r:
        r.write('\n'.join(rapport) + '\n')
    print('\n'.join(rapport[:12]))
    for nom in ('restaurants.json', 'carte.json'):
        print(nom, os.path.getsize(os.path.join(JEU, 'data', nom)))


def assembler(chemins):
    """Chemins OSM (listes de [lon, lat]) → anneaux fermés, en les raboutant par leurs extrémités."""
    restes = [list(c) for c in chemins if len(c) >= 2]
    anneaux_ = []
    while restes:
        r = restes.pop()
        while r[0] != r[-1]:
            for k, c in enumerate(restes):
                if c[0] == r[-1]:
                    r += c[1:]
                elif c[-1] == r[-1]:
                    r += c[::-1][1:]
                elif c[-1] == r[0]:
                    r = c + r[1:]
                elif c[0] == r[0]:
                    r = c[::-1] + r[1:]
                else:
                    continue
                restes.pop(k)
                break
            else:
                break   # anneau ouvert (membre hors de la zone téléchargée) : fermé tel quel
        if len(r) >= 4:
            anneaux_.append(r)
    return anneaux_


def polygones_osm(e):
    """Élément OSM (out geom) → [(extérieur, [trous])], anneaux en [lon, lat]."""
    pt = lambda g: [[q['lon'], q['lat']] for q in g]
    if e['type'] == 'way':
        g = pt(e.get('geometry', []))
        return [(g, [])] if len(g) >= 4 and g[0] == g[-1] else []
    if e['type'] != 'relation':
        return []
    membres = [m for m in e.get('members', []) if m.get('type') == 'way' and m.get('geometry')]
    ext = assembler([pt(m['geometry']) for m in membres if m.get('role') != 'inner'])
    trous = assembler([pt(m['geometry']) for m in membres if m.get('role') == 'inner'])
    res = [(x, []) for x in ext]
    chemins = [Path(np.array(x)) for x in ext]
    for t in trous:
        for (x, ts), c in zip(res, chemins):
            if c.contains_point(t[0]):
                ts.append(t)
                break
    return res


def ecrire_json(chemin, d):
    with open(chemin, 'w', encoding='utf-8') as f:
        json.dump(d, f, ensure_ascii=False, separators=(',', ':'))


if __name__ == '__main__':
    main(*sys.argv[1:5])
