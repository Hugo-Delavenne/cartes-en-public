"""Lectures des noms japonais : kana -> romaji Hepburn (affichage) et clé de saisie « lâche ».

La même logique est écrite en JavaScript dans assets/pays.js (saisie du joueur) : les deux doivent rester d'accord,
ce que vérifie outils/verifier_saisie.js sur toutes les communes.

- hepburn(kana)  : Hepburn modifié, voyelles longues ō et ū (おう, おお en début de nom, うう), « n' » devant voyelle
                   ou y ;
- lache(romaji)  : clé de comparaison : minuscules sans diacritiques ni ponctuation, voyelles longues réduites
                   (oo, ou, oh+consonne -> o ; uu -> u ; aa, ii, ee, ei -> a, i, e), « cch » -> « tch ».
"""
import re
import unicodedata

_BASE = {
    'あ': 'a', 'い': 'i', 'う': 'u', 'え': 'e', 'お': 'o',
    'か': 'ka', 'き': 'ki', 'く': 'ku', 'け': 'ke', 'こ': 'ko',
    'が': 'ga', 'ぎ': 'gi', 'ぐ': 'gu', 'げ': 'ge', 'ご': 'go',
    'さ': 'sa', 'し': 'shi', 'す': 'su', 'せ': 'se', 'そ': 'so',
    'ざ': 'za', 'じ': 'ji', 'ず': 'zu', 'ぜ': 'ze', 'ぞ': 'zo',
    'た': 'ta', 'ち': 'chi', 'つ': 'tsu', 'て': 'te', 'と': 'to',
    'だ': 'da', 'ぢ': 'ji', 'づ': 'zu', 'で': 'de', 'ど': 'do',
    'な': 'na', 'に': 'ni', 'ぬ': 'nu', 'ね': 'ne', 'の': 'no',
    'は': 'ha', 'ひ': 'hi', 'ふ': 'fu', 'へ': 'he', 'ほ': 'ho',
    'ば': 'ba', 'び': 'bi', 'ぶ': 'bu', 'べ': 'be', 'ぼ': 'bo',
    'ぱ': 'pa', 'ぴ': 'pi', 'ぷ': 'pu', 'ぺ': 'pe', 'ぽ': 'po',
    'ま': 'ma', 'み': 'mi', 'む': 'mu', 'め': 'me', 'も': 'mo',
    'や': 'ya', 'ゆ': 'yu', 'よ': 'yo',
    'ら': 'ra', 'り': 'ri', 'る': 'ru', 'れ': 're', 'ろ': 'ro',
    'わ': 'wa', 'ゐ': 'i', 'ゑ': 'e', 'を': 'o', 'ゔ': 'vu',
    'ぁ': 'a', 'ぃ': 'i', 'ぅ': 'u', 'ぇ': 'e', 'ぉ': 'o',
}
# い段 + ゃゅょ
_YOON = {'き': 'ky', 'ぎ': 'gy', 'し': 'sh', 'じ': 'j', 'ち': 'ch', 'ぢ': 'j', 'に': 'ny', 'ひ': 'hy', 'び': 'by',
         'ぴ': 'py', 'み': 'my', 'り': 'ry'}
_SMALL_Y = {'ゃ': 'a', 'ゅ': 'u', 'ょ': 'o'}
# ふぁ, てぃ… (rares dans les noms de communes)
_SPECIAL = {'ふぁ': 'fa', 'ふぃ': 'fi', 'ふぇ': 'fe', 'ふぉ': 'fo', 'てぃ': 'ti', 'でぃ': 'di', 'うぃ': 'wi', 'うぇ': 'we',
            'うぉ': 'wo', 'しぇ': 'she', 'じぇ': 'je', 'ちぇ': 'che'}


def hiragana(s):
    """Kana (demi-chasse ou pleine chasse, katakana ou hiragana) -> hiragana, sans espaces."""
    s = unicodedata.normalize('NFKC', s)
    out = []
    for ch in s:
        o = ord(ch)
        if 0x30A1 <= o <= 0x30F6:
            ch = chr(o - 0x60)
        if ch in ' 　・':
            continue
        out.append(ch)
    return ''.join(out)


def _syllables(h):
    """hiragana -> liste de syllabes romaji (っ et ん à part)."""
    out, i = [], 0
    while i < len(h):
        two = h[i:i + 2]
        if two in _SPECIAL:
            out.append(_SPECIAL[two]); i += 2; continue
        if len(two) == 2 and two[0] in _YOON and two[1] in _SMALL_Y:
            out.append(_YOON[two[0]] + _SMALL_Y[two[1]]); i += 2; continue
        ch = h[i]
        if ch == 'っ':
            out.append('っ')
        elif ch == 'ん':
            out.append('ん')
        elif ch == 'ー':
            out.append('ー')
        elif ch in _BASE:
            out.append(_BASE[ch])
        else:
            raise ValueError(f'kana inconnu {ch!r} dans {h!r}')
        i += 1
    return out


def hepburn(kana, macrons=True):
    syl = _syllables(hiragana(kana))
    res = ''
    for k, s in enumerate(syl):
        nxt = syl[k + 1] if k + 1 < len(syl) else ''
        if s == 'っ':
            if nxt.startswith('ch'):
                res += 't'
            elif nxt and nxt[0] not in 'aiueo':
                res += nxt[0]
            continue
        if s == 'ん':
            res += "n'" if nxt and (nxt[0] in 'aiueoy') else 'n'
            continue
        if s == 'ー':
            if macrons and res and res[-1] in 'aiueo':
                res = res[:-1] + {'a': 'ā', 'i': 'ī', 'u': 'ū', 'e': 'ē', 'o': 'ō'}[res[-1]]
            continue
        # voyelles longues : o + う (東海 Tōkai), お + お en début de nom seulement (大野 Ōno ; ailleurs, souvent deux
        # mots : 豊岡 Toyooka), u + う
        if macrons and res and res[-1] == 'o' and not res.endswith("n'o") and (s == 'u' or (s == 'o' and res == 'o')):
            res = res[:-1] + 'ō'
            continue
        if macrons and s == 'u' and res and res[-1] == 'u':
            res = res[:-1] + 'ū'
            continue
        res += s
    return res


def lache(romaji):
    """Clé de comparaison des romaji (toutes les variantes d'écriture ramenées à une seule)."""
    s = unicodedata.normalize('NFKD', romaji.lower())
    s = ''.join(ch for ch in s if not unicodedata.combining(ch))
    s = re.sub(r'[^a-z]', '', s)
    s = re.sub(r'oh(?=[^aiueoy]|$)', 'o', s)
    s = s.replace('cch', 'tch')
    for a, b in (('oo', 'o'), ('ou', 'o'), ('uu', 'u'), ('aa', 'a'), ('ii', 'i'), ('ee', 'e'), ('ei', 'e')):
        while a in s:
            s = s.replace(a, b)
    return s


def majuscule(s):
    return s[:1].upper() + s[1:]
