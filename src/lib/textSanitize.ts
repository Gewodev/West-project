const MOJIBAKE_PAIRS: readonly [RegExp, string][] = [
  [/Ã¡/g, 'á'],
  [/Ã©/g, 'é'],
  [/Ã­/g, 'í'],
  [/Ã³/g, 'ó'],
  [/Ãº/g, 'ú'],
  [/Ã±/g, 'ñ'],
  [/Ã¼/g, 'ü'],
  [/Ã\u0081/g, 'Á'],
  [/Ã‰/g, 'É'],
  [/Ã\u008d/g, 'Í'],
  [/Ã“/g, 'Ó'],
  [/Ãš/g, 'Ú'],
  [/Ã‘/g, 'Ñ'],
  [/Ãœ/g, 'Ü'],
  [/Ã§/g, 'ç'],
  [/Ã‡/g, 'Ç'],
  [/Ã¨/g, 'è'],
  [/Ã /g, 'à'],
  [/Ãª/g, 'ê'],
  [/Ã´/g, 'ô'],
  [/Ã¢/g, 'â'],
  [/Ã®/g, 'î'],
  [/Ã»/g, 'û'],
  [/â€™/g, "'"],
  [/â€˜/g, "'"],
  [/â€œ/g, '"'],
  [/â€\u009d/g, '"'],
  [/â€“/g, '-'],
  [/â€”/g, '-'],
  [/Â¿/g, '¿'],
  [/Â¡/g, '¡'],
  [/Â(?=\s|$)/g, ''],
];

const FFFD_WORD_RULES: readonly [RegExp, string | ((...args: string[]) => string)][] = [
  [/jos\uFFFD+/gi, 'José'],
  [/mar\uFFFDa/gi, 'María'],
  [/jes\uFFFDs/gi, 'Jesús'],
  [/ram\uFFFDn/gi, 'Ramón'],
  [/rub\uFFFDn/gi, 'Rubén'],
  [/andr\uFFFDs/gi, 'Andrés'],
  [/sebasti\uFFFDn/gi, 'Sebastián'],
  [/nicol\uFFFDs/gi, 'Nicolás'],
  [/mart\uFFFDnez/gi, 'Martínez'],
  [/mart\uFFFDn/gi, 'Martín'],
  [/joaqu\uFFFDn/gi, 'Joaquín'],
  [/sof\uFFFDa/gi, 'Sofía'],
  [/luc\uFFFDa/gi, 'Lucía'],
  [/am\uFFFDn/gi, 'Amén'],
  [/l\uFFFDpez/gi, 'López'],
  [/p\uFFFDrez/gi, 'Pérez'],
  [/garc\uFFFDa/gi, 'García'],
  [/s\uFFFDnchez/gi, 'Sánchez'],
  [/g\uFFFDmez/gi, 'Gómez'],
  [/hern\uFFFDndez/gi, 'Hernández'],
  [/rodr\uFFFDguez/gi, 'Rodríguez'],
  [/fern\uFFFDndez/gi, 'Fernández'],
  [/ram\uFFFDrez/gi, 'Ramírez'],
  [/gonz\uFFFDlez/gi, 'González'],
  [/d\uFFFDaz/gi, 'Díaz'],
  [/jim\uFFFDnez/gi, 'Jiménez'],
  [/c\uFFFDsar/gi, 'César'],
  [/h\uFFFDctor/gi, 'Héctor'],
  [/v\uFFFDctor/gi, 'Víctor'],
  [/ra\uFFFDl/gi, 'Raúl'],
  [/iv\uFFFDn/gi, 'Iván'],
  [/adri\uFFFDn/gi, 'Adrián'],
  [/\uFFFDngel/gi, 'Ángel'],
  [/\uFFFDscar/gi, 'Óscar'],
  [/\uFFFDlbum/gi, 'Álbum'],
  [/\uFFFDltim(o|a|os|as)/gi, 'Últim$1'],
  [/([A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{2,})(ci|si)\uFFFDn/gi, '$1$2ón'],
  [/coraz\uFFFDn/gi, 'corazón'],
  [/raz\uFFFDn/gi, 'razón'],
  [/perd\uFFFDn/gi, 'perdón'],
  [/adi\uFFFDs/gi, 'adiós'],
  [/m\uFFFDsica/gi, 'música'],
  [/ac\uFFFDstic(o|a|os|as)/gi, 'acústic$1'],
  [/cl\uFFFDsic(o|a|os|as)/gi, 'clásic$1'],
  [/rom\uFFFDntic(o|a|os|as)/gi, 'romántic$1'],
  [/d\uFFFDa(s)?/gi, 'día$1'],
  [/m\uFFFDa(s)?/gi, 'mía$1'],
  [/m\uFFFDs\b/gi, 'más'],
  [/tambi\uFFFDn/gi, 'también'],
  [/despu\uFFFDs/gi, 'después'],
  [/est\uFFFD(n|s)?\b/gi, 'está$1'],
  [/ser\uFFFD(n|s)?\b/gi, 'será$1'],
  [/ni\uFFFD(o|a|os|as)/gi, 'niñ$1'],
  [/a\uFFFD(o|os)\b/gi, 'añ$1'],
  [/sue\uFFFD(o|os|a|as)/gi, 'sueñ$1'],
  [/so\uFFFDar/gi, 'soñar'],
  [/ma\uFFFDana(s)?/gi, 'mañana$1'],
  [/extra\uFFFD(o|a|os|as|ar)/gi, 'extrañ$1'],
  [/espa\uFFFDol(a|es|as)?/gi, 'español$1'],
  [/qui\uFFFDn(es)?/gi, 'quién$1'],
  [/qu\uFFFD\b/gi, 'qué'],
  [/c\uFFFDmo\b/gi, 'cómo'],
  [/d\uFFFDnde\b/gi, 'dónde'],
  [/cu\uFFFDndo\b/gi, 'cuándo'],
  [/jam\uFFFDs\b/gi, 'jamás'],
  [/adem\uFFFDs\b/gi, 'además'],
  [/atr\uFFFDs\b/gi, 'atrás'],
  [/f\uFFFDcil(es)?/gi, 'fácil$1'],
  [/dif\uFFFDcil(es)?/gi, 'difícil$1'],
  [/h\uFFFDroe(s)?/gi, 'héroe$1'],
  [/fr\uFFFD(o|a|os|as)/gi, 'frí$1'],
  [/r\uFFFD(o|os)\b/gi, 'rí$1'],
  [/vac\uFFFD(o|a|os|as)/gi, 'vací$1'],
  [/para\uFFFDs(o|os)/gi, 'paraís$1'],
  [/aqu\uFFFD\b/gi, 'aquí'],
  [/all\uFFFD\b/gi, 'allí'],
  [/as\uFFFD\b/gi, 'así'],
  [/caf\uFFFD(s)?\b/gi, 'café$1'],
  [/beb\uFFFD(s)?\b/gi, 'bebé$1'],
];

function matchCase(source: string, target: string): string {
  const letters = source.replace(/\uFFFD/g, '').trim();
  if (!letters) return target;
  if (letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) {
    return target.toUpperCase();
  }
  const first = letters.charAt(0);
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return target.charAt(0).toUpperCase() + target.slice(1);
  }
  return target.charAt(0).toLowerCase() + target.slice(1);
}

function repairSpanishFffd(input: string): string {
  let out = input;
  for (const [pattern, replacement] of FFFD_WORD_RULES) {
    if (typeof replacement === 'string') {
      out = out.replace(pattern, (...args) => {
        const match = args[0] as string;
        const resolved = replacement.replace(/\$(\d)/g, (_, d) => String(args[Number(d)] || ''));
        return matchCase(match, resolved);
      });
    } else {
      out = out.replace(pattern, replacement);
    }
  }
  return out;
}

export function hasCorruptedDisplayText(raw: unknown): boolean {
  if (typeof raw !== 'string' || !raw) return false;
  return /\uFFFD|[ÃâÂ][^\x00-\x7F]?/.test(raw);
}

/**
 * Clean song/artist/playlist display metadata to repair damaged Spanish accents,
 * remove remaining replacement characters (U+FFFD), control bytes, and common
 * Latin1-as-UTF8 mojibake sequences before displaying or saving.
 */
export function cleanMusicDisplayText(raw: unknown): string {
  if (raw == null) return '';
  let text = String(raw);
  if (!text) return '';
  if (/[ÃâÂ]/.test(text)) {
    for (const [pattern, replacement] of MOJIBAKE_PAIRS) {
      text = text.replace(pattern, replacement);
    }
  }
  if (text.includes('\uFFFD')) {
    text = repairSpanishFffd(text);
    text = text.replace(/\uFFFD+/g, '');
  }
  text = text.replace(/[\u0000-\u001F\u007F]/g, ' ');
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}
