import type { Exchange } from '../types'

export const MAX_POINTS = 7

/** A whole number of points from 1 to 7, whatever the settings hold. */
export const pointLimit = (value: unknown): number => {
  const count = Math.round(Number(value))

  return Number.isFinite(count) ? Math.min(MAX_POINTS, Math.max(1, count)) : 5
}

export const parsePoints = (text: string, limit: number): string[] =>
  text
    .split('\n')
    .map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim())
    .filter(line => line !== '')
    .slice(0, limit)

/** Drops the markup a synthesizer would read out. */
export const speakable = (text: string): string =>
  text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[`*#|>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** Splits what a reply holds so far into whole sentences and an unfinished rest. */
export const splitSpeech = (text: string): { ready: string; rest: string } => {
  const end = Math.max(
    ...['. ', '? ', '! ', '… ', '\n'].map(mark => text.lastIndexOf(mark)),
  )

  return end < 0
    ? { ready: '', rest: text }
    : { ready: text.slice(0, end + 1), rest: text.slice(end + 1) }
}

export const plain = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()

export type Order = 'mute' | 'unmute' | 'back' | 'cancel' | 'stop' | 'branch' | 'pair' | 'do'

const LEAD = '(?:(?:bueno|listo|ok|dale|perfecto|genial|duckie) )*'
// Phrases, since single words often transcribe wrong. Where a slip is common the
// pattern takes it too ("temo una duda", "haramoslo").
const HAND = '(pasa|manda|lleva|conta|cuenta)(le|lo|selo)?( a claude)?'
const ORDERS: readonly (readonly [Order, RegExp])[] = [
  ['mute', /silencia(te|r)( \w+)?|(quedate|ponete|ponte) (callad[oa]|mud[oa]|sin voz|en silencio)|(contesta|contestame|responde|respondeme) (solo )?por escrito|(apaga|quita|saca) la voz/],
  ['unmute', /(activa|prende|enciende|recupera) la voz|(volve|vuelve) a hablar|ya (podes|puedes) hablar|habla de nuevo/],
  ['back', /(volvamos|volver|volve|vuelve|regresemos|regresa) a la tarea/],
  ['cancel', /(para|frena|deten|detene|cancela|corta|interrumpe) (la tarea|eso|todo|lo que estas haciendo)/],
  ['stop', /(cerra|cierra|apaga) el (microfono|micro)|deja de escuchar( \w+)?|basta|callate|silencio|para|detenete|detente|frena|cancela|cancelalo|chau( \w+)?|adios( \w+)?/],
  ['branch', /(\w+ )?una (duda|pregunta)( aparte)?|(abramos|abri|abre) una rama|esto es aparte/],
  ['pair', /(trabajemos|desarrollemos|sigamos|continuemos)( juntos)?( (con|en) la tarea)?|sigamos (desarrollando|trabajando)( juntos)?/],
  ['do', /ha\w{1,4}moslo|hagamos eso|hacelo|hazlo|implementalo|(llevalo|pasalo|lleva eso|pasa eso) a la tarea/],
  ['do', new RegExp(`${HAND}( todo)? lo que (hablamos|conversamos|charlamos)( \\w+){0,4}`)],
  ['do', new RegExp(`${HAND}( todo| eso| esto)* (a la tarea|a la sesion|a claude|al chat principal)`)],
]

/** A spoken order to the duck itself; anything longer is for the talk. */
// The pane calls the task "la conversación actual". Only as a place: "pará la
// conversación" may well mean the one with the duck, and must cancel nothing.
const TASK_PLACE = /\b(a|en|con) la conversacion(?: actual| principal)?\b/g

export const spokenOrder = (text: string): Order | undefined => {
  const said = plain(text).replace(TASK_PLACE, '$1 la tarea')

  return ORDERS.find(([, words]) => new RegExp(`^${LEAD}(?:${words.source})$`).test(said))?.[0]
}

/**
 * Sent in sight, once, with the first dictated words: the engine keeps a
 * plugin's own prompts from its hooks, so nothing can ride beside them.
 */
export const DICTATED =
  '[Nota: desde aquí dicto por voz y un programa transcribe, así que puede haber ' +
  'palabras mal escritas. Si una podría hacerte borrar, sobrescribir, publicar o ' +
  'enviar algo, confírmalo antes. Tus respuestas se leen en voz alta: empieza ' +
  'por el resultado, en una o dos frases.]'

/** What a side talk hands to the task, in full, so nothing is implied. */
export const handover = (branch: readonly Exchange[], said = ''): string =>
  (said && `${said}\n\n`) +
  'Lo que conversé aparte con el pato:\n\n' +
  branch
    .map(one => `Yo: ${one.question}\nPato: ${one.answer}`)
    .join('\n\n')

const HASTE =
  'You have no tools: answer straight away from this conversation, without ' +
  'investigating. Use the language the person writes in. Plain text only, no ' +
  'markdown, since it is read aloud.'

/** What a light question answers when it cannot be answered from its extract. */
export const NEEDS_ALL = 'NEED_FULL_CONVERSATION'

const ONLY_EXTRACT =
  `You see only an extract of a longer conversation, below. If answering well ` +
  `needs something from that conversation that is not in the extract, such as an ` +
  `earlier decision, file or result, reply with exactly ${NEEDS_ALL} and nothing ` +
  `else: you will then be shown all of it. Never guess, and never tell the person ` +
  `that something is missing. General knowledge needs no more than the extract.`

/** Whether a reply, whole or still arriving, may be asking for everything. */
export const mayNeedAll = (reply: string): boolean =>
  NEEDS_ALL.startsWith(reply.trim().slice(0, NEEDS_ALL.length))

export const summaryPrompt = (report: string, limit: number): string =>
  `[Side channel, not part of the task] Sum up what was just done or found for ` +
  `someone overwhelmed by long reports. Write at most ${limit} key points, fewer ` +
  `if fewer matter, one per line starting with "- ", each one short sentence. ` +
  `Put first anything that failed, is pending, or needs the person's decision. ` +
  `${HASTE}\n\nThe report:\n${report}`

export const branchPrompt = (
  question: string,
  branch: readonly Exchange[],
  points: readonly string[],
  report: string,
  isExtract = false,
): string => {
  const told = points.map((point, i) => `${i + 1}. ${point}`).join('\n')
  const said = branch
    .map(one => `Person: ${one.question}\nYou: ${one.answer}`)
    .join('\n\n')

  return (
    `[Side channel, not part of the task] You are a patient rubber duck helping ` +
    `the person understand. Do not continue the task. Explain simply, defining ` +
    `terms they may not know, in at most 3 short sentences and 60 words; they ` +
    `can ask for more. This is a spoken conversation, so talk naturally, ` +
    `without lists, and allow for words the transcription got wrong. ` +
    (isExtract
      ? ONLY_EXTRACT
      : 'If this conversation does not hold the answer, say so.') +
    ` ${HASTE}` +
    (report ? `\n\nLast report:\n${report}` : '') +
    (told ? `\n\nKey points you gave them:\n${told}` : '') +
    (said ? `\n\nThis side talk so far:\n${said}` : '') +
    `\n\nThey now ask:\n${question}`
  )
}
