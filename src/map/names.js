// An invented toponymy: the sound of places in an old itinerary, worn smooth by
// copyists. A name is a pure function of the picture's hash and where the place
// is, so moving the sea does not rechristen the mountains.

import { prng, hashBytes } from '../math.js'

const ONSETS = ['k', 'm', 's', 't', 'th', 'p', 'd', 'ch', 'kh', 'h', 'l', 'n', 'r', 'g', 'b', 'z', 'ph', 'v', 'sk']
const CLUSTERS = ['tr', 'kr', 'pr', 'dr', 'st', 'gr', 'thr']
const VOWELS = ['a', 'a', 'a', 'e', 'e', 'i', 'i', 'o', 'o', 'u', 'y', 'ae', 'ei', 'au']
const CODAS = ['n', 'r', 's', 'l', 'm', 'x']
const ENDINGS = ['a', 'a', 'us', 'um', 'os', 'on', 'ae', 'ia', 'ene', 'ara', 'anda', 'ir', 'esh', 'ion', 'eia', 'ana', 'uk', 'ome', 'isse', 'ad']

// places that exist: the whole point is that these never were
const REAL = new Set(['thapsacus', 'trapezus', 'myriandus', 'tarsus', 'issus', 'sinope', 'larissa', 'opis',
  'paris', 'rome', 'roma', 'athens', 'sparta', 'troy', 'susa', 'sardis', 'ephesus', 'miletus', 'smyrna',
  'ankara', 'tehran', 'shiraz', 'tabriz', 'cunaxa', 'sidon', 'tyre', 'damascus', 'mecca', 'medina', 'kabul',
  'delhi', 'thebes', 'corinth', 'argos', 'chios', 'samos', 'delos', 'naxos', 'paros', 'crete', 'lesbos',
  'gaza', 'arbela', 'merv', 'kerman', 'yazd', 'iran', 'persia', 'syria', 'india', 'sudan', 'sirte', 'baku',
  'dana', 'tyana', 'peltae', 'pylae', 'caenae', 'mespila', 'sittace', 'gymnias', 'harpasus', 'cotyora',
  'kars', 'kish', 'uruk', 'ur', 'mari', 'ebla', 'hama', 'homs', 'amman', 'aden', 'oman', 'muscat',
  'tunis', 'kyoto', 'lima', 'pisa', 'siena', 'verona', 'genoa', 'malta', 'kiev', 'minsk', 'sofia', 'riga',
  'bern', 'oslo', 'cairo', 'khiva', 'bukhara', 'konya', 'adana', 'patara', 'side', 'soli', 'myra', 'elis',
  'kos', 'ios', 'phila', 'philae', 'syros', 'andros', 'tinos', 'milos', 'thera', 'hydra', 'patmos', 'samaria', 'palmyra'])

// English hears things the itinerary never meant
const RUDE = /ass|anus|anal|arse|shit|fuk|fuc|cunt|kunt|cock|kok|dick|dik|tit|piss|cum|sex|porn|nig|neg|fag|rape|kkk|nazi|poo|butt|slut|whor|puss|vag|penis|turd|crap|homo|suck|wank|jiz|boob|muff|twat|prick|knob|nob|git|damn|hell|dum|smeg|pube|semen|spaz|skank|hoe/

export const acceptable = name => !REAL.has(name) && !RUDE.test(name)

function word(random) {
  const pick = list => list[Math.floor(random() * list.length)]
  const middle = random() < 0.62 ? 2 : 1
  let w = '', coda = ''
  for (let i = 0; i < middle; i++) {
    // no cluster after a closed syllable, and the word may open on a vowel
    const onset = i === 0 && random() < 0.18 ? '' : !coda && random() < 0.14 ? pick(CLUSTERS) : pick(ONSETS)
    const vowel = pick(VOWELS)
    coda = random() < 0.2 ? pick(CODAS) : ''
    w += onset + vowel + coda
  }
  const end = pick(ENDINGS)
  // an ending that begins with a vowel needs a consonant to stand on
  if (/[aeiouy]$/.test(w) && /^[aeiou]/.test(end)) w += pick(['n', 'r', 's', 't', 'd', 'm', 'l', 'k', 'ss', 'ph'])
  return w + end
}

// three consonants, three vowels or a stutter are what make a name sound generated
const clumsy = w => /[^aeiouy]{4}|[aeiouy]{3}|(..)\1|x[^aeiouy]|h[^aeiouy]h/.test(w) || w.length < 4 || w.length > 10

const capital = w => w[0].toUpperCase() + w.slice(1)

function proper(random, taken) {
  for (;;) {
    const w = word(random)
    if (clumsy(w) || !acceptable(w) || taken.has(w)) continue
    taken.add(w)
    return capital(w)
  }
}

const hash = (seed, text) => hashBytes(new TextEncoder().encode(text), seed >>> 0 ^ 0x811c9dc5)

// how often a kind wears its kind-word; the sheet's ink already says what it is
const TITLES = {
  summit: [0.35, n => `Mt ${n}`],
  pass: [0.7, n => `Ascent of ${n}`],
  bay: [0.85, n => `Bay of ${n}`],
  headland: [0.85, n => `Cape ${n}`],
  lake: [0.7, n => `Lake ${n}`],
  island: [0, n => n],
  plain: [0.65, n => `Plain of ${n}`],
}

/** Returns name(kind, x, z). Names never repeat within one namer. */
export function createNamer(seed) {
  const taken = new Set()
  return (kind, x, z) => {
    const random = prng(hash(seed, `${kind}:${Math.round(x / 48)}:${Math.round(z / 48)}`))
    const [chance, dress] = TITLES[kind] ?? [0, n => n]
    const worn = random() < chance
    const name = proper(random, taken)
    return worn ? dress(name) : name
  }
}

/** The title of the whole world. */
export function worldName(seed) {
  const random = prng(hash(seed, 'world'))
  const forms = [n => `The Country of ${n}`, n => `The ${n} Uplands`, n => `The Marches of ${n}`,
    n => `${n} and its Coasts`, n => `The Ascent to ${n}`]
  const form = forms[Math.floor(random() * forms.length)]
  return form(proper(random, new Set()))
}
