# Communes du Japon

Nommer à plusieurs, de mémoire, les 1 741 communes du Japon : les 1 718 municipalités (villes 市, bourgs 町, villages
村) et les 23 arrondissements spéciaux de Tōkyō (特別区). Les arrondissements des 20 villes désignées (行政区) ne
comptent pas : ils sont fusionnés dans leur ville.

Le jeu tourne sur le moteur « territoires » du site (`noyau/territoires.php`, `commun/territoires.js`), le même que
Communes en commun. Ce dossier ne contient que ce qui est propre au Japon :

- `jeu.php` : réglages (base `japon_en_commun`, limite, réglage `territoire` : format des codes, clés de saisie en
  base, préfectures sans code, place du QR code dans le PDF) ;
- `lang/` : textes (la page est en français) ;
- `assets/pays.js` : saisie (kanji, kana, romaji), affichage (rōmaji ou kanji), message pour Tōkyō, quêtes, familles
  de noms du palmarès ;
- `data/` : référentiel et carte, construits par `outils/build_data.py` ;
- `sql/setup.sql` (schéma, celui de Communes avec une colonne `cles`) et `sql/communes.sql` (référentiel).

## Installation

1. Créer la base `japon_en_commun` (utf8mb4, `utf8mb4_unicode_ci`) et la déclarer dans `db.php`, comme les
   bases des autres jeux.
2. Y importer `sql/setup.sql`, puis `sql/communes.sql`.
3. Le jeu est dans `JEUX` (`config.php`) et sur l'accueil (« Japon »).

## Saisie

Chaque commune a deux clés (colonne `cles` de la base, 9e colonne de `data/communes.json`) : son nom en kanji sans le
suffixe 市, 区, 町 ou 村 (`k:府中`), et sa lecture en romaji sous une forme « lâche » (`r:fuchu`). Ce que tape le joueur
est ramené à ces clés (`saisie.entree()` dans `assets/pays.js`) :

- en kanji : le nom tel quel, puis sans suffixe (府中市 et 府中 donnent 府中) ;
- en kana : la lecture, avec ou sans suffixe (ふちゅう, フチュウシ), puis le nom écrit en kana (さいたま) ;
- en romaji : relu en kana (Hepburn, kunrei et nihon-shiki, macrons ou non, « oh » pour ō, « m » devant b, m, p,
  « n' »), puis comme ci-dessus ; suffixe -shi, -ku, -machi, -cho, -mura ou -son facultatif.

La forme lâche réduit les voyelles longues (ō, ou, oo → o ; ū, uu → u ; ei → e…) : « Ono » trouve 大野 (Ōno) et
小野 (Ono). Toutes les communes qui ont la clé trouvée s'ajoutent, comme les homonymes de Communes : 府中 ajoute les
deux 府中市 et 府中町 ; en romaji, on a donc plus d'homonymes qu'en kanji. Une saisie compte pour un nom. Dans la liste,
les homonymes sont regroupés par nom en kanji (clé `k:`), qui compte aussi les « noms » trouvés.

Le serveur n'accepte qu'une saisie dont toutes les communes ont une clé en commun. `outils/romaji.py` (construction)
et `assets/pays.js` (saisie) doivent donner les mêmes clés : `node outils/verifier_saisie.js` le vérifie sur toutes les
communes (nom en kanji avec et sans suffixe, kana, katakana, romaji avec et sans macrons, majuscules, suffixe,
kunrei).

Affichage : chaque joueur choisit d'écrire les noms en rōmaji (par défaut, sans suffixe : « Fuchū ») ou en kanji
(« 府中市 », groupe « 府中 ») avec le bouton « Rōmaji / 漢字 » de l'en-tête (retenu par le navigateur) : liste, noms
sur la carte, messages, quêtes. Les homonymes se distinguent par leur préfecture ; l'infobulle donne le rōmaji avec
suffixe (« Fuchū-shi ») et les kanji. Une préfecture qui porte le nom d'une commune pas encore trouvée (Hiroshima,
Aomori…) n'est pas nommée : on écrit sa région et « ??? » (« Chūgoku, ??? ») jusqu'à ce que toutes les
communes de ce nom soient trouvées (`affichage.masquerDeps`). Rōmaji en Hepburn ; voyelles longues ō pour おう, et
pour おお en début de nom seulement (大野 Ōno, mais 豊岡 Toyooka) ; suffixes -shi, -ku, -machi ou -chō, -mura ou -son.

Taper Tōkyō (Tokyo, Tokyo-to, 東京, 東京都…) affiche un message, sans donner de réponse : c'est une préfecture, on y
cherche ses arrondissements et ses villes (`saisie.inconnu()`).

## Données

```
python3 outils/build_data.py codes.xlsx b01_01.xlsx N03-20260101.geojson data sql/communes.sql
node outils/verifier_saisie.js
```

- `codes.xlsx` : « 都道府県コード及び市区町村コード » du ministère de l'Intérieur (総務省), mise à jour du 1er janvier
  2024, https://www.soumu.go.jp/denshijiti/code.html (fichier `000925835.xlsx`) : codes, noms en kanji et en kana ;
  deuxième feuille, les arrondissements des villes désignées ;
- `b01_01.xlsx` : recensement de 2020 (令和２年国勢調査, 人口等基本集計, tableau 1-1), e-Stat,
  https://www.e-stat.go.jp/stat-search/files?tstat=000001136464 ;
- `N03-20260101.geojson` : limites administratives au 1er janvier 2026 (国土数値情報 行政区域データ N03, ministère du
  Territoire), https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html, fichier national (GeoJSON du zip).

Le code d'une commune est celui des collectivités sans la clé de contrôle (5 chiffres, celui de N03). Les
arrondissements de Hamamatsu, réorganisés en 2024 et absents de la liste, sont rattachés à la ville par leur nom.
双葉町 (Futaba), évacué en 2020, compte 0 habitant au recensement.

Retirés : les six villages des Kouriles du Sud (administrés par la Russie), Takeshima (administrée par la Corée du Sud,
rattachée à 隠岐の島町), les îlots des Habomai et Kaigarajima (Russie, rattachés à Nemuro), et les terres « 所属未定地 »
(sans commune). Retirés aussi, pour que les encarts restent serrés (donc les îles grandes), des îlots isolés loin de
leur groupe : Minamitorishima, Okinotorishima et Nishinoshima (Ogasawara), Okidaitōjima (Kitadaitō), Iōtorishima
(Kumejima) ; leur surface n'est pas comptée.

Carte : projection conique conforme de Lambert (parallèles 33° et 43°, méridien 137,5°) pour la carte principale,
1 000 × 1 084 unités, 1,549 km par unité (`km_par_unite` de `jeu.php`) ; huit encarts en équirectangulaire, chacun
serré autour d'un groupe d'îles et à plus grande échelle que la carte principale, dans les mers vides (le script
vérifie qu'aucune terre de la carte principale n'y tombe) : en haut à gauche Miyako · Yaeyama (0,72 km par unité),
Okinawa (0,67), Amami (0,77), Tokara (1,11), Senkaku (1,31), Daitō (0,20) ; en bas à droite Ogasawara (0,50) et Iō
(1,10). Le cadre d'un point dépend de sa commune et de sa position (`frame_of()`) : Ogasawara est dans deux encarts.
QR code du PDF dans le Pacifique, à l'est du Tōhoku (`pdf_qr`). Formes : topologie des contours (une frontière
commune a les mêmes sommets des deux côtés), arcs simplifiés une fois chacun par Douglas-Peucker, comme
`jeux/communes/outils/formes.py` : carte entière à 0,3 unité (465 m), détail par préfecture à 0,06 unité (93 m),
chargé quand on zoome ; îlots plus petits que 1 unité (carte entière) ou 0,15 unité (détail) retirés. Tōkyō et
Kagoshima ont une emprise sur la carte et une dans un encart. Surfaces : sur l'ellipsoïde, à partir des contours en
pleine précision (méthode de `jeux/communes/outils/surfaces.py`). Position d'une commune : centre de ses contours
pondéré par leur surface, ou un point intérieur de son plus grand morceau.
