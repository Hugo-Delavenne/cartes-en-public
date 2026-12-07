"""Référentiel du jeu : noms à trouver, lignes, positions.

Usage : python3 outils/build_gares.py <sources> <manuel/futur.json> <sortie.json> [rapport.md]

Un nom = toutes les gares dont le nom normalisé est le même (casse, accents, tirets, apostrophes ignorés ;
sous-titre entre parenthèses facultatif). Il valide toutes les lignes de ces gares.
"""
import collections
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import distance_m, formes_acceptees, normaliser  # noqa: E402
import gares_en_service  # noqa: E402

ICI = os.path.dirname(os.path.abspath(__file__))
ORDRE_MODES = ['metro', 'rer', 'train', 'tram', 'val', 'funiculaire', 'cable']


def cle_principale(nom):
    return normaliser(nom.replace('(', ' ').replace(')', ' '))


def charger_noms_manuels():
    return json.load(open(os.path.join(ICI, '..', 'manuel', 'noms.json')))


def sous_titre_officiel(a):
    """Nom d'arrêt fait du nom de la gare suivi de son sous-titre officiel (« Porte de Clichy - Tribunal de Paris » :
    gare « Porte de Clichy », sous-titre « Tribunal de Paris » dans « Emplacement des gares ») : le sous-titre est mis
    entre parenthèses, donc facultatif, comme sur les plans. La gare rejoint alors celle qui porte le nom sans sous-titre
    (le métro Porte de Clichy). Séparateur : espace ou tiret. Le reste doit être le sous-titre, ou commencer par le même
    mot (« Parc des Expositions » pour « Parc des Expositions de Paris », « Hôpital Européen G. Pompidou »)."""
    if '(' in a['nom']:
        return
    na = normaliser(a['nom'])
    for gare, so in a.get('sous_titres', []):
        ng, ns = normaliser(gare), normaliser(so)
        if not ng or na == ng or not na.startswith(ng + ' '):
            continue
        reste = na[len(ng) + 1:]
        if reste == ns or reste.split()[0] == ns.split()[0]:
            # coupe dans le nom d'origine (accents et casse gardés) : autant de mots que le nom de la gare
            mots = re.split(r'(\s+-\s+|\s+)', a['nom'])
            n = len(ng.split())
            pris, i = 0, 0
            while i < len(mots) and pris < n:
                if mots[i].strip() and mots[i].strip() != '-':
                    pris += len(normaliser(mots[i]).split())
                i += 1
            tete = ''.join(mots[:i]).strip()
            queue = ''.join(mots[i:]).strip().lstrip('-').strip()
            if normaliser(tete) == ng and queue:
                a['sous_titre_avant'] = a['nom']
                a['nom'] = f'{tete} ({queue})'
            return


def charger_en_service(src):
    """Arrêts en service. Noms acceptés : tous les noms officiels d'IDFM pour la gare, quelle que soit la source : nom de
    l'arrêt (« Arrêts et lignes ») ; dans « Emplacement des gares », nom de la gare (avec son sous-titre, facultatif),
    nom de la zone d'arrêt et nom de la zone de correspondance. Sauf les anciens noms refusés dans manuel/noms.json ;
    un nom qui est déjà celui d'une autre gare, ou que plusieurs gares revendiquent, est écarté au regroupement.
    manuel/noms.json peut aussi remplacer le nom affiché d'un arrêt (« Gare de Bellevue » → « Bellevue ») : l'ancien
    reste accepté."""
    d = gares_en_service.charger(src)
    # Arrêts techniques (T13 « Saint-Cyr - voie 2 ») : même gare qu'« Saint-Cyr ».
    d['arrets'] = [a for a in d['arrets'] if not re.search(r' - voie \d+$', a['nom'])]
    man = charger_noms_manuels()
    connus = {a['nom'] for a in d['arrets']}
    for nom in list(man['renommer']) + list(man['refuser']):
        if nom not in connus:
            raise SystemExit(f'manuel/noms.json : arrêt inconnu « {nom} »')
    for a in d['arrets']:
        sous_titre_officiel(a)
        # un ancien nom est refusé sous toutes ses formes (« Porte de Thiais (Marché International) » aussi)
        refus = set().union(set(), *(formes_acceptees(x) for x in man['refuser'].get(a['nom'], [])))
        a['acceptes'] = [x['nom'] for x in a['noms_officiels'] if not (formes_acceptees(x['nom']) & refus)]
        a['sources'] = {x['nom']: x['source'] for x in a['noms_officiels']}
        if a['nom'] in man['renommer']:
            nouveau = man['renommer'][a['nom']]
            a['acceptes'] = [n for n in a['acceptes'] if normaliser(n) != normaliser(nouveau)] + [a['nom']]
            a['sources'][a['nom']] = 'arrêt'
            a['nom'] = nouveau
    return d


def points_osm(src):
    pts = {}
    for f in json.load(open(os.path.join(src, 'export-1.geojson')))['features']:
        p, g = f['properties'], f['geometry']
        if g['type'] == 'Point' and p.get('name'):
            pts.setdefault(p['name'], g['coordinates'])
    return pts


def traces_osm(src):
    """Tronçons OSM des lignes du Grand Paris Express (pour recaler les positions estimées)."""
    t = collections.defaultdict(list)
    for f in json.load(open(os.path.join(src, 'export-1.geojson')))['features']:
        p, g = f['properties'], f['geometry']
        if p.get('construction') != 'subway' and p.get('construction:route') != 'subway':
            continue
        lignes = [p['ref']] if p.get('ref') in ('15', '16', '17', '18') else ['15', '16', '17', '18']
        parts = [g['coordinates']] if g['type'] == 'LineString' else g['coordinates'] if g['type'] == 'MultiLineString' else []
        for lid in lignes:
            t[lid].extend(parts)
    return t


def recaler(pos, parts, max_m=1500):
    best, bd = None, max_m
    for part in parts:
        for a, b in zip(part, part[1:]):
            ax, ay, bx, by = a[0], a[1], b[0], b[1]
            dx, dy = bx - ax, by - ay
            l2 = dx * dx + dy * dy
            t = 0 if l2 == 0 else max(0, min(1, ((pos[0] - ax) * dx + (pos[1] - ay) * dy) / l2))
            q = (ax + t * dx, ay + t * dy)
            d = distance_m(pos, q)
            if d < bd:
                best, bd = q, d
    return (list(best), round(bd)) if best else (pos, None)


def construire(src, gpe_path):
    """Renvoie (lignes, noms, arrets, notes)."""
    d = charger_en_service(src)
    lignes = {}
    for lid, l in d['lignes'].items():
        lignes[lid] = {'id': lid, 'nom': l['nom'], 'mode': l['mode'], 'couleur': l['couleur'], 'futur': False}
    arrets = []  # (nom affiché, ligne, lon, lat, commune, futur)
    for a in d['arrets']:
        arrets.append({'nom': a['nom'], 'ligne': a['ligne'], 'lon': a['lon'], 'lat': a['lat'],
                       'commune': a['commune'], 'insee': a['insee'], 'futur': False, 'zdc': a['zdc'],
                       'autres': a['autres_noms'], 'acceptes': a['acceptes'], 'sources': a['sources']})

    # Gares pas encore ouvertes : lignes du Grand Paris Express et prolongements de lignes en service.
    fut = json.load(open(gpe_path))
    osm = points_osm(src)
    tr_osm = traces_osm(src)
    pos_service = {(a['ligne'], a['nom']): (a['lon'], a['lat']) for a in arrets}
    pos_par_cle = {}
    for a in arrets:
        pos_par_cle.setdefault(cle_principale(a['nom']), (a['lon'], a['lat']))
    notes_gpe = []
    for lid, info in fut['lignes'].items():
        if lid in lignes:
            # ligne en partie ouverte (elle est dans arrets-lignes.csv) : le reste devient un prolongement
            lignes[lid]['prolongements'] = info['troncons']
            lignes[lid]['ouverture'] = info['ouverture']
            continue
        lignes[lid] = {'id': lid, 'nom': lid, 'mode': 'metro', 'couleur': info['couleur'], 'futur': True,
                       'ouverture': info['ouverture'], 'troncons': info['troncons']}
    for lid, info in fut['prolongements'].items():
        lignes[lid]['prolongements'] = info['troncons']
        lignes[lid]['ouverture'] = info['ouverture']
    a_traiter = [(lid, info['troncons']) for lid, info in fut['lignes'].items()]
    a_traiter += [(lid, info['troncons']) for lid, info in fut['prolongements'].items()]
    for lid, troncons in a_traiter:
        vus = {a['nom'] for a in arrets if a['ligne'] == lid}  # gares déjà desservies par cette ligne
        for tron in troncons:
            for nom in tron:
                if nom in vus:
                    continue
                vus.add(nom)
                nouv = fut['nouvelles'].get(nom)
                if nouv is None:
                    k = cle_principale(nom)
                    if k not in pos_par_cle:
                        raise SystemExit(f'Gare future inconnue et sans position : {nom}')
                    pos = pos_par_cle[k]
                else:
                    p = nouv['pos']
                    if isinstance(p, list):
                        pos = tuple(p)
                    elif p.startswith('osm:'):
                        pos = tuple(osm[p[4:]])
                    else:
                        l, n = p.split(':', 1)
                        pos = pos_service[(l, n)]
                    if nouv.get('estime'):
                        dist = None
                        if lid in tr_osm:
                            q, dist = recaler(list(pos), tr_osm[lid])
                            if dist is not None:
                                pos = tuple(q)
                        notes_gpe.append((nom, 'position estimée' + (f', recalée de {dist} m sur le tracé OSM'
                                                                    if dist is not None else '')))
                    if nouv.get('verifier'):
                        notes_gpe.append((nom, 'nom à vérifier : ' + nouv['verifier']))
                arrets.append({'nom': nom, 'ligne': lid, 'lon': pos[0], 'lat': pos[1], 'commune': '',
                               'insee': '', 'futur': True, 'zdc': None, 'autres': [], 'acceptes': [], 'sources': {}})

    # Regroupement par nom (union des clés acceptées : nom complet, nom sans sous-titre).
    parent = {}

    def f(x):
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for a in arrets:
        ks = sorted(formes_acceptees(a['nom']))
        for k in ks[1:]:
            parent[f(k)] = f(ks[0])
    groupes = collections.defaultdict(list)
    for a in arrets:
        a['groupe'] = f(cle_principale(a['nom']))
        groupes[a['groupe']].append(a)

    noms = []
    for racine, ars in groupes.items():
        # Nom affiché : la forme la plus fréquente parmi les arrêts en service, sinon celle du GPE.
        c = collections.Counter(a['nom'] for a in ars if not a['futur']) or collections.Counter(a['nom'] for a in ars)
        aff = re.sub(r'\s*\([^)]*\)', '', c.most_common(1)[0][0]).strip()  # sous-titre jamais affiché
        cles = sorted(set().union(*(formes_acceptees(a['nom']) for a in ars)))
        noms.append({'nom': aff, 'cles': cles, 'futur': all(a['futur'] for a in ars),
                     'arrets': [{'ligne': a['ligne'], 'lon': round(a['lon'], 5), 'lat': round(a['lat'], 5),
                                 'futur': a['futur'], 'insee': a['insee']} for a in ars]})
    # Autres noms officiels : ajoutés après le regroupement, pour ne jamais réunir deux gares. Écartés (rapport) : ceux
    # qui sont déjà le nom d'une autre gare, et ceux que plusieurs gares revendiquent (nom d'un pôle commun à plusieurs
    # gares) ; dans ce dernier cas, le nom va pourtant à la seule gare dont le nom commence par lui, s'il y en a une
    # parmi ses noms propres (« Aéroport CDG 1 (Terminal 3) » : la gare du RER B, arrêt « Aéroport CDG 1 (Terminal 3) -
    # RER », pas « Terminal 3 » du CDGVAL).
    proprietaire = {k: n['nom'] for n in noms for k in n['cles']}
    paires = list(zip(noms, groupes.values()))
    revendique = collections.defaultdict(set)
    for n, ars in paires:
        for a in ars:
            for autre in a['acceptes']:
                for k in formes_acceptees(autre):
                    if k not in proprietaire:
                        revendique[k].add(n['nom'])
    # noms propres d'une gare : son nom et, si manuel/noms.json l'a renommée, son nom d'arrêt d'origine
    cles_de = {n['nom']: set(n['cles']) for n in noms}
    for n, ars in paires:
        for a in ars:
            for autre in a['acceptes']:
                if a['sources'].get(autre) == 'arrêt':
                    cles_de[n['nom']] |= formes_acceptees(autre)

    def attribuer(k):
        prets = revendique[k]
        if len(prets) == 1:
            return next(iter(prets))
        debut = [nm for nm in prets if any(c == k or c.startswith(k + ' ') for c in cles_de[nm])]
        return debut[0] if len(debut) == 1 else None

    for n, ars in paires:
        for a in ars:
            for autre in a['acceptes']:
                ks = formes_acceptees(autre)
                deja = {proprietaire[k] for k in ks if k in proprietaire and proprietaire[k] != n['nom']}
                if deja:
                    a.setdefault('ecartes', []).append(f'{autre} (déjà : {", ".join(sorted(deja))})')
                    continue
                ambigus = {k for k in ks if k not in proprietaire and attribuer(k) != n['nom']}
                if ambigus:
                    autres = set().union(*(revendique[k] for k in ambigus)) - {n['nom']}
                    a.setdefault('ecartes', []).append(f'{autre} (ambigu : aussi {", ".join(sorted(autres))})')
                    continue
                a.setdefault('ajoutes', []).append(autre)
                for k in ks:
                    if k not in n['cles']:
                        n['cles'].append(k)
        n['cles'].sort()
    noms.sort(key=lambda n: cle_principale(n['nom']))
    return lignes, noms, arrets, notes_gpe


def main(src, gpe_path, sortie, rapport=None):
    lignes, noms, arrets, notes_gpe = construire(src, gpe_path)
    json.dump({'lignes': lignes, 'noms': noms}, open(sortie, 'w'), ensure_ascii=False, separators=(',', ':'))
    if rapport:
        ecrire_rapport(rapport, lignes, noms, arrets, notes_gpe)
    print(len(noms), 'noms,', len(arrets), 'couples (ligne, gare),', len(lignes), 'lignes')


def ecrire_rapport(chemin, lignes, noms, arrets, notes_gpe):
    L = []
    w = L.append
    en_service = [n for n in noms if not n['futur']]
    futurs = [n for n in noms if n['futur']]
    w(f'# Compte\n\n- Noms à trouver : **{len(noms)}**, dont {len(en_service)} déjà desservis et '
      f'{len(futurs)} seulement par des gares pas encore ouvertes (Grand Paris Express, prolongements du T1 et du T13).')
    w(f'- Couples (ligne, gare) : {len(arrets)}, dont {sum(a["futur"] for a in arrets)} pas encore ouverts.')
    w(f'- Lignes : {len(lignes)}.\n')
    w('| Mode | Lignes | Couples (ligne, gare) | Noms desservis par ce mode |')
    w('|---|---|---|---|')
    for m in ORDRE_MODES:
        ls = [l for l in lignes.values() if l['mode'] == m and not l['futur']]
        if not ls:
            continue
        ids = {l['id'] for l in ls}
        nb = sum(1 for a in arrets if a['ligne'] in ids)
        nn = sum(1 for n in noms if any(a['ligne'] in ids for a in n['arrets']))
        w(f'| {m} | {len(ls)} | {nb} | {nn} |')
    ids = {l['id'] for l in lignes.values() if l['futur']}
    w(f'| métro GPE à venir | {len(ids)} | {sum(1 for a in arrets if a["ligne"] in ids)} | '
      f'{sum(1 for n in noms if any(a["ligne"] in ids for a in n["arrets"]))} |\n')

    w('\n# Gares par ligne\n')
    def tri(l):
        return (ORDRE_MODES.index(l['mode']), l['futur'], [int(x) if x.isdigit() else x for x in re.split(r'(\d+)', l['id'])])
    w(', '.join(f'{l["nom"]} {sum(1 for a in arrets if a["ligne"] == l["id"])}'
                for l in sorted(lignes.values(), key=tri)))

    w('\n\n# Homonymes éloignés (un seul nom, plusieurs endroits)\n')
    for n in noms:
        pts = n['arrets']
        m = max(distance_m((a['lon'], a['lat']), (b['lon'], b['lat'])) for a in pts for b in pts)
        if m > 1000:
            w(f'- **{n["nom"]}** : {", ".join(sorted(set(a["ligne"] for a in pts)))} — {m / 1000:.0f} km d’écart')

    w('\n# Même pôle, noms différents selon la ligne (comptent pour des noms distincts)\n')
    n_ = len(arrets)
    par = list(range(n_))

    def f(i):
        while par[i] != i:
            par[i] = par[par[i]]
            i = par[i]
        return i
    for i in range(n_):
        for j in range(i + 1, n_):
            a, b = arrets[i], arrets[j]
            if (a['zdc'] and a['zdc'] == b['zdc']) or distance_m((a['lon'], a['lat']), (b['lon'], b['lat'])) < 150:
                par[f(i)] = f(j)
    cl = collections.defaultdict(list)
    for i, a in enumerate(arrets):
        cl[f(i)].append(a)
    lignes_pole = []
    for c in cl.values():
        par_nom = collections.defaultdict(set)
        for a in c:
            par_nom[a['nom']].add(a['ligne'] + ('*' if a['futur'] else ''))
        if len({a['groupe'] for a in c}) > 1:
            lignes_pole.append(' · '.join(f'{k} ({", ".join(sorted(v))})' for k, v in sorted(par_nom.items())))
    w(f'{len(lignes_pole)} pôles ; * = ligne pas encore ouverte.\n')
    for x in sorted(lignes_pole):
        w(f'- {x}')

    w('\n# Autres noms officiels\n')
    w('Tous les noms officiels d’IDFM d’une gare sont acceptés, en plus du nom d’« Arrêts et lignes » : dans « Emplacement '
      'des gares », nom de la gare (avec son sous-titre, facultatif), de la zone d’arrêt et de la zone de correspondance. '
      'Sauf les anciens noms refusés dans manuel/noms.json, ceux qui sont déjà le nom d’une autre gare, et ceux que '
      'plusieurs gares revendiquent (sauf si une seule a un nom qui commence par lui).\n')
    man = charger_noms_manuels()
    vus = set()
    for a in sorted(arrets, key=lambda a: cle_principale(a['nom'])):
        refus = man['refuser'].get(a['nom'], [])
        aj = a.get('ajoutes', [])
        ligne = (a['nom'], tuple(aj), tuple(a.get('ecartes', [])), tuple(refus))
        if (aj or a.get('ecartes') or refus) and ligne not in vus:
            vus.add(ligne)
            t = f'- {a["nom"]} ({a["ligne"]}) : ' + (' ; '.join(f'{x} [{a["sources"].get(x, "?")}]' for x in aj) or '—')
            if a.get('ecartes'):
                t += ' — écartés : ' + ' ; '.join(a['ecartes'])
            if refus:
                t += ' — refusés (anciens noms) : ' + ' ; '.join(refus)
            w(t)

    w('\n# Gares pas encore ouvertes : nouveaux noms\n')
    for n in futurs:
        w(f'- {n["nom"]} ({", ".join(sorted(set(a["ligne"] for a in n["arrets"])))})')
    w('\nNotes :\n')
    for nom, note in dict.fromkeys(notes_gpe):
        w(f'- {nom} : {note}')
    open(chemin, 'w').write('\n'.join(L) + '\n')


if __name__ == '__main__':
    main(*sys.argv[1:])
