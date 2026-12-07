// Vérifie la saisie du Japon (assets/pays.js) sur toutes les communes de data/communes.json : chaque commune doit
// être trouvée par son nom en kanji (avec et sans suffixe), en hiragana et en katakana (avec et sans suffixe), et en
// romaji (Hepburn avec et sans macrons, avec suffixe, en kunrei). Usage : node outils/verifier_saisie.js
const fs = require('fs');
const path = require('path');
const racine = path.join(__dirname, '..');
global.window = {};
eval(fs.readFileSync(path.join(racine, 'assets/pays.js'), 'utf8'));
const P = window.TERRITOIRE_PAYS({ norm: (s) => s });
const { hiragana, hepburn, lache } = P.outils;
const data = JSON.parse(fs.readFileSync(path.join(racine, 'data/communes.json'), 'utf8'));
const index = new Map();
for (const r of data.communes) for (const k of r[8]) { if (!index.has(k)) index.set(k, []); index.get(k).push(r[0]); }
const trouver = (t) => { for (const k of P.saisie.entree(t)) if (index.has(k)) return index.get(k); return null; };
const SUF = { 市: ['し', 'shi'], 区: ['く', 'ku'], 町: ['まち', 'machi'], 村: ['むら', 'mura'] };
const katakana = (h) => [...h].map((ch) => { const o = ch.codePointAt(0); return o >= 0x3041 && o <= 0x3096 ? String.fromCodePoint(o + 0x60) : ch; }).join('');
const kunrei = (r) => r.replace(/shi/g, 'si').replace(/chi/g, 'ti').replace(/tsu/g, 'tu').replace(/fu/g, 'hu').replace(/ji/g, 'zi')
  .replace(/sh([auo])/g, 'sy$1').replace(/ch([auo])/g, 'ty$1').replace(/j([auo])/g, 'zy$1');
const sansMacrons = (r) => r.normalize('NFKD').replace(/[̀-ͯ]/g, '');
let echecs = 0, essais = 0;
const verifier = (r, t, quoi) => {
  essais++;
  const g = trouver(t);
  // nom + suffixe qui est aussi le nom d'une autre commune (白井市 « Shiroi-shi » : 白石 Shiroishi) : celle-ci passe
  // d'abord, c'est voulu
  if (g && !g.includes(r[0]) && /suffixe/.test(quoi) && index.get(P.saisie.entree(t)[0]) === g) return;
  if (!g || !g.includes(r[0])) { echecs++; if (echecs <= 40) console.log(`ÉCHEC ${r[0]} ${r[1]} ${quoi} « ${t} » -> ${g}`); }
};
// lecture en kana : reconstruite depuis la clé n'est pas possible ; on prend celle de la colonne alt via l'outil inverse
for (const r of data.communes) {
  const [code, nom, , , , , , altSuf, cles] = r;
  const alt = altSuf.replace(/-[^-]*$/, '');               // rōmaji sans le suffixe (Fuchū-shi -> Fuchū)
  const tige = nom.slice(0, -1);
  verifier(r, nom, 'kanji');
  verifier(r, tige, 'kanji sans suffixe');
  verifier(r, alt, 'romaji');
  verifier(r, altSuf, 'romaji avec son suffixe');
  verifier(r, sansMacrons(alt), 'sans macrons');
  verifier(r, sansMacrons(alt).toUpperCase(), 'majuscules');
  verifier(r, `${sansMacrons(alt)}-${SUF[nom.slice(-1)][1]}`, 'romaji + suffixe');
  verifier(r, kunrei(sansMacrons(alt).toLowerCase()), 'kunrei');
  const h = P.outils.kana(sansMacrons(alt));
  if (h) {
    verifier(r, h, 'hiragana');
    verifier(r, katakana(h), 'katakana');
    verifier(r, h + SUF[nom.slice(-1)][0], 'hiragana + suffixe');
  }
  if (lache(hepburn(P.outils.kana(sansMacrons(alt)) || '') || '') !== cles[1].slice(2)) {
    echecs++; console.log(`ÉCHEC clé ${code} ${nom} ${alt} : ${cles[1]}`);
  }
}
console.log(`${essais} essais, ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
