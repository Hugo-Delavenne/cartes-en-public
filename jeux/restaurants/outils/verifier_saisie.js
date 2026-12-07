// Vérifie que chaque nom du jeu se trouve par les saisies prévues : nom exact, sans accents ni majuscules, apostrophes
// omises ou tapées comme des espaces, sans article. Règles : normaliser() de commun/partie.js, puis chercher() de
// assets/jeu.js. Usage : node outils/verifier_saisie.js (depuis jeux/restaurants).
const fs = require('fs');
const path = require('path');
const racine = path.join(__dirname, '..', '..', '..');
const partie = fs.readFileSync(path.join(racine, 'commun', 'partie.js'), 'utf8');
const normaliser = eval('(' + partie.match(/function normaliser\(s\) \{[\s\S]*?\n  \}/)[0] + ')');
const jeu = fs.readFileSync(path.join(__dirname, '..', 'assets', 'jeu.js'), 'utf8');
const cle = eval('(' + jeu.match(/function cle\(k\) \{[\s\S]*?\n  \}/)[0] + ')');
const sansArticle = eval('(' + jeu.match(/function sansArticle\(k\) \{[^\n]*\}/)[0] + ')');
const ref = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'restaurants.json'), 'utf8'));
const cles = new Map();
ref.noms.forEach((n) => n.k.forEach((k) => cles.set(k, n.i)));
const chercher = (t) => { const c = cle(normaliser(t)); const id = cles.get(c); return id !== undefined ? id : cles.get(sansArticle(c)); };
let essais = 0, echecs = 0;
const retire = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
for (const n of ref.noms) {
  const formes = new Set([n.n, retire(n.n), n.n.replace(/['’`]/g, ''), n.n.replace(/['’`]/g, ' '),
    n.n.replace(/^(le|la|les) |^l['’]/i, ''), n.n.replace(/&/g, ' et ')]);
  for (const f of formes) {
    if (!f.trim()) continue;
    essais++;
    const id = chercher(f);
    if (id !== n.i) { echecs++; if (echecs < 30) console.log('ÉCHEC', JSON.stringify(f), '→', id, 'attendu', n.i, n.n); }
  }
}
console.log(`${essais} saisies, ${echecs} échecs`);
process.exit(echecs ? 1 : 0);
