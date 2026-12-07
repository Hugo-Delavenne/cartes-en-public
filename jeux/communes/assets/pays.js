/* Communes en commun : ce qui est propre à la France dans la page de partie (moteur « territoires »,
 * commun/territoires.js) : groupes de quêtes, quêtes, familles de noms du palmarès (collectionneurs).
 * Quête cadre: true (côtes, vins) : l'ouvrir cadre la carte sur ses communes.
 * window.TERRITOIRE_PAYS({ norm, langue }) renvoie { groupes, quetes, familles } ; norm : normalisation des noms du
 * moteur ; langue : 'fr' ou 'en' (textes des quêtes, la liste des communes ne change pas).
 * Une quête : { g: groupe, name, desc?, unit: 'c' (communes) ou 'n' (noms), test(c) }, ou { g, name, desc?,
 * share: 'pop' | 'area', goal } (part de la population ou de la surface qui compte). Une commune c : { code, nom, key
 * (nom normalisé), dep, reg, pop, area (hectares ou null), surf (sa surface compte : métropole, Corse comprise) }.
 * Quêtes collectives : toutes les communes trouvées comptent, quel que soit le joueur qui les a trouvées.
 * Population et territoire se comptent en communes ; les familles de noms en noms (un nom à homonymes compte pour un). */
'use strict';
window.TERRITOIRE_PAYS = ({ norm, langue }) => {
  const T = (fr, en) => (langue === 'en' ? en : fr);
  const afterWord = '(?![A-Za-zÀ-ÖØ-öø-ÿ])';
  const sur = (river) => { const re = new RegExp(`-sur-${river}${afterWord}`); return (c) => c.nom.includes('-sur-') && re.test(c.nom); };
  // Listes faites à la main (terroir) : noms de communes 2026. Vins : communes dont le nom figure dans celui d'une AOC
  // de vin (ou l'inverse : Tain-l'Hermitage) et situées dans son aire (INAO, aires géographiques 2025) ; hors IGP,
  // lieux-dits et noms de région. Champagne : villages grands crus. Une commune disparue dans une fusion n'est gardée
  // que si son nom survit dans celui de la commune actuelle (Livarot-Pays-d'Auge, Aÿ-Champagne) ; les homonymes comptent.
  const named = (list) => { const keys = new Set(list.map(norm)); return (c) => keys.has(c.key); };
  const FROMAGES = ['Abondance', 'Ambert', 'Avesnes-sur-Helpe', 'Banon', 'Beaufort', 'Bethmale', 'Camembert', 'Chaource',
    'Condrieu', 'Coulommiers', 'Échourgnac', 'Époisses', 'Gex', 'La Mothe-Saint-Héray', 'Laguiole', 'Langres', 'Le Rove',
    'Livarot-Pays-d\'Auge', 'Maroilles', 'Meaux', 'Melun', 'Montbrison', 'Montereau-Fault-Yonne', 'Morbier', 'Munster',
    'Murol', 'Nangis', 'Neufchâtel-en-Bray', 'Pont-l\'Évêque', 'Pouligny-Saint-Pierre', 'Rocamadour', 'Rollot',
    'Roquefort-sur-Soulzon', 'Saint-Félicien', 'Saint-Marcellin', 'Saint-Nectaire', 'Sainte-Maure-de-Touraine', 'Salers',
    'Sassenage', 'Selles-sur-Cher', 'Soumaintrain', 'Valençay'];
  const EAUX = ['Bagnères-de-Luchon', 'Châteldon', 'Contrexéville', 'Évian-les-Bains', 'La Salvetat-sur-Agout',
    'Ogeu-les-Bains', 'Plancoët', 'Saint-Alban-les-Eaux', 'Saint-Amand-les-Eaux', 'Saint-Yorre', 'Thonon-les-Bains',
    'Vals-les-Bains', 'Vichy', 'Vittel', 'Volvic', 'Wattwiller'];
  const VINS = [
    ['Bourgogne', ['Aloxe-Corton', 'Auxerre', 'Auxey-Duresses', 'Azé', 'Beaune', 'Bouzeron', 'Bray', 'Burgy',
      'Bussières', 'Chablis', 'Chaintré', 'Chambolle-Musigny', 'Chardonnay', 'Charnay-lès-Mâcon',
      'Chassagne-Montrachet', 'Cheilly-lès-Maranges', 'Chitry', 'Chorey-les-Beaune', 'Clessé', 'Coulanges-la-Vineuse',
      'Cruzille', 'Davayé', 'Dezize-lès-Maranges', 'Épineuil', 'Fixin', 'Flagey-Echézeaux', 'Fuissé',
      'Gevrey-Chambertin', 'Givry', 'Igé', 'Irancy', 'La Roche-Vineuse', 'Ladoix-Serrigny', 'Lugny', 'Mâcon', 'Mancey',
      'Marsannay-la-Côte', 'Mercurey', 'Meursault', 'Milly-Lamartine', 'Montagny-lès-Buxy', 'Montbellet', 'Monthelie',
      'Morey-Saint-Denis', 'Nuits-Saint-Georges', 'Pernand-Vergelesses', 'Péronne', 'Pierreclos', 'Pommard', 'Prissé',
      'Puligny-Montrachet', 'Rully', 'Saint-Aubin', 'Saint-Bris-le-Vineux', 'Saint-Gengoux-le-National', 'Saint-Romain',
      'Saint-Vérand', 'Sampigny-lès-Maranges', 'Santenay', 'Savigny-lès-Beaune', 'Serrières', 'Solutré-Pouilly',
      'Tonnerre', 'Uchizy', 'Vergisson', 'Verzé', 'Vézelay', 'Vinzelles', 'Viré', 'Volnay', 'Vosne-Romanée',
      'Vougeot']],
    ['Bordelais', ['Barsac', 'Blaye', 'Bordeaux', 'Bourg', 'Cadillac-sur-Garonne', 'Castillon-la-Bataille', 'Cérons',
      'Francs', 'Fronsac', 'Lalande-de-Pomerol', 'Léognan', 'Listrac-Médoc', 'Loupiac', 'Lussac', 'Margaux-Cantenac',
      'Montagne', 'Moulis-en-Médoc', 'Pauillac', 'Pessac', 'Pomerol', 'Puisseguin', 'Saint-Émilion', 'Saint-Estèphe',
      'Saint-Julien-Beychevelle', 'Saint-Macaire', 'Sainte-Croix-du-Mont', 'Sainte-Foy-la-Grande', 'Sauternes',
      'Vayres']],
    ['Rhône', ['Beaumes-de-Venise', 'Bellegarde', 'Bourg-Saint-Andéol', 'Cairanne', 'Châteauneuf-de-Gadagne',
      'Châteauneuf-du-Pape', 'Châtillon-en-Diois', 'Chusclan', 'Condrieu', 'Cornas', 'Crozes-Hermitage', 'Die',
      'Gigondas', 'Grignan', 'Laudun-l\'Ardoise', 'Lirac', 'Nîmes', 'Nyons', 'Puyméras', 'Rasteau', 'Roaix',
      'Rochegude', 'Rousset-les-Vignes', 'Sablet', 'Saint-Gervais', 'Saint-Maurice-sur-Eygues',
      'Saint-Pantaléon-les-Vignes', 'Saint-Péray', 'Sainte-Cécile-les-Vignes', 'Séguret', 'Suze-la-Rousse',
      'Tain-l\'Hermitage', 'Tavel', 'Uchaux', 'Vacqueyras', 'Vaison-la-Romaine', 'Valréas', 'Vinsobres', 'Visan']],
    ['Loire', ['Amboise', 'Ancenis-Saint-Géréon', 'Azay-le-Rideau', 'Beaulieu-sur-Layon', 'Boudes', 'Bourgueil',
      'Brem-sur-Mer', 'Chantonnay', 'Château-Thébaud', 'Châteaugay', 'Châteaumeillant', 'Chenonceaux', 'Cheverny',
      'Chinon', 'Clisson', 'Corent', 'Cour-Cheverny', 'Gorges', 'Haute-Goulaine', 'Le Pallet', 'Le Puy-Notre-Dame',
      'Mareuil-sur-Lay-Dissais', 'Menetou-Salon', 'Mesland', 'Monnières', 'Montlouis-sur-Loire', 'Mouzillon', 'Oisly',
      'Orléans', 'Pissotte', 'Pouilly-sur-Loire', 'Quincy', 'Reuilly', 'Rochefort-sur-Loire', 'Saint-Fiacre-sur-Maine',
      'Saint-Nicolas-de-Bourgueil', 'Saint-Pourçain-sur-Sioule', 'Sancerre', 'Saumur', 'Savennières',
      'Souzay-Champigny', 'Valençay', 'Vix', 'Vouvray']],
    ['Beaujolais', ['Beaujeu', 'Blacé', 'Cercié', 'Chânes', 'Charentay', 'Chénas', 'Chiroubles', 'Denicé', 'Émeringes',
      'Fleurie', 'Juliénas', 'Jullié', 'La Chapelle-de-Guinchay', 'Lancié', 'Lantignié', 'Le Perréon', 'Les Ardillats',
      'Leynes', 'Marchampt', 'Montmelas-Saint-Sorlin', 'Odenas', 'Pruzilly', 'Quincié-en-Beaujolais', 'Régnié-Durette',
      'Rivolet', 'Romanèche-Thorins', 'Saint-Amour-Bellevue', 'Saint-Didier-sur-Beaujeu', 'Saint-Étienne-des-Oullières',
      'Saint-Étienne-la-Varenne', 'Saint-Julien', 'Saint-Lager', 'Saint-Symphorien-d\'Ancelles',
      'Salles-Arbuissonnas-en-Beaujolais', 'Vaux-en-Beaujolais', 'Vauxrenard', 'Villié-Morgon']],
    ['Languedoc-Roussillon', ['Adissan', 'Aspiran', 'Banyuls-sur-Mer', 'Berlou', 'Boutenac', 'Cabrières', 'Caramany',
      'Ceyras', 'Collioure', 'Faugères', 'Fitou', 'Fontès', 'Frontignan', 'La Livinière', 'Latour-de-France', 'Le Bosc',
      'Lesquerde', 'Lieuran-Cabrières', 'Limoux', 'Lunel', 'Maury', 'Mireval', 'Montpellier', 'Montpeyroux', 'Nizas',
      'Paulhan', 'Péret', 'Pézenas', 'Pinet', 'Rivesaltes', 'Roquebrun', 'Saint-André-de-Sangonis', 'Saint-Chinian',
      'Saint-Drézéry', 'Saint-Georges-d\'Orques', 'Saint-Jean-de-Minervois', 'Saint-Saturnin-de-Lucian', 'Sommières',
      'Tautavel', 'Uzès']],
    ['Sud-Ouest', ['Bergerac', 'Buzet-sur-Baïse', 'Cahors', 'Duras', 'Entraygues-sur-Truyère', 'Estaing', 'Fronton',
      'Gaillac', 'Irouléguy', 'Jurançon', 'Lamothe-Montravel', 'Le Fel', 'Madiran', 'Marcillac-Vallon', 'Millau',
      'Monbazillac', 'Saint-Mont', 'Saint-Sardos', 'Saussignac']],
    ['Champagne', ['Ambonnay', 'Avize', 'Aÿ-Champagne', 'Beaumont-sur-Vesle', 'Bouzy', 'Chouilly', 'Cramant',
      'Le Mesnil-sur-Oger', 'Les Riceys', 'Mailly-Champagne', 'Oiry', 'Puisieulx', 'Sillery', 'Tours-sur-Marne',
      'Verzenay', 'Verzy']],
    ['Alsace', ['Barr', 'Bergbieten', 'Bergheim', 'Blienschwiller', 'Heiligenstein', 'Ottrott', 'Ribeauvillé', 'Rodern',
      'Rouffach', 'Saint-Hippolyte', 'Scherwiller', 'Wolxheim']],
    ['Jura-Savoie', ['Apremont', 'Arbin', 'Arbois', 'Ayse', 'Cerdon', 'Château-Chalon', 'Chignin', 'Cruet', 'Frangy',
      'Jongieux', 'L\'Étoile', 'Marin', 'Montagnieu', 'Montmélian', 'Pupillin', 'Saint-Jean-de-la-Porte',
      'Saint-Jeoire-Prieuré', 'Seyssel', 'Virieu-le-Grand']],
    ['Provence', ['Aix-en-Provence', 'Bandol', 'Cassis', 'Fréjus', 'La Londe-les-Maures', 'Les Baux-de-Provence',
      'Pierrefeu-du-Var', 'Pierrevert']],
    ['Corse', ['Ajaccio', 'Calvi', 'Figari', 'Patrimonio', 'Porto-Vecchio', 'Sartène']],
  ];
  const VIN_DESC = {
    Champagne: T('les villages classés grand cru, et une commune pour son rosé', 'the villages classed grand cru, and one commune for its rosé'),
    'Jura-Savoie': T('avec le Bugey', 'with Bugey'),
  };
  const VIN_EN = { Bourgogne: 'Burgundy', Bordelais: 'Bordeaux', 'Sud-Ouest': 'South-West', 'Jura-Savoie': 'Jura-Savoy', Corse: 'Corsica' };
  // ---- généré par outils/cotes.py : ne pas modifier à la main ----
  const COTES = [
    ["Mer du Nord", "North Sea", '59107 59183 59260 59271 59272 59273 59340 59359 59668 62548 62645'],
    ["Manche", "English Channel", '14001 14021 14022 14024 14059 14066 14079 14117 14165 14166 14172 14191 14202 14204 14220 14239 14281 14298 14305 14312 14318 14325 14333 14338 14354 14365 14377 14384 14401 14409 14430 14480 14488 14492 14515 14536 14562 14565 14591 14605 14652 14701 14709 14715 14724 14739 14745 14754 14755 22049 22054 22055 22081 22085 22093 22094 22103 22106 22111 22113 22127 22134 22143 22162 22166 22168 22174 22179 22186 22187 22194 22195 22196 22197 22198 22201 22209 22210 22213 22214 22218 22221 22222 22226 22233 22242 22251 22278 22282 22302 22319 22325 22327 22343 22347 22349 22350 22353 22362 22363 22377 22379 22385 22389 27064 27233 27243 29021 29023 29030 29064 29073 29077 29079 29091 29132 29133 29151 29184 29185 29186 29188 29192 29195 29198 29206 29239 29251 29254 29259 29273 29276 29279 29287 35049 35078 35093 35132 35181 35186 35228 35241 35247 35255 35256 35259 35263 35284 35287 35288 35299 35306 35314 35358 35361 50003 50021 50022 50025 50030 50031 50033 50041 50042 50058 50066 50076 50077 50078 50081 50085 50099 50102 50108 50117 50129 50142 50143 50146 50150 50151 50162 50165 50167 50178 50184 50190 50196 50198 50199 50215 50218 50231 50236 50238 50243 50253 50267 50268 50272 50288 50296 50332 50342 50349 50353 50388 50402 50403 50407 50408 50410 50412 50417 50421 50429 50433 50442 50471 50479 50481 50490 50496 50507 50509 50517 50523 50532 50543 50562 50576 50585 50603 50604 50612 50616 62025 62054 62056 62108 62160 62193 62201 62233 62261 62264 62300 62307 62318 62390 62571 62604 62667 62746 62752 62774 62806 62826 62866 62893 62899 76079 76167 76192 76194 76217 76232 76254 76259 76266 76305 76349 76351 76361 76375 76390 76407 76481 76489 76493 76508 76515 76533 76552 76564 76595 76600 76605 76613 76618 76637 76651 76655 76657 76660 76663 76670 76683 76693 76711 76720 76726 76735 76736 76754 80039 80110 80182 80228 80303 80333 80464 80533 80600 80618 80633 80649 80713 80714 80721 80826'],
    ["Atlantique", "Atlantic", '17010 17028 17058 17091 17094 17153 17168 17190 17219 17222 17225 17237 17264 17300 17306 17329 17333 17380 17452 17461 17483 17484 29001 29003 29006 29008 29017 29019 29022 29028 29031 29032 29037 29039 29040 29042 29043 29044 29045 29046 29053 29056 29057 29058 29063 29072 29075 29078 29080 29085 29090 29098 29099 29101 29103 29104 29109 29112 29117 29120 29130 29135 29137 29140 29150 29153 29158 29165 29166 29168 29171 29172 29176 29177 29178 29189 29190 29196 29197 29201 29212 29214 29215 29217 29218 29220 29221 29225 29226 29228 29235 29236 29238 29240 29252 29256 29257 29280 29282 29284 29289 29290 29292 29293 29298 29302 33005 33009 33011 33019 33051 33097 33193 33199 33203 33214 33229 33236 33300 33333 33514 33527 33529 33540 33541 33544 40046 40065 40108 40133 40157 40181 40184 40187 40209 40257 40266 40296 40304 40310 40312 40326 40328 44006 44010 44012 44049 44055 44069 44097 44106 44125 44126 44131 44132 44135 44136 44154 44182 44184 44211 56002 56003 56004 56005 56007 56008 56013 56018 56030 56034 56036 56046 56052 56054 56055 56062 56078 56084 56094 56096 56097 56098 56106 56107 56116 56118 56119 56121 56130 56143 56148 56155 56162 56168 56169 56176 56181 56185 56186 56193 56205 56214 56220 56233 56234 56240 56243 56248 56251 56252 56258 56260 56262 64024 64122 64125 64189 64249 64260 64483 64545 85001 85012 85018 85029 85035 85049 85114 85127 85164 85185 85194 85222 85226 85234 85255 85278 85288 85294 85297'],
    ["Méditerranée", "Mediterranean", '06004 06011 06027 06029 06032 06059 06079 06083 06088 06104 06121 06123 06138 06155 06159 06161 11145 11170 11188 11202 11262 11266 13004 13014 13021 13022 13026 13028 13033 13039 13047 13054 13055 13056 13063 13077 13078 13081 13088 13092 13096 13098 13104 13117 30133 34003 34108 34150 34154 34192 34209 34299 34301 34324 34329 34332 34333 34337 34344 66008 66016 66017 66037 66048 66053 66065 66148 66171 66182 66212 83009 83019 83034 83036 83042 83048 83061 83062 83065 83068 83069 83070 83071 83090 83098 83101 83107 83112 83115 83118 83119 83123 83126 83129 83137 83152 83153'],
    ["Côte d'Opale", "Opal Coast", '59107 59183 59260 59271 59272 59273 59340 59359 59668 62025 62054 62056 62108 62160 62193 62201 62233 62261 62264 62300 62307 62318 62390 62548 62571 62604 62645 62667 62746 62752 62774 62806 62826 62866 62893 62899'],
    ["Côte d'Albâtre", "Alabaster Coast", '76079 76167 76192 76194 76217 76232 76254 76259 76266 76349 76351 76361 76375 76390 76407 76481 76493 76508 76515 76552 76564 76595 76600 76605 76613 76618 76637 76651 76655 76663 76670 76683 76693 76711 76720 76726 76735 76736 76754'],
    ["Côte Fleurie", "Côte Fleurie", '14059 14079 14117 14220 14225 14333 14338 14409 14665 14715 14724 14754 14755'],
    ["Côte de Nacre", "Côte de Nacre", '14066 14166 14191 14325 14354 14365 14384 14488 76564'],
    ["Côte d'Émeraude", "Emerald Coast", '22094 22179 22201 22282 22302 35049 35093 35256 35263 35287 35288'],
    ["Côte de Granit rose", "Pink Granite Coast", '22168 22198 22343 22353'],
    ["Côte d'Amour", "Côte d'Amour", '44010 44049 44055 44069 44097 44125 44132 44135 44184 44211'],
    ["Côte d'Argent", "Silver Coast", '33005 33009 33011 33019 33051 33097 33193 33199 33203 33214 33229 33236 33300 33333 33514 33527 33529 33540 33541 33544 40046 40065 40108 40133 40157 40181 40184 40187 40209 40257 40266 40296 40304 40310 40312 40326 40328'],
    ["Côte basque", "Basque Coast", '64024 64122 64125 64189 64249 64260 64483 64545'],
    ["Côte Vermeille", "Vermilion Coast", '66016 66048 66053 66148'],
    ["Côte d'Azur", "Côte d'Azur", '06004 06011 06027 06029 06032 06059 06079 06083 06088 06104 06121 06123 06138 06155 06159 06161 83009 83019 83034 83036 83042 83048 83061 83062 83065 83068 83069 83070 83071 83090 83098 83101 83107 83112 83115 83118 83119 83123 83126 83129 83137 83152 83153'],
  ];
  // ---- fin du bloc généré ----
  const QUEST_GROUPS = T(['Population', 'Territoire', 'Noms', 'Au bord de l’eau', 'Côtes', 'Terroir', 'Vins'],
    ['Population', 'Land area', 'Names', 'By the water', 'Coasts', 'Local produce', 'Wines']);
  const deFrance = T('de la France entière', 'of the whole of France');
  const deMetro = T('de la métropole, Corse comprise', 'of mainland France, Corsica included');
  const QUESTS = [
    { g: 0, name: T('Sans habitants', 'No inhabitants'), desc: T('communes de 0 habitant', 'communes with 0 inhabitants'), unit: 'c', test: (c) => c.pop === 0 },
    { g: 0, name: T('10 habitants ou moins', '10 inhabitants or fewer'), unit: 'c', test: (c) => c.pop <= 10 },
    { g: 0, name: T('Plus de 100 000 habitants', 'Over 100,000 inhabitants'), unit: 'c', test: (c) => c.pop > 100000 },
    { g: 0, name: T('Plus de 50 000 habitants', 'Over 50,000 inhabitants'), unit: 'c', test: (c) => c.pop > 50000 },
    { g: 0, name: T('25 % de la population', '25% of the population'), desc: deFrance, goal: 0.25, share: 'pop' },
    { g: 0, name: T('50 % de la population', '50% of the population'), desc: deFrance, goal: 0.5, share: 'pop' },
    { g: 0, name: T('67 % de la population', '67% of the population'), desc: deFrance, goal: 0.67, share: 'pop' },
    { g: 1, name: T('Confettis', 'Confetti'), desc: T('communes de moins de 1 km² (métropole, Corse comprise)', 'communes under 1 km² (mainland France, Corsica included)'), unit: 'c',
      test: (c) => c.surf && c.area !== null && c.area < 100 },
    { g: 1, name: T('Géantes', 'Giants'), desc: T('communes de plus de 100 km² (métropole, Corse comprise)', 'communes over 100 km² (mainland France, Corsica included)'), unit: 'c',
      test: (c) => c.surf && c.area !== null && c.area > 10000 },
    { g: 1, name: T('10 % du territoire', '10% of the land area'), desc: deMetro, goal: 0.1, share: 'area' },
    { g: 1, name: T('15 % du territoire', '15% of the land area'), desc: deMetro, goal: 0.15, share: 'area' },
    { g: 1, name: T('20 % du territoire', '20% of the land area'), desc: deMetro, goal: 0.2, share: 'area' },
    { g: 1, name: T('25 % du territoire', '25% of the land area'), desc: deMetro, goal: 0.25, share: 'area' },
    { g: 1, name: T('30 % du territoire', '30% of the land area'), desc: deMetro, goal: 0.3, share: 'area' },
    { g: 2, name: T('Une ou deux lettres', 'One or two letters'), unit: 'n', test: (c) => c.key.length <= 3 && c.key.replace(/[^a-z]/g, '').length <= 2 },
    { g: 2, name: T('Saint- et Sainte- en un mot', 'Saint- and Sainte- in one word'), desc: T('un seul mot après Saint- ou Sainte-', 'a single word after Saint- or Sainte-'), unit: 'n',
      test: (c) => c.nom.startsWith('Saint') && /^Sainte?-[^-\s]+$/.test(c.nom) },
    { g: 2, name: 'Château…', desc: T('noms qui commencent par Château', 'names starting with Château'), unit: 'n',
      test: (c) => c.nom.startsWith('Château') },
    { g: 2, name: '-les-Bains', unit: 'n', test: (c) => c.nom.includes('-les-Bains') },
    { g: 3, name: '-sur-Mer', unit: 'n', test: sur('Mer') },
    { g: 3, name: '-sur-Seine', unit: 'n', test: sur('Seine') },
    { g: 3, name: '-sur-Loire', unit: 'n', test: sur('Loire') },
    { g: 3, name: '-sur-Garonne', unit: 'n', test: sur('Garonne') },
    { g: 3, name: '-sur-Rhône', unit: 'n', test: sur('Rhône') },
    { g: 3, name: '-sur-Marne', unit: 'n', test: sur('Marne') },
    { g: 3, name: '-sur-Meuse', unit: 'n', test: sur('Meuse') },
    { g: 3, name: '-sur-Saône', unit: 'n', test: sur('Saône') },
    { g: 3, name: '-sur-Somme', unit: 'n', test: sur('Somme') },
    { g: 5, name: T('Fromages', 'Cheeses'), desc: T('communes qui ont donné leur nom à un fromage', 'communes that gave their name to a cheese'), unit: 'n', test: named(FROMAGES) },
    { g: 5, name: T('Eaux minérales', 'Mineral waters'), desc: T('eaux en bouteille dont la marque est dans le nom de la commune', 'bottled waters whose brand is in the name of the commune'),
      unit: 'n', test: named(EAUX) },
    // côtes : communes du bord de mer, sur le continent (sans la Corse, les îles ni l'outre-mer)
    ...COTES.map(([fr, en, codes]) => {
      const set = new Set(codes.split(' '));
      return { g: 4, name: T(fr, en), desc: T('ses communes du bord de mer, sur le continent', 'its seaside communes, on the mainland'), unit: 'c', cadre: true, voile: true, test: (c) => set.has(c.code) };
    }),
    ...VINS.map(([name, list]) => ({ g: 6, name: T(name, VIN_EN[name] || name), desc: VIN_DESC[name] || T('communes qui donnent leur nom à un vin', 'communes that give their name to a wine'), unit: 'n', cadre: true, test: named(list) })),
  ];
  // familles de noms des collectionneurs (palmarès)
  // un mot du nom qui finit par le suffixe, avec au moins une lettre devant (Deauville, pas « La Ville-… »)
  const wordEnds = (suffix) => { const re = new RegExp(`[a-z]${suffix}(?: |$)`); return (c) => c.key.includes(suffix) && re.test(c.key); };
  const BREIZH = new Set(['22', '29', '35', '44', '56']);
  const FAMILIES = [
    [T('Saint- et Sainte-', 'Saint- and Sainte-'), (c) => c.nom.startsWith('Saint') && /^Saint(e|es)?-/.test(c.nom)],
    ['-sur-', (c) => c.nom.includes('-sur-')],
    ['-sous-', (c) => c.nom.includes('-sous-')],
    ['-en-', (c) => c.nom.includes('-en-')],
    ['-ville', wordEnds('ville')],
    ['-court', wordEnds('court')],
    ['-heim', wordEnds('heim')],
    // paroisses bretonnes (plou, « paroisse ») selon la transcription : Plou-/Plo-/Ploë-, Pleu-, Plé- ;
    // limité à la Bretagne historique, sinon Plombières, Pleuville ou Plou (Cher) compteraient
    ['Plou-, Pleu-, Plé-', (c) => BREIZH.has(c.dep) && /^Pl(?:o|eu|é)/.test(c.nom)],
  ];

  // parDep : groupe ajouté par le moteur, une quête par département (complétion, cadrage de la carte)
  return { groupes: QUEST_GROUPS, quetes: QUESTS, familles: FAMILIES, parDep: T('Départements', 'Départements') };
};
