import type { Chat } from '../types'
import { plain } from './text'

const SHOWN = 9
// What people call a duck, as the transcription writes it: Ducky, Docky, Daqui.
const DUCK = 'd[aou](?:ck|k|qu)\\w{0,3}|pato|chat|sesion|session'
const GO = 'vamos|vamonos|pasemos|cambiemos|cambia|cambiate|pasa|pasame|lleva|llevame|anda|ir'
const NOT_NAMES = new Set(
  'a al con de del e el en la las lo los y que un una para por the of to and for with in on my'.split(' '),
)

/** `claude agents --json`, told apart from anything else; [] when unreadable. */
export const parseChats = (json: string, mine: string): Chat[] => {
  let rows: unknown

  try {
    rows = JSON.parse(json)
  } catch {
    return []
  }

  if (!Array.isArray(rows)) {
    return []
  }

  return rows
    .filter(row => typeof row?.sessionId === 'string' && row.sessionId !== mine)
    .map(row => {
      const folder = String(row.cwd ?? '').split('/').at(-1) ?? ''

      return {
        id: String(row.sessionId),
        // Only a background chat can be opened from outside.
        attachId:
          row.kind === 'background' && /^[0-9a-f]{8}$/.test(row.id) ? row.id : null,
        name: String(row.name ?? '').trim() || folder,
        folder,
        state:
          row.state === 'blocked' || row.status === 'waiting'
            ? ('waiting' as const)
            : row.status === 'busy' || row.state === 'working'
              ? ('working' as const)
              : ('idle' as const),
        isRunning: typeof row.pid === 'number',
        startedAt: Number(row.startedAt) || 0,
      }
    })
    .sort(
      (a, b) =>
        Number(b.isRunning) - Number(a.isRunning) || b.startedAt - a.startedAt,
    )
    .slice(0, SHOWN)
}

/**
 * The chats to call the person to. One that stopped long ago still says it is
 * blocked, so only those with a live process count.
 */
export const waitingOf = (
  chats: readonly Chat[],
  dismissed: readonly string[] = [],
): Chat[] =>
  chats
    .filter(chat => chat.isRunning && chat.state === 'waiting' && !dismissed.includes(chat.id))
    .slice(0, 3)

/** A dismissal lasts until its chat stops waiting, so the next wait shows. */
export const stillDismissed = (
  dismissed: readonly string[],
  chats: readonly Chat[],
): string[] =>
  dismissed.filter(id => !chats.some(chat => chat.id === id && chat.state !== 'waiting'))

/** The chat's own title for this session, once it has one. */
export const nameOf = (json: string, id: string): string => {
  try {
    const row = JSON.parse(json).find((one: { sessionId?: string }) => one.sessionId === id)

    return String(row?.name ?? '').trim()
  } catch {
    return ''
  }
}

/**
 * The chat a spoken order names: '' for the list, undefined when it is no such
 * order. It has to say duck or chat, so "vamos con la base de datos" is still
 * something for the task.
 */
export const spokenChat = (text: string, duckName: string): string | undefined => {
  const said = plain(text)
  const own = plain(duckName)

  if (/^(?:mostrame|muestrame|ver|que|cuales son) (?:los |mis |otros )*(?:chats|patos|sesiones)(?: (?:tengo|hay))?$/.test(said)) {
    return ''
  }

  const duck = own && /^[\p{L}\p{N} ]+$/u.test(own) ? `${DUCK}|${own}` : DUCK

  const list =
    /^(?:show me|show|list|see|what are|which are) (?:the |my |other |all )*(?:chats|ducks|sessions)(?: (?:do )?i have)?$/
  const go = '^(?:(?:ok|okay|great|now|lets) )*(?:go|switch|move|jump|change|take me) (?:over )?to '

  if (list.test(said)) {
    return ''
  }

  // English puts the name on either side: "the duck of billing", "the billing chat".
  const english =
    new RegExp(`${go}(?:the |my )?(?:${duck}) (.+)$`, 'u').exec(said) ??
    new RegExp(`${go}(?:the |my )?(?!the |my |main |current )(.+) (?:${duck})$`, 'u').exec(said)

  if (english) {
    return english[1]
  }

  return new RegExp(
    `^(?:(?:bueno|listo|ok|dale) )*(?:${GO}) (?:con |al? )(?:el |la |otro )?(?:${duck}) (.+)$`,
    'u',
  ).exec(said)?.[1]
}

const words = (text: string): string[] =>
  plain(text)
    .split(' ')
    .filter(word => word !== '' && !NOT_NAMES.has(word))

/** How many letters set two words apart. */
export const slips = (a: string, b: string): number => {
  let row = [...Array(b.length + 1).keys()]

  for (let i = 1; i <= a.length; i += 1) {
    const next = [i]
    for (let j = 1; j <= b.length; j += 1) {
      next.push(
        Math.min(
          (next[j - 1] ?? 0) + 1,
          (row[j] ?? 0) + 1,
          (row[j - 1] ?? 0) + Number(a[i - 1] !== b[j - 1]),
        ),
      )
    }
    row = next
  }

  return row[b.length] ?? 0
}

const isLike = (a: string, b: string): boolean =>
  a === b || (Math.min(a.length, b.length) >= 4 && slips(a, b) <= Math.max(a.length, b.length) / 4)

/** What best fits some words: one when it is clear, several on a tie. */
export const bestOf = <T>(
  said: string,
  items: readonly T[],
  textOf: (item: T) => string,
): T[] => {
  const wanted = words(said)
  const scored = items.map(item => {
    const known = words(textOf(item))

    return { item, score: wanted.filter(word => known.some(one => isLike(word, one))).length }
  })
  const best = Math.max(0, ...scored.map(one => one.score))

  return best === 0 || best * 2 < wanted.length
    ? []
    : scored.filter(one => one.score === best).map(one => one.item)
}

export const findChats = (said: string, chats: readonly Chat[]): Chat[] =>
  bestOf(said, chats, chat => `${chat.name} ${chat.folder.replace(/[-_]/g, ' ')}`)
