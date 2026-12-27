/** Fixes to what was dictated and not sent yet, asked for by voice. */
import { slips } from './chats'
import { plain } from './text'

export type Fix = { wrong: string; right: string } | 'last'

// Slips the ears make are taken too: "no dice" for "no dije", "por lo último"
// for "borrá lo último". Only wordings about what was said: "change red to blue" may be the very thing
// they are asking Claude for.
const LAST =
  /^(?:no )?(?:(?:borr[aeo]|ora|por|para|quita|saca|elimina) (?:lo ultimo|la ultima (?:frase|parte|oracion))(?: que dije)?|(?:delete|remove|scratch|drop) (?:the |that )?last (?:part|bit|sentence|one))$/
const FIXES: readonly RegExp[] = [
  /^(?:no,? )?(?:corrige|correg[ií]|corregime|corr[ií]geme)[:,]? (?<wrong>.+?) por (?<right>.+)$/iu,
  /^(?:no,? )?(?:cambia|cambi[aá]) la palabra (?<wrong>.+?) por (?<right>.+)$/iu,
  /^no di(?:je|ce|jo|se) (?<wrong>.+?)[,.;]? (?:sino|di(?:je|ce|jo|se)|quise decir) (?<right>.+)$/iu,
  /^(?<wrong>.+?) se (?:escribe|deletrea)(?: as[ií])?[:,]? (?<right>.+)$/iu,
  /^(?:no,? )?correct[:,]? (?<wrong>.+?) (?:to|with) (?<right>.+)$/iu,
  /^(?:no,? )?change the word (?<wrong>.+?) (?:to|for) (?<right>.+)$/iu,
  /^i (?:didn['’]?t|did not) say (?<wrong>.+?)[,.;]? (?:but|i said|i meant) (?<right>.+)$/iu,
  /^(?<wrong>.+?) is (?:spelled|written)(?: like this)?[:,]? (?<right>.+)$/iu,
]
const LETTERS: Readonly<Record<string, string>> = {
  be: 'b', bi: 'b', ce: 'c', de: 'd', efe: 'f', ge: 'g', hache: 'h', jota: 'j',
  ka: 'k', ca: 'k', ele: 'l', eme: 'm', ene: 'n', eñe: 'ñ', pe: 'p', cu: 'q',
  ere: 'r', erre: 'r', ese: 's', te: 't', uve: 'v', ve: 'v', doblebe: 'w',
  dobleve: 'w', equis: 'x', ye: 'y', zeta: 'z',
}

const trim = (text: string) => text.replace(/^[\s"'«“¿¡]+|[\s"'»”.,;:!?]+$/gu, '')

/** "D, U, C, K" or "de u ce ka" as one word; anything else as it is. */
export const unspell = (text: string): string => {
  const parts = text
    .toLowerCase()
    .replace(/doble (be|ve|u)\b/g, 'dobleve')
    .replace(/i griega/g, 'ye')
    .split(/[\s,.\-–]+/)
    .filter(part => part !== '')
  const letters = parts.map(part => ([...part].length === 1 ? part : LETTERS[part]))

  return parts.length < 2 || letters.includes(undefined) ? text : letters.join('')
}

/** The words without their last sentence. */
export const dropLast = (draft: string): string =>
  draft.replace(/[^.!?…]*[.!?…]*\s*$/u, '').trim()

/** The fix some words ask for, if that is what they are. */
export const fixIn = (text: string): Fix | undefined => {
  const said = trim(text)

  if (LAST.test(plain(said))) return 'last'

  const found = FIXES.findIndex(one => one.test(said))
  const { wrong = '', right = '' } = FIXES[found]?.exec(said)?.groups ?? {}

  return trim(wrong) === '' || trim(right) === ''
    ? undefined
    : { wrong: trim(wrong), right: unspell(trim(right)) }
}

/**
 * The words with one part replaced where it sounds the most like it, since the
 * same word may be heard two ways. Nothing when no part does.
 */
export const mend = (draft: string, { wrong, right }: { wrong: string; right: string }): string | undefined => {
  const all = draft.split(' ')
  const bare = (words: readonly string[]) => plain(words.join(' ')).replace(/ /g, '')
  const wanted = bare(wrong.split(' '))
  const count = wrong.split(' ').length
  let best = { at: -1, size: 0, off: Math.floor(wanted.length / 3) + 1 }

  for (const size of [count, count + 1, count - 1]) {
    for (let at = 0; size > 0 && at + size <= all.length; at += 1) {
      const off = slips(bare(all.slice(at, at + size)), wanted)
      if (off < best.off) best = { at, size, off }
    }
  }

  if (best.at < 0) return undefined

  const old = all.slice(best.at, best.at + best.size).join(' ')
  const [, before = ''] = /^([^\p{L}\p{N}]*)/u.exec(old) ?? []
  const [, after = ''] = /([^\p{L}\p{N}]*)$/u.exec(old) ?? []
  const isCapital = /^[^\p{L}]*\p{Lu}/u.test(old) && best.at === 0
  const word = isCapital ? right.charAt(0).toUpperCase() + right.slice(1) : right

  return [...all.slice(0, best.at), `${before}${word}${after}`, ...all.slice(best.at + best.size)].join(' ')
}
