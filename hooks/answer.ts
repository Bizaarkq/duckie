import { bestOf } from './chats'
import { plain } from './text'

const YES = '(?:si|yes|ok|okay|dale|bueno|claro|sure) '
const ALLOW = new RegExp(
  `^(?:${YES})*(?:(?:te |se )?lo (?:permito|autorizo|apruebo)|(?:permit|autoriz|aprueb|aprob)[aeiou]+(?:lo|selo|do)|autorizo|permiso concedido|(?:te doy|tenes|tienes) permiso|(?:i )?(?:allow|approve|authorize) (?:it|that|this)|permission granted|you have (?:my )?permission)(?: por favor| please| claude| duckie)*$`,
)
const DENY =
  /^(?:(?:no|nope|nunca) ?)+$|^(?:no )*(?:no (?:lo |te lo )?(?:\w+ )?(?:permit|autori|aprueb|hag)\w*|(?:rechaz|deneg|denieg)\w*(?: eso)?|(?:i )?(?:deny|reject|refuse) (?:it|that|this)|(?:dont|do not) (?:allow|approve|authorize|do) (?:it|that|this)|permission denied|permiso denegado)(?: por favor| please| claude| duckie)*$/
const AGREES = /^(?:(?:si|yes|yeah|yep|ok|okay|dale|bueno|claro|sure|hacelo|hazlo|do it|go ahead|adelante) ?)+$/

// "Permitilo" often transcribes as "permitido".
/**
 * What words say about a permission. Only a whole phrase allows, since a "yes"
 * may be meant for someone else in the room: that one is `unsure`. Saying no
 * risks nothing, so any plain one counts.
 */
export const permissionIn = (text: string): 'allow' | 'deny' | 'unsure' | undefined => {
  const said = plain(text)

  if (DENY.test(said)) return 'deny'
  if (ALLOW.test(said)) return 'allow'

  return AGREES.test(said) ? 'unsure' : undefined
}

export const isRepeat = (text: string): boolean =>
  /^(?:(?:me )?(?:lo )?(?:repeti|repite|repetis|repites)(?:lo|melo|me)?|como dijiste|que dijiste|(?:say|repeat) (?:it|that)(?: again)?|repeat|what did you say)$/.test(
    plain(text),
  )

const NUMBERS: readonly RegExp[] = [
  /^(?:1|un|uno|una|primer|primero|primera|one|first)$/,
  /^(?:2|dos|segundo|segunda|two|second)$/,
  /^(?:3|tres|tercer|tercero|tercera|three|third)$/,
  /^(?:4|cuatro|cuarto|cuarta|four|fourth)$/,
]
const LEAD =
  /^(?:(?:si|yes|bueno|ok|okay|quiero|prefiero|elijo|elegi|dame|pone|vamos|con|i|want|choose|pick|take|go|with|la|el|los|las|the|opcion|opciones|numero|respuesta|option|options|number|answer) )+/
const OWN_WORDS = /^\W*(?:mi respuesta es|otra(?: cosa)?|my answer is|something else)\W+(.+)$/i
const ASKS = /^\s*¿|\?\s*$|^\s*(?:qu[eé]|cu[aá]l(?:es)?|c[oó]mo|por qu[eé]|what|which|how|why)\b/i

export type Question = {
  question: string
  multiSelect?: boolean
  options?: readonly { label: string }[]
}

/** The answer some words give to a question; undefined when they give none. */
export const choiceIn = (text: string, asked: Question): string | undefined => {
  const own = OWN_WORDS.exec(text)?.[1]?.trim()
  const options = asked.options ?? []

  if (own) return own.replace(/[.]$/, '')
  if (ASKS.test(text)) return undefined
  if (options.length === 0) return text.trim()

  const labels = (said: string): string[] => {
    const rest = `${said} `.replace(LEAD, '').trim()
    const numbered = options[NUMBERS.findIndex(one => one.test(rest))]

    return numbered ? [numbered.label] : bestOf(rest, options, one => one.label).map(one => one.label)
  }
  const whole = labels(plain(text))

  if (whole.length === 1 || !asked.multiSelect) {
    return whole.length === 1 ? whole[0] : undefined
  }

  const parts = text
    .split(/,|\s+(?:y|e|and)\s+/i)
    .map(part => plain(part))
    .filter(part => part !== '')
    .map(labels)

  return parts.every(part => part.length === 1)
    ? [...new Set(parts.flat())].join(', ')
    : undefined
}
