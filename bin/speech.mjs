/** Lowercase words without accents or punctuation. */
export const words = text =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .match(/[\p{L}\p{N}]+/gu) ?? []

// What a transcriber makes of hums, breath and knocks.
const NOISES = new Set(['mm', 'mmm', 'mhm', 'hm', 'hmm', 'uh', 'um', 'ah', 'eh', 'oh', 'yeah'])
const ORDERS = new Set(['basta', 'para', 'callate', 'silencio', 'espera', 'esperame', 'stop', 'chau', 'quiet', 'enough', 'wait', 'bye', 'mute'])

export const isWords = text => {
  const real = words(text).filter(word => !NOISES.has(word))

  return real.join('').length >= 2
}

/** One stray word does not cut the duck off, unless it is an order to stop. */
export const isInterruption = text => {
  const real = words(text).filter(word => !NOISES.has(word))

  return real.length >= 2 || real.some(word => ORDERS.has(word))
}

/** Loudness of samples from -1 to 1, in dBFS: 0 is the loudest there is. */
export const decibels = samples => {
  let sum = 0
  for (const sample of samples) sum += sample * sample

  return sum === 0 ? -100 : Math.max(-100, 10 * Math.log10(sum / samples.length))
}

const BAR_DB = 4

/** A loudness as a bar from 0, not taken as speech, to 7. */
export const barOf = (level, minLevel) =>
  Math.min(7, Math.max(0, Math.floor((level - minLevel) / BAR_DB) + 1))

const pairs = list => list.slice(1).map((word, i) => `${list[i]} ${word}`)

/** Whether `heard` is the duck's own voice coming back from the speakers. */
export const isEcho = (heard, said) => {
  const mine = words(said)
  const theirs = words(heard)

  if (theirs.length < 2) {
    return theirs.every(word => mine.includes(word))
  }

  const known = new Set(pairs(mine))
  const same = pairs(theirs).filter(pair => known.has(pair)).length

  return same / (theirs.length - 1) >= 0.5
}

export const sentences = text =>
  text
    .split(/(?<=[.!?…])\s+|\n+/)
    .map(sentence => sentence.trim())
    .filter(Boolean)

const GREETING = /^(?:hola|oye|oi|ey|hey|che|ok|okay|hello|hi|desperta|despertate|despierta|escucha|escuchame|wake|up)$/
// A duck's name as it transcribes: Ducky, Docky, Tuki.
const DUCK = /^(?:[dt][aou](?:ck|k|qu)\w{0,3}|duck|pato)$/

/**
 * What follows a call to the duck, as in "hello Duckie, what is a mock?": '' when
 * nothing does, undefined when it is no call. Its name alone calls it too, but
 * not amid other words, which may only be about it.
 */
export const afterWake = (text, name) => {
  const raw = text.trim().split(/\s+/)
  const said = raw.map(word => words(word).join(''))
  const own = words(name)
  const greetings = said.findIndex(word => !GREETING.test(word))

  if (greetings < 0) return undefined
  const isOwn = own.length > 0 && own.every((word, i) => said[greetings + i] === word)
  const size = isOwn ? own.length : DUCK.test(said[greetings]) ? 1 : 0
  const rest = raw.slice(greetings + size).join(' ')

  return size === 0 || (greetings === 0 && rest !== '') ? undefined : rest
}
