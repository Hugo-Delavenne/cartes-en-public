/* Communes du Groland : ce qui est propre au Groland dans la page de partie (moteur « territoires »,
 * commun/territoires.js) : groupes de quêtes, quêtes, familles de noms du palmarès (collectionneurs).
 * window.TERRITOIRE_PAYS({ norm }) renvoie { groupes, quetes, familles }. Ni population ni surface (sans_chiffres de
 * jeu.php) : les quêtes se comptent en communes ou en noms. Une commune c : { code, nom, key (nom normalisé), dep, reg }.
 * Quêtes collectives : toutes les communes trouvées comptent, quel que soit le joueur qui les a trouvées. */
'use strict';
window.TERRITOIRE_PAYS = () => {
  const REGIONS = [['HT', 'Groland du Haut'], ['AC', 'Groland de l’Autre Côté'], ['BS', 'Groland du Bas'], ['CT', 'Groland du Côté']];
  const QUEST_GROUPS = ['Régions', 'Noms'];
  const QUESTS = [
    ...REGIONS.map(([code, name]) => ({ g: 0, name, desc: 'toutes ses communes', unit: 'c', test: (c) => c.reg === code })),
    { g: 1, name: 'Saint-', desc: 'noms qui commencent par Saint-', unit: 'n', test: (c) => /^Saint(e|es)?-/.test(c.nom) },
    { g: 1, name: '-sur-', desc: 'noms avec -sur-', unit: 'n', test: (c) => c.nom.includes('-sur-') },
    { g: 1, name: '-les-, -le-, -la-', desc: 'noms avec un article au milieu', unit: 'n', test: (c) => /-(les|le|la)-/.test(c.nom) },
  ];
  // familles de noms des collectionneurs (palmarès)
  const FAMILIES = [
    ['Saint-', (c) => /^Saint(e|es)?-/.test(c.nom)],
    ['-sur-', (c) => c.nom.includes('-sur-')],
    ['-court', (c) => /court(?:-|$)/.test(c.nom)],
  ];
  // parDep : groupe ajouté par le moteur, une quête par région (complétion, cadrage de la carte)
  return { groupes: QUEST_GROUPS, quetes: QUESTS, familles: FAMILIES, parDep: 'Régions' };
};
