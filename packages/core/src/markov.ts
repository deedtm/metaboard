import type { Lang } from './types.js';

interface NgramBucket {
  chars: string[];
  bounds: number[];
}

const NGRAM_SIZE = 2;

const RU_CORPUS: readonly string[] = [
  'барс', 'бобр', 'волк', 'ворон', 'выдра', 'енот', 'журавль', 'зебра', 'ирис', 'камыши',
  'карась', 'кедр', 'клевер', 'клёст', 'коала', 'котик', 'краб', 'кречет', 'кролик', 'крыж',
  'лань', 'лебедь', 'лемур', 'лисик', 'лось', 'лучик', 'медведь', 'мох', 'муравьи', 'нарвал',
  'норка', 'окунь', 'олень', 'орел', 'панда', 'песец', 'пингвин', 'пони', 'пума', 'рысь',
  'сайга', 'серна', 'синица', 'снегирь', 'соболь', 'сова', 'сокол', 'сурок', 'сычик', 'тапир',
  'тигр', 'тукан', 'тюлень', 'уж', 'улитка', 'утка', 'фазан', 'филин', 'хомяк', 'хорь',
  'чайка', 'черепаха', 'чиж', 'шмель', 'щегол', 'ягуар', 'ястреб', 'берег', 'бирюза', 'бриз',
  'бухта', 'василёк', 'ветер', 'волна', 'галька', 'горка', 'гроза', 'дождик', 'долина', 'дубок',
  'залив', 'заря', 'звезда', 'зефир', 'знак', 'избушка', 'искра', 'иней', 'камень', 'капля',
  'кварц', 'кленок', 'ключ', 'ковер', 'комета', 'коралл', 'костер', 'край', 'круг', 'лагуна',
  'ландыш', 'лесок', 'лист', 'лодка', 'луна', 'маяк', 'метель', 'мираж', 'море', 'мостик',
  'мрамор', 'небо', 'облако', 'озеро', 'остров', 'отблеск', 'парус', 'песок', 'пихта', 'пламя',
  'плющ', 'полюс', 'порог', 'поток', 'праздник', 'прибой', 'причал', 'простор', 'прудик', 'путь',
  'радуга', 'рассвет', 'речка', 'роса', 'роща', 'рубин', 'ручей', 'сады', 'север', 'сирень',
  'скала', 'снежок', 'солнце', 'сосна', 'степь', 'струна', 'сумерки', 'сфера', 'танец', 'тепло',
  'тишь', 'тополь', 'тропа', 'туман', 'узор', 'утро', 'факел', 'фиалка', 'флаг', 'флот',
  'хвоя', 'холмик', 'хруст', 'цветок', 'циркуль', 'шарф', 'шелест', 'шторм', 'шурш', 'янтарь',
  'ясень', 'арбуз', 'банан', 'булка', 'ваниль', 'вишня', 'груша', 'джемик', 'дынька', 'ежевика',
  'инжир', 'какао', 'карамель', 'кисель', 'клубень', 'клюква', 'кокос', 'компот', 'корица', 'лимон',
  'малина', 'манго', 'мармелад', 'медок', 'миндаль', 'мускат', 'мята', 'нектар', 'олива', 'орех',
  'пастила', 'персик', 'пирог', 'пряник', 'пудинг', 'сливка', 'смородина', 'суфле', 'сырок', 'творог',
  'финик', 'фруктик', 'халва', 'цитрус', 'чаек', 'черника', 'шафран', 'яблоко', 'ягода', 'бубен',
  'винил', 'гармонь', 'глобус', 'гуашь', 'диван', 'домино', 'жасмин', 'зерно', 'карта', 'книжка',
  'компас', 'краски', 'кубик', 'лента', 'лотос', 'магнит', 'макет', 'мелок', 'мотив', 'нотка',
  'огонь', 'пазлик', 'перо', 'пикник', 'плед', 'подушка', 'призма', 'рисунок', 'рюкзак', 'свиток',
  'секрет', 'сказка', 'слайм', 'спица', 'стежок', 'стикер', 'стул', 'сюжет', 'тетрадь', 'тоник',
  'уголек', 'улыбка', 'фонарь', 'холст', 'чашка', 'число', 'шарик', 'шкаф', 'эскиз', 'юмор'
];

const EN_CORPUS: readonly string[] = [
  'acorn', 'alder', 'amber', 'anchor', 'apple', 'aspen', 'aster', 'aurora', 'badge', 'bamboo',
  'basil', 'beacon', 'bean', 'bear', 'beaver', 'berry', 'birch', 'bloom', 'breeze', 'brook',
  'bubble', 'bunny', 'cactus', 'canyon', 'cedar', 'chai', 'chalk', 'cherry', 'chime', 'citrus',
  'clay', 'clover', 'cloud', 'cobalt', 'cocoa', 'comet', 'coral', 'cotton', 'cove', 'crane',
  'creek', 'crumb', 'cypress', 'daisy', 'dawn', 'deer', 'delta', 'dew', 'doodle', 'dove',
  'drift', 'dune', 'dusk', 'echo', 'elm', 'ember', 'fable', 'falcon', 'fawn', 'feather',
  'fern', 'fig', 'finch', 'fjord', 'flame', 'flint', 'flora', 'flute', 'fog', 'forest',
  'fox', 'frog', 'frost', 'garden', 'garnet', 'ginger', 'glade', 'glow', 'goose', 'grain',
  'grove', 'gull', 'harbor', 'hazel', 'heather', 'heron', 'hill', 'hollow', 'honey', 'iris',
  'island', 'ivy', 'jade', 'jasmine', 'jay', 'juniper', 'kelp', 'kestrel', 'kettle', 'kiwi',
  'kite', 'koala', 'lagoon', 'larch', 'lark', 'latex', 'laurel', 'leaf', 'lemon', 'lemur',
  'lichen', 'lilac', 'lily', 'linden', 'linen', 'llama', 'lodge', 'lotus', 'lynx', 'mango',
  'maple', 'marble', 'marsh', 'meadow', 'melon', 'mint', 'mist', 'mocha', 'moose', 'moss',
  'moth', 'muffin', 'nectar', 'nest', 'newt', 'noodle', 'nutmeg', 'oak', 'oasis', 'olive',
  'onyx', 'opal', 'orbit', 'orchid', 'oriole', 'otter', 'owl', 'panda', 'peach', 'pearl',
  'pebble', 'pecan', 'pelican', 'pepper', 'petal', 'pine', 'pip', 'plover', 'plum', 'plume',
  'pocket', 'pollen', 'pond', 'poplar', 'poppy', 'puffin', 'pulse', 'quartz', 'quail', 'quill',
  'rabbit', 'radish', 'rain', 'raven', 'reed', 'reef', 'ridge', 'ripple', 'river', 'robin',
  'rowan', 'ruby', 'sage', 'salmon', 'sand', 'scoop', 'seal', 'seed', 'sesame', 'shell',
  'shore', 'sierra', 'silver', 'sketch', 'sky', 'slate', 'sleet', 'slope', 'smoke', 'snail',
  'snow', 'sorrel', 'spark', 'sparrow', 'spice', 'spruce', 'squash', 'squid', 'star', 'stone',
  'stork', 'storm', 'straw', 'stream', 'sugar', 'sumac', 'sun', 'sunny', 'swallow', 'swift',
  'syrup', 'tango', 'teal', 'thistle', 'thrush', 'thyme', 'tide', 'tiger', 'timber', 'toast',
  'topaz', 'trail', 'tulip', 'tundra', 'turtle', 'twig', 'umber', 'valley', 'velvet', 'violet',
  'waffle', 'walnut', 'wave', 'willow', 'wind', 'wren', 'yarrow', 'zenith', 'zest', 'zephyr'
];

const RU_VOWELS = /[аеёиоуыэюя]/i;
const EN_VOWELS = /[aeiouy]/i;

function bisectRight(bounds: readonly number[], value: number): number {
  let lo = 0;
  let hi = bounds.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (value < bounds[mid]) hi = mid;
    else lo = mid + 1;
  }
  return Math.min(lo, bounds.length - 1);
}

class MarkovChain {
  private readonly n: number;
  private readonly ngrams = new Map<string, NgramBucket>();
  private readonly dictionary: Set<string>;
  private readonly fallback: string;

  constructor(words: readonly string[], n = NGRAM_SIZE, fallback = 'lumen') {
    this.n = n;
    this.fallback = fallback;
    this.dictionary = new Set(words.map((w) => w.trim().toLowerCase()));
    const prefix = '^'.repeat(n);
    const counts = new Map<string, Map<string, number>>();

    for (const raw of words) {
      const word = raw.trim().toLowerCase();
      if (!word) continue;
      const padded = `${prefix}${word}$`;
      for (let i = 0; i + n < padded.length; i += 1) {
        const key = padded.slice(i, i + n);
        const nextChar = padded[i + n];
        let bucket = counts.get(key);
        if (!bucket) {
          bucket = new Map<string, number>();
          counts.set(key, bucket);
        }
        bucket.set(nextChar, (bucket.get(nextChar) ?? 0) + 1);
      }
    }

    for (const [key, charMap] of counts.entries()) {
      const pairs = [...charMap.entries()].sort((a, b) => b[1] - a[1]);
      const chars: string[] = [];
      const bounds: number[] = [];
      let total = 0;
      for (const [ch, freq] of pairs) {
        total += freq;
        chars.push(ch);
        bounds.push(total);
      }
      this.ngrams.set(key, { chars, bounds });
    }
  }

  sampleRaw(minLength: number, maxLength: number, rand: () => number): string {
    const startKey = '^'.repeat(this.n);
    let curr = startKey;
    let out = '';
    let safety = 0;

    while (safety < 200) {
      safety += 1;
      const bucket = this.ngrams.get(curr);
      if (!bucket) {
        curr = startKey;
        out = '';
        continue;
      }
      const r = Math.floor(rand() * bucket.bounds[bucket.bounds.length - 1]);
      const nextChar = bucket.chars[bisectRight(bucket.bounds, r)];

      if (nextChar === '$' || out.length >= maxLength) {
        if (out.length >= minLength) {
          return out;
        }
        curr = startKey;
        out = '';
        continue;
      }

      out += nextChar;
      curr = curr.slice(1) + nextChar;
    }

    return out || this.fallback;
  }

  hasWord(word: string): boolean {
    return this.dictionary.has(word.toLowerCase());
  }
}

const CHAINS: Record<Lang, MarkovChain> = {
  ru: new MarkovChain(RU_CORPUS, NGRAM_SIZE, 'лумен'),
  en: new MarkovChain(EN_CORPUS, NGRAM_SIZE, 'lumen')
};

function capitalize(word: string): string {
  if (!word) return word;
  return word[0].toUpperCase() + word.slice(1);
}

export function generateMarkovNickname(
  lang: Lang,
  rand: () => number = Math.random
): string {
  const chain = CHAINS[lang];
  const vowelRegex = lang === 'ru' ? RU_VOWELS : EN_VOWELS;
  let fallback = '';

  for (let attempt = 0; attempt < 24; attempt += 1) {
    const candidate = chain.sampleRaw(4, 9, rand);
    if (!vowelRegex.test(candidate)) continue;
    if (/(.)\1\1/i.test(candidate)) continue;
    if (candidate.length < 4 || candidate.length > 9) continue;
    if (!fallback) fallback = candidate;
    if (!chain.hasWord(candidate)) {
      return capitalize(candidate);
    }
  }

  return capitalize(fallback || (lang === 'ru' ? 'лумик' : 'lumis'));
}
