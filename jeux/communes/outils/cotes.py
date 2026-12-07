"""Quêtes des côtes (groupe « Côtes » de assets/pays.js) : écrit le bloc COTES de pays.js entre ses deux marqueurs.

    python3 jeux/communes/outils/cotes.py

Source : outils/source/typo_loilitt.xlsx (Observatoire des territoires, « Loi littoral : classement des communes »,
géographie 2026 ; C = commune classée : mer, estuaire ou lac, sans distinction).
Une commune est côtière si elle est classée, dans un département de la côte de la métropole (pas la Corse ni
l'outre-mer, pas les lacs de Savoie), sur le continent (pas les îles : composante de communes voisines la plus grande)
et si son contour touche le bord de la carte de France (data/formes : arcs de côte), ce qui écarte l'amont des
estuaires. Mers (limites de l'Organisation hydrographique internationale) : mer du Nord jusqu'au phare de Walde (Marck),
Manche jusqu'à l'île Vierge (Plouguerneau), Atlantique jusqu'à Hendaye, Méditerranée. Côtes nommées : limites des
articles de Wikipédia (fr), seulement les côtes les plus connues.
"""
import collections
import json
import os
import re

import openpyxl

ICI = os.path.dirname(os.path.abspath(__file__))
JEU = os.path.dirname(ICI)
f = json.load(open(os.path.join(JEU, 'data', 'formes', 'communes.json')))
rows = json.load(open(os.path.join(JEU, 'data', 'communes.json')))['communes']
C = {r[0]: r for r in rows}
rang = {r[0]: i for i, r in enumerate(rows)}
cote_arcs = set()
for ks in f['l'].values():
    cote_arcs |= set(ks[2])
wb = openpyxl.load_workbook(os.path.join(ICI, 'source', 'typo_loilitt.xlsx'), read_only=True)
classees = {r[0] for r in list(wb['Data'].iter_rows(values_only=True))[5:] if r[2] == 'C'}

# continent : plus grande composante de communes voisines
v = json.load(open(os.path.join(JEU, 'data', 'voisins.json')))['v'].split(';')
adj = collections.defaultdict(set)
for i, s in enumerate(v):
    for t in filter(None, s.split(',')):
        j = i + int(t, 36)
        adj[i].add(j)
        adj[j].add(i)
comp = [-1] * len(rows)
tailles = []
for i in range(len(rows)):
    if comp[i] >= 0:
        continue
    pile, n = [i], 0
    comp[i] = len(tailles)
    while pile:
        x = pile.pop()
        n += 1
        for y in adj[x]:
            if comp[y] < 0:
                comp[y] = comp[i]
                pile.append(y)
    tailles.append(n)
continent = max(range(len(tailles)), key=lambda k: tailles[k])

DEPS = {'59', '62', '80', '76', '27', '14', '50', '35', '22', '29', '56', '44', '85', '17', '33', '40', '64',
        '66', '11', '34', '30', '13', '83', '06'}
ok = {c for c in classees if c in C and C[c][2] in DEPS and comp[rang[c]] == continent}
cote = sorted(c for c, ls in f['c'].items() if c in ok and any((r if r >= 0 else ~r) in cote_arcs for l in ls for r in l))
par_nom = {C[c][1]: c for c in ok}


def x(n):
    return C[par_nom[n]][4]


def y(n):
    return C[par_nom[n]][5]


def mer(c):
    d, cx, cy = C[c][2], C[c][4], C[c][5]
    if d == '59' or (d == '62' and cx >= x('Marck')):
        return 'nord'
    if d in ('62', '80', '76', '27', '14', '50', '35', '22'):
        return 'manche'
    if d == '29':      # nord du Finistère à l'est de l'île Vierge : Manche
        return 'manche' if cx >= x('Plouguerneau') and cy <= y('Plouguerneau') + 60 else 'atlantique'
    if d in ('56', '44', '85', '17', '33', '40', '64'):
        return 'atlantique'
    return 'mediterranee'


def dep(*ds):
    return [c for c in cote if C[c][2] in ds]


def liste(*noms):          # communes citées par l'article (classées, sur le continent, même en estuaire)
    return [par_nom[n] for n in noms]


ESTUAIRE_SEINE = ("Gonfreville-l'Orcher", 'Oudalle', 'Rogerville', 'Sandouville', "Saint-Vigor-d'Ymonville")
QUETES = [
    ('Mer du Nord', 'North Sea', [c for c in cote if mer(c) == 'nord']),
    ('Manche', 'English Channel', [c for c in cote if mer(c) == 'manche']),
    ('Atlantique', 'Atlantic', [c for c in cote if mer(c) == 'atlantique']),
    ('Méditerranée', 'Mediterranean', [c for c in cote if mer(c) == 'mediterranee']),
    # de Bray-Dunes à la baie d'Authie (Pôle métropolitain Côte d'Opale)
    ("Côte d'Opale", 'Opal Coast', dep('59', '62')),
    # du Havre au Tréport, sans l'estuaire de la Seine
    ("Côte d'Albâtre", 'Alabaster Coast', [c for c in dep('76') if C[c][1] not in ESTUAIRE_SEINE]),
    ('Côte Fleurie', 'Côte Fleurie', liste('Honfleur', 'Villerville', 'Trouville-sur-Mer', 'Deauville', 'Benerville-sur-Mer',
                                          'Blonville-sur-Mer', 'Villers-sur-Mer', 'Houlgate', 'Dives-sur-Mer', 'Cabourg',
                                          'Varaville', 'Merville-Franceville-Plage', 'Sallenelles')),
    ('Côte de Nacre', 'Côte de Nacre', liste('Courseulles-sur-Mer', 'Bernières-sur-Mer', 'Saint-Aubin-sur-Mer',
                                             'Langrune-sur-Mer', 'Luc-sur-Mer', 'Lion-sur-Mer', 'Hermanville-sur-Mer',
                                             'Colleville-Montgomery', 'Ouistreham')),
    # de la pointe du Grouin (Cancale) au cap Fréhel
    ("Côte d'Émeraude", 'Emerald Coast', liste('Cancale', 'Saint-Coulomb', 'Saint-Malo', 'Dinard', 'Saint-Lunaire',
                                               'Saint-Briac-sur-Mer', 'Lancieux', 'Saint-Jacut-de-la-Mer',
                                               'Saint-Cast-le-Guildo', 'Fréhel', 'Plévenon')),
    ('Côte de Granit rose', 'Pink Granite Coast', liste('Perros-Guirec', 'Trégastel', 'Pleumeur-Bodou', 'Trébeurden')),
    ("Côte d'Amour", "Côte d'Amour", liste('Saint-Nazaire', 'Pornichet', 'La Baule-Escoublac', 'Le Pouliguen',
                                           'Le Croisic', 'Batz-sur-Mer', 'Guérande', 'La Turballe', 'Piriac-sur-Mer',
                                           'Mesquer')),
    # de l'estuaire de la Gironde à celui de l'Adour, bassin d'Arcachon compris
    ("Côte d'Argent", 'Silver Coast', dep('33', '40')),
    # d'Anglet à la Bidassoa
    ('Côte basque', 'Basque Coast', dep('64')),
    ('Côte Vermeille', 'Vermilion Coast', liste('Collioure', 'Port-Vendres', 'Banyuls-sur-Mer', 'Cerbère')),
    # littoral du Var et des Alpes-Maritimes
    ("Côte d'Azur", "Côte d'Azur", dep('83', '06')),
]
lignes = ['  // ---- généré par outils/cotes.py : ne pas modifier à la main ----',
          '  const COTES = [']
for fr, en, cs in QUETES:
    lignes.append(f"    [{json.dumps(fr, ensure_ascii=False)}, {json.dumps(en, ensure_ascii=False)}, '{' '.join(sorted(cs))}'],")
    print(f'{fr} : {len(cs)}')
lignes += ['  ];', '  // ---- fin du bloc généré ----']
p = os.path.join(JEU, 'assets', 'pays.js')
s = open(p).read()
s = re.sub(r'  // ---- généré par outils/cotes.py.*?  // ---- fin du bloc généré ----', lambda m: '\n'.join(lignes), s, flags=re.S)
open(p, 'w').write(s)
