/* Communes du Japon : ce qui est propre au Japon dans la page de partie (moteur « territoires »,
 * commun/territoires.js) : saisie (kanji, kana ou romaji), groupes de quêtes, quêtes, familles de noms du palmarès.
 * Affichage : noms en rōmaji (par défaut) ou en kanji, au choix du joueur (bouton de l'en-tête, retenu par le
 * navigateur). window.TERRITOIRE_PAYS({ norm }) renvoie { saisie, affichage, groupes, quetes, familles }.
 *
 * Saisie : chaque commune a deux clés (data/communes.json, construites par outils/build_data.py et outils/romaji.py) :
 * « k:<nom en kanji sans 市, 区, 町 ou 村> » et « r:<lecture en romaji, forme lâche> ». saisie.entree(texte) donne les
 * clés à chercher, dans l'ordre :
 *  - kanji : le nom tel quel, puis sans son suffixe (府中市 -> 府中) ;
 *  - kana (hiragana ou katakana) : la lecture, puis sans suffixe (し, く, まち, ちょう, むら, そん), puis le nom écrit
 *    en kana (さいたま) ;
 *  - romaji (Hepburn, kunrei, avec ou sans macrons, « oh », « m » devant b, m, p…) : on le relit en kana, puis comme
 *    ci-dessus. La forme lâche réduit les voyelles longues (ō, ou, oo -> o…) : « Ono » trouve 大野 (Ōno) et 小野 (Ono).
 * Les fonctions hepburn et lache doivent donner le même résultat qu'outils/romaji.py (vérifié par
 * outils/verifier_saisie.js sur toutes les communes). */
'use strict';
window.TERRITOIRE_PAYS = () => {
  // ---------------------------------------------------------------- kana -> romaji (Hepburn sans macrons)
  const BASE = {
    あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
    が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
    ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo', た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
    だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do', な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
    は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho', ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
    ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po', ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
    や: 'ya', ゆ: 'yu', よ: 'yo', ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
    わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'o', ゔ: 'vu', ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
  };
  const YOON = { き: 'ky', ぎ: 'gy', し: 'sh', じ: 'j', ち: 'ch', ぢ: 'j', に: 'ny', ひ: 'hy', び: 'by', ぴ: 'py', み: 'my', り: 'ry' };
  const SMALL_Y = { ゃ: 'a', ゅ: 'u', ょ: 'o' };
  const SPECIAL = { ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo', てぃ: 'ti', でぃ: 'di', うぃ: 'wi', うぇ: 'we', うぉ: 'wo',
    しぇ: 'she', じぇ: 'je', ちぇ: 'che' };

  function hiragana(s) {
    let out = '';
    for (const ch of s.normalize('NFKC')) {
      const o = ch.codePointAt(0);
      if (o >= 0x30A1 && o <= 0x30F6) out += String.fromCodePoint(o - 0x60);
      else if (ch !== ' ' && ch !== '　' && ch !== '・') out += ch;
    }
    return out;
  }
  // null si le texte contient autre chose que des kana
  function hepburn(h) {
    const syl = [];
    for (let i = 0; i < h.length;) {
      const two = h.slice(i, i + 2);
      if (SPECIAL[two]) { syl.push(SPECIAL[two]); i += 2; continue; }
      if (two.length === 2 && YOON[two[0]] && SMALL_Y[two[1]]) { syl.push(YOON[two[0]] + SMALL_Y[two[1]]); i += 2; continue; }
      const ch = h[i];
      if (ch === 'っ' || ch === 'ん' || ch === 'ー') syl.push(ch);
      else if (BASE[ch]) syl.push(BASE[ch]);
      else return null;
      i += 1;
    }
    let res = '';
    syl.forEach((s, k) => {
      const nxt = syl[k + 1] || '';
      if (s === 'っ') {
        if (nxt.startsWith('ch')) res += 't';
        else if (nxt && !'aiueo'.includes(nxt[0])) res += nxt[0];
      } else if (s === 'ん') res += 'n';
      else if (s !== 'ー') res += s;
    });
    return res;
  }
  // même clé lâche qu'outils/romaji.py (lache)
  function lache(r) {
    let s = r.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
    s = s.replace(/oh(?=[^aiueoy]|$)/g, 'o').replace(/cch/g, 'tch');
    for (const [a, b] of [['oo', 'o'], ['ou', 'o'], ['uu', 'u'], ['aa', 'a'], ['ii', 'i'], ['ee', 'e'], ['ei', 'e']]) {
      while (s.includes(a)) s = s.split(a).join(b);
    }
    return s;
  }

  // ---------------------------------------------------------------- romaji -> kana (toutes les transcriptions)
  const R2K = {};
  for (const [k, v] of Object.entries(BASE)) if (!(v in R2K) && !'ぁぃぅぇぉゐゑを'.includes(k)) R2K[v] = k;
  for (const [k, v] of Object.entries(YOON)) for (const [y, w] of Object.entries(SMALL_Y)) if (!(v + w in R2K)) R2K[v + w] = k + y;
  for (const [k, v] of Object.entries(SPECIAL)) if (!(v in R2K)) R2K[v] = k;
  Object.assign(R2K, {
    si: 'し', ti: 'ち', tu: 'つ', hu: 'ふ', zi: 'じ', di: 'ぢ', du: 'づ', wo: 'を', la: 'ら', li: 'り', lu: 'る', le: 'れ', lo: 'ろ',
    sya: 'しゃ', syu: 'しゅ', syo: 'しょ', tya: 'ちゃ', tyu: 'ちゅ', tyo: 'ちょ', cya: 'ちゃ', cyu: 'ちゅ', cyo: 'ちょ',
    zya: 'じゃ', zyu: 'じゅ', zyo: 'じょ', jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ', dya: 'ぢゃ', dyu: 'ぢゅ', dyo: 'ぢょ',
    va: 'ば', vi: 'び', ve: 'べ', vo: 'ぼ', ca: 'か', co: 'こ', cu: 'く', qa: 'か', qo: 'こ',
  });
  const VOW = 'aiueo';
  function kana(r) {
    let s = r.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z']/g, '');
    s = s.replace(/oh(?=[^aiueoy']|$)/g, 'o');
    let out = '';
    for (let i = 0; i < s.length;) {
      const ch = s[i];
      if (ch === "'") { i++; continue; }
      if (ch === 'n') {
        const n1 = s[i + 1] || '';
        if (n1 === "'" || n1 === '') { out += 'ん'; i += n1 ? 2 : 1; continue; }
        if (n1 === 'n') { out += 'ん'; i += VOW.includes(s[i + 2] || '') || s[i + 2] === 'y' ? 1 : 2; continue; }
        if (!VOW.includes(n1) && n1 !== 'y') { out += 'ん'; i++; continue; }
      }
      if (ch === 'm' && 'bmp'.includes(s[i + 1] || '')) { out += 'ん'; i++; continue; }
      if (!VOW.includes(ch) && ch === s[i + 1] && ch !== 'n') { out += 'っ'; i++; continue; }
      if (ch === 't' && s.startsWith('ch', i + 1)) { out += 'っ'; i++; continue; }
      let ok = false;
      for (const len of [3, 2, 1]) {
        const part = s.slice(i, i + len);
        if (R2K[part]) { out += R2K[part]; i += len; ok = true; break; }
      }
      if (!ok) return null;
    }
    return out;
  }

  // ---------------------------------------------------------------- clés de saisie
  const normKanji = (s) => s.normalize('NFKC').replace(/ヶ/g, 'ケ').replace(/ヵ/g, 'カ').replace(/﨑/g, '崎').replace(/髙/g, '高').replace(/\s/g, '');
  const SUF_KANJI = '市区町村';
  const SUF_KANA = ['ちょう', 'まち', 'むら', 'そん', 'し', 'く'];
  const SUF_ROMAJI = ['machi', 'cho', 'mura', 'son', 'shi', 'ku'];
  const KANA_SEUL = /^[ぁ-ゖァ-ヺーｦ-ﾟ\s・]+$/;
  function entree(text) {
    const t = text.normalize('NFKC').trim();
    const keys = [];
    const push = (k) => { if (k && !keys.includes(k)) keys.push(k); };
    if (/[^\x00-\x7f]/.test(t.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''))) {
      const k = normKanji(t);
      const kanjiKeys = [`k:${k}`];
      if (k.length > 1 && SUF_KANJI.includes(k[k.length - 1])) kanjiKeys.push(`k:${k.slice(0, -1)}`);
      // kana seuls : la lecture d'abord (みやこ : 宮古市 et みやこ町), puis le nom écrit en kana
      if (!KANA_SEUL.test(t)) kanjiKeys.forEach(push);
      if (KANA_SEUL.test(t)) {
        const h = hiragana(t).replace(/ー/g, '');
        const r = hepburn(h);
        if (r !== null) push(`r:${lache(r)}`);
        for (const suf of SUF_KANA) {
          if (h.length > suf.length && h.endsWith(suf)) {
            const r2 = hepburn(h.slice(0, -suf.length));
            if (r2 !== null) push(`r:${lache(r2)}`);
          }
        }
        kanjiKeys.forEach(push);
      }
      return keys;
    }
    const h = kana(t);
    const r = lache(h !== null ? hepburn(h) || t : t);
    push(`r:${r}`);
    for (const suf of SUF_ROMAJI) if (r.length > suf.length + 1 && r.endsWith(suf)) push(`r:${r.slice(0, -suf.length)}`);
    return keys;
  }
  // Tōkyō (東京都) n’est pas une commune : on cherche ses arrondissements
  const TOKYO = new Set(['r:tokyo', 'r:tokyoto', 'k:東京', 'k:東京都']);
  const inconnu = (text) => (entree(text).some((k) => TOKYO.has(k))
    ? 'Tōkyō (東京) n’est pas une commune au sens administratif : ici, on cherche ses 23 arrondissements.'
    : null);

  // ---------------------------------------------------------------- affichage : rōmaji (par défaut) ou kanji
  // c.nom : nom officiel en kanji (府中市) ; c.alt : rōmaji Hepburn avec le suffixe (Fuchū-shi). En rōmaji, on
  // écrit le nom sans suffixe (Fuchū) ; en kanji, le nom complet (府中市), et le groupe d'homonymes sans suffixe (府中).
  // L'infobulle donne le rōmaji avec suffixe et les kanji. Préfecture qui porte le nom d'une commune pas encore
  // trouvée : nom caché (masquerDeps).
  const sansSuffixe = (c) => c.alt.replace(/-[^-]*$/, '');
  const affichage = {
    modes: [{ id: 'romaji', libelle: 'Rōmaji' }, { id: 'kanji', libelle: '漢字' }],
    nom: (c, m) => (m === 'kanji' ? c.nom : sansSuffixe(c)),
    groupe: (c, m) => (m === 'kanji' ? c.nom.slice(0, -1) : sansSuffixe(c)),
    info: (c) => `${c.alt} · ${c.nom}`,
    masquerDeps: true,
  };

  // ---------------------------------------------------------------- quêtes
  const tige = (c) => c.nom.slice(0, -1);
  const liste = (pairs) => { const s = new Set(pairs.map(([d, n]) => `${d}|${n}`)); return (c) => s.has(`${c.dep}|${c.nom}`); };
  // chefs-lieux des préfectures (Tōkyō : Shinjuku, siège du gouvernement métropolitain)
  const CHEFS_LIEUX = [['01', '札幌市'], ['02', '青森市'], ['03', '盛岡市'], ['04', '仙台市'], ['05', '秋田市'], ['06', '山形市'],
    ['07', '福島市'], ['08', '水戸市'], ['09', '宇都宮市'], ['10', '前橋市'], ['11', 'さいたま市'], ['12', '千葉市'],
    ['13', '新宿区'], ['14', '横浜市'], ['15', '新潟市'], ['16', '富山市'], ['17', '金沢市'], ['18', '福井市'], ['19', '甲府市'],
    ['20', '長野市'], ['21', '岐阜市'], ['22', '静岡市'], ['23', '名古屋市'], ['24', '津市'], ['25', '大津市'], ['26', '京都市'],
    ['27', '大阪市'], ['28', '神戸市'], ['29', '奈良市'], ['30', '和歌山市'], ['31', '鳥取市'], ['32', '松江市'], ['33', '岡山市'],
    ['34', '広島市'], ['35', '山口市'], ['36', '徳島市'], ['37', '高松市'], ['38', '松山市'], ['39', '高知市'], ['40', '福岡市'],
    ['41', '佐賀市'], ['42', '長崎市'], ['43', '熊本市'], ['44', '大分市'], ['45', '宮崎市'], ['46', '鹿児島市'], ['47', '那覇市']];
  // villes désignées par ordonnance (政令指定都市)
  const DESIGNEES = [['01', '札幌市'], ['04', '仙台市'], ['11', 'さいたま市'], ['12', '千葉市'], ['14', '横浜市'], ['14', '川崎市'],
    ['14', '相模原市'], ['15', '新潟市'], ['22', '静岡市'], ['22', '浜松市'], ['23', '名古屋市'], ['26', '京都市'], ['27', '大阪市'],
    ['27', '堺市'], ['28', '神戸市'], ['33', '岡山市'], ['34', '広島市'], ['40', '北九州市'], ['40', '福岡市'], ['43', '熊本市']];
  const has = (k) => (c) => tige(c).includes(k);
  const groupes = ['Population', 'Territoire', 'Statut', 'Noms'];
  const quetes = [
    { g: 0, name: 'Moins de 1 000 habitants', unit: 'c', test: (c) => c.pop < 1000 },
    { g: 0, name: 'Plus de 300 000 habitants', unit: 'c', test: (c) => c.pop > 300000 },
    { g: 0, name: 'Plus d’un million d’habitants', unit: 'c', test: (c) => c.pop > 1000000 },
    { g: 0, name: '25 % de la population', desc: 'de tout le Japon', goal: 0.25, share: 'pop' },
    { g: 0, name: '50 % de la population', desc: 'de tout le Japon', goal: 0.5, share: 'pop' },
    { g: 0, name: '67 % de la population', desc: 'de tout le Japon', goal: 0.67, share: 'pop' },
    { g: 1, name: 'Confettis', desc: 'communes de moins de 10 km²', unit: 'c', test: (c) => c.area !== null && c.area < 1000 },
    { g: 1, name: 'Géantes', desc: 'communes de plus de 1 000 km²', unit: 'c', test: (c) => c.area !== null && c.area > 100000 },
    { g: 1, name: '10 % du territoire', desc: 'de tout le Japon', goal: 0.1, share: 'area' },
    { g: 1, name: '15 % du territoire', desc: 'de tout le Japon', goal: 0.15, share: 'area' },
    { g: 1, name: '20 % du territoire', desc: 'de tout le Japon', goal: 0.2, share: 'area' },
    { g: 1, name: '25 % du territoire', desc: 'de tout le Japon', goal: 0.25, share: 'area' },
    { g: 1, name: '30 % du territoire', desc: 'de tout le Japon', goal: 0.3, share: 'area' },
    { g: 2, name: 'Chefs-lieux', desc: 'les 47 chefs-lieux de préfecture (pour Tōkyō, l’arrondissement du gouvernement métropolitain)', unit: 'c', restants: true, test: liste(CHEFS_LIEUX) },
    { g: 2, name: 'Villes désignées', desc: 'les 20 villes désignées par ordonnance (政令指定都市)', unit: 'c', test: liste(DESIGNEES) },
    { g: 2, name: 'Les 23 arrondissements', desc: 'les arrondissements spéciaux de Tōkyō (特別区)', unit: 'c',
      test: (c) => c.dep === '13' && c.nom.endsWith('区') },
    { g: 2, name: 'Villages', desc: 'communes au statut de village (村)', unit: 'c', test: (c) => c.nom.endsWith('村') },
    { g: 3, name: 'Un seul kanji', desc: 'noms d’un seul caractère', unit: 'n', test: (c) => [...tige(c)].length === 1 },
    { g: 3, name: 'Points cardinaux', desc: 'noms qui commencent par 東, 西, 南 ou 北', unit: 'n', test: (c) => /^[東西南北]/.test(tige(c)) },
    { g: 3, name: 'Montagnes', desc: 'noms avec 山 (yama, san)', unit: 'n', test: has('山') },
    { g: 3, name: 'Rivières', desc: 'noms avec 川 (kawa, gawa)', unit: 'n', test: has('川') },
    { g: 3, name: 'Îles', desc: 'noms avec 島 (shima, jima)', unit: 'n', test: has('島') },
    { g: 3, name: 'Rizières', desc: 'noms avec 田 (ta, da)', unit: 'n', test: has('田') },
  ];
  // familles de noms des collectionneurs (palmarès)
  const familles = [
    ['山 yama', has('山')], ['川 kawa', has('川')], ['田 ta', has('田')], ['島 shima', has('島')], ['野 no', has('野')],
    ['津 tsu', has('津')], ['大 ō', has('大')], ['松 matsu', has('松')],
  ];
  // parDep : groupe ajouté par le moteur, une quête par préfecture (complétion, cadrage de la carte)
  return { saisie: { entree, inconnu }, affichage, groupes, quetes, familles, parDep: 'Préfectures', outils: { hiragana, hepburn, lache, kana } };
};
