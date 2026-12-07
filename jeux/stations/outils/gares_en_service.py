"""Gares en service : une entrée par (ligne, gare), depuis les jeux IDFM.

Usage : python3 outils/gares_en_service.py <dossier des sources> <sortie.json>

Entrées :
  arrets-lignes.csv                  arrêts desservis par chaque ligne (IDFM)
  emplacement-des-gares-idf.geojson  une position par gare et par ligne, avec le nom de la gare, son
                                     sous-titre, et les noms de zone d'arrêt (ZdA) et de zone de correspondance (ZdC)
  traces-du-reseau-ferre-idf.geojson tracés, pour la couleur officielle des lignes
"""
import collections
import csv
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import MODES, distance_m, normaliser  # noqa: E402

# Noms d'affichage des lignes dont le nom court IDFM n'est pas celui qu'on écrit.
LIBELLES = {'3B': '3bis', '7B': '7bis', 'ORLYVAL': 'Orlyval', 'CDG VAL': 'CDGVAL', 'FUN': 'Funiculaire'}


def charger(src):
    """Renvoie {'lignes', 'arrets', 'non_rattaches'}."""
    lignes_csv = list(csv.DictReader(open(os.path.join(src, 'arrets-lignes.csv'), encoding='utf-8-sig'),
                                     delimiter=';'))
    couleurs = {}
    for f in json.load(open(os.path.join(src, 'traces-du-reseau-ferre-idf.geojson')))['features']:
        p = f['properties']
        if p.get('colourweb_hexa'):
            couleurs[p['idrefligc']] = '#' + p['colourweb_hexa'].lower()

    # 1. Arrêts par (ligne, nom) ; un même nom sur une ligne peut désigner plusieurs quais
    #    (un par sens) : on les regroupe s'ils sont à moins de 600 m.
    lignes = {}
    paquets = collections.defaultdict(list)
    for r in lignes_csv:
        mode = MODES.get(r['mode'])
        if not mode:
            continue
        lid = r['shortName']
        code = r['route_id'].split(':')[1]
        lignes[lid] = {'id': lid, 'nom': LIBELLES.get(lid, lid), 'mode': mode, 'code': code,
                       'couleur': couleurs.get(code)}
        pos = (float(r['stop_lon']), float(r['stop_lat']))
        groupes = paquets[(lid, r['stop_name'])]
        for g in groupes:
            if distance_m(g['pos'][0], pos) < 600:
                g['pos'].append(pos)
                g['ids'].append(r['stop_id'])
                break
        else:
            groupes.append({'pos': [pos], 'ids': [r['stop_id']], 'commune': r['Nom_commune'],
                            'insee': r['Code_insee']})

    arrets = []
    for (lid, nom), groupes in paquets.items():
        for g in groupes:
            lon = sum(p[0] for p in g['pos']) / len(g['pos'])
            lat = sum(p[1] for p in g['pos']) / len(g['pos'])
            arrets.append({'ligne': lid, 'nom': nom, 'lon': lon, 'lat': lat, 'commune': g['commune'],
                           'insee': g['insee'], 'ids': sorted(set(g['ids'])), 'autres_noms': [], 'noms_officiels': [],
                           'zdc': None, 'nom_zdc': None})

    # 2. Noms et zones de correspondance d'emplacement-des-gares, rattachés par ligne et proximité.
    par_code = collections.defaultdict(list)
    for a in arrets:
        par_code[lignes[a['ligne']]['code']].append(a)
    non_rattaches = []
    for f in json.load(open(os.path.join(src, 'emplacement-des-gares-idf.geojson')))['features']:
        p = f['properties']
        cands = par_code.get(p['idrefligc'])
        if not cands:
            continue
        pos = (p['geo_point_2d']['lon'], p['geo_point_2d']['lat'])
        best = min(cands, key=lambda a: distance_m((a['lon'], a['lat']), pos))
        d = distance_m((best['lon'], best['lat']), pos)
        if d > 700:
            non_rattaches.append((p['res_com'], p['nom_gares'], round(d)))
            continue
        best['zdc'] = p['id_ref_zdc']
        best['nom_zdc'] = p['nom_zdc']
        # Noms officiels de la gare dans ce jeu : nom de la gare, avec son sous-titre s'il en a un (« Denfert-Rochereau
        # (Colonel Rol Tanguy) » : sous-titre facultatif), nom de la zone d'arrêt, nom de la zone de correspondance.
        # « NC » = non communiqué. Le tri entre eux (doublons, noms déjà pris, ambigus) se fait dans build_gares.
        sous = (p.get('nom_so_gar') or '').strip()
        candidats = [(p['nom_gares'], 'gare')]
        if sous and p['nom_gares']:
            candidats.append((f"{p['nom_gares']} ({sous})", 'gare + sous-titre'))
        candidats += [(p['nom_zda'], 'zone d’arrêt'), (p['nom_zdc'], 'zone de correspondance')]
        for n, source in candidats:
            n = (n or '').strip()
            if not n or n == 'NC' or normaliser(n) == normaliser(best['nom']):
                continue
            if all(x['nom'] != n for x in best['noms_officiels']):
                best['noms_officiels'].append({'nom': n, 'source': source})
            if n not in best['autres_noms']:
                best['autres_noms'].append(n)

    # Sous-titres officiels du pôle (nom_so_gar, rattaché au nom de la gare) : « Porte de Clichy » + « Tribunal de Paris ».
    sous_titres = collections.defaultdict(set)
    for f in json.load(open(os.path.join(src, 'emplacement-des-gares-idf.geojson')))['features']:
        p = f['properties']
        if p.get('nom_so_gar') and p.get('nom_gares') and p.get('id_ref_zdc'):
            sous_titres[p['id_ref_zdc']].add((p['nom_gares'], p['nom_so_gar'].strip()))
    for a in arrets:
        a['sous_titres'] = sorted(sous_titres.get(a['zdc'], ())) if a['zdc'] else []

    return {'lignes': lignes, 'arrets': arrets, 'non_rattaches': non_rattaches}


if __name__ == '__main__':
    d = charger(sys.argv[1])
    json.dump(d, open(sys.argv[2], 'w'), ensure_ascii=False, indent=1)
    print(len(d['lignes']), 'lignes,', len(d['arrets']), 'arrêts (ligne, gare),', len(d['non_rattaches']),
          'points d’emplacement non rattachés')
