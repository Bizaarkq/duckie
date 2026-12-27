import { plain } from './text'

const TIME = '(?:segund(?:o|ito)s?|minut(?:o|ito)s?|moment(?:o|ito)s?|ratito|rato)'
const MOMENT = '(?:seconds?|secs?|minutes?|moments?|bit)'
// How "wait for me" is said, slips of the transcription included ("eferame").
const WAITS = [
  'e(?:sp|f|sf)er(?:a|ame|ate|en|enme|e|eme)(?: ahi)?(?: (?:un|unos) (?:poco|poquito))?',
  'aguanta(?:me)?',
  `(?:(?:dame|deme|espera|esperame) )?(?:un|una|unos|\\d+) ${TIME}`,
  '(?:deja|dejame|dejeme)(?: que)? (?:pensar(?:lo)?|piense|pienso|lo pienso)',
  '(?:todavia |aun )?(?:lo )?estoy pensando(?:lo)?(?: todavia)?',
  'no lo (?:mandes|envies)(?: todavia| aun)?',
  `wait(?: for me| up)?(?: an?)?(?: ${MOMENT})?`,
  `(?:hold|hang) on(?: an? ${MOMENT})?`,
  `(?:(?:just|give me) )*(?:a|one|\\d+)(?: more)? ${MOMENT}`,
  'let me think(?: about it)?',
  '(?:im |i am )?still thinking',
  'dont send it(?: yet)?',
  // Portuguese, French, Italian and German.
  '(?:me )?espera ai',
  'attend[sz](?:(?: |)moi)?',
  'aspetta(?:mi)?',
  'warte(?: mal)?',
].join('|')
const STOPS = 'stop|para|detente|detenete|frena|alto'
const FILLERS =
  'no|si|eh|em|ehm|este|ah|oh|mm+|hm+|uh|um|bueno|ok|okay|pues|entonces|justamente|a ver|por favor|please|so|well|hey|duckie'

const only = (waits: string) =>
  new RegExp(`^(?:(?:${FILLERS}) )*(?:${waits})(?: (?:${FILLERS}|${waits}))*$`)
const WAIT = only(WAITS)
const WAIT_OR_STOP = only(`${WAITS}|${STOPS}`)

/**
 * What is left to send of words that end by asking for time to think: '' when
 * they ask for nothing else, undefined when they do not ask for it. With
 * `hasDraft` a bare "stop" asks for it too: there is something to hold back.
 */
export const beforeWait = (text: string, hasDraft = false): string | undefined => {
  if ((hasDraft ? WAIT_OR_STOP : WAIT).test(plain(text))) {
    return ''
  }

  const clauses = text.trim().split(/(?<=[.,;!?…])\s+/)
  const at = clauses.findIndex(
    (_, i) => i > 0 && WAIT.test(plain(clauses.slice(i).join(' '))),
  )

  return at < 0 ? undefined : clauses.slice(0, at).join(' ').replace(/[,;]$/, '')
}
