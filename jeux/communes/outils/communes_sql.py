"""Génère sql/communes.sql à partir de data/communes.json.

Usage : python3 outils/communes_sql.py data/communes.json sql/communes.sql
"""
import json, sys

src, dst = sys.argv[1], sys.argv[2]
rows = json.load(open(src, encoding='utf-8'))['communes']

def q(s):
    return "'" + s.replace("\\", "\\\\").replace("'", "''") + "'"

out = ["-- Communes en commun : référentiel des communes (COG 2026, populations de référence 2023 ; Mayotte 2017).",
       f"-- {len(rows)} communes. À importer après setup.sql (phpMyAdmin > Importer). Réimportable : met à jour les communes existantes.",
       "SET NAMES utf8mb4;", ""]
for i in range(0, len(rows), 500):
    vals = ",\n".join(f"({q(r[0])},{q(r[1])},{q(r[2])},{int(r[3])})" for r in rows[i:i + 500])
    out.append("INSERT INTO communes (code, nom, dep, pop) VALUES\n" + vals
               + "\nON DUPLICATE KEY UPDATE nom = VALUES(nom), dep = VALUES(dep), pop = VALUES(pop);")
open(dst, 'w', encoding='utf-8').write("\n".join(out) + "\n")
print(len(rows), 'communes')
