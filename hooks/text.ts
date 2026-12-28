import type { Exchange } from '../types'

export const MAX_POINTS = 7

/** A whole number of points from 1 to 7, whatever the settings hold. */
export const pointLimit = (value: unknown): number => {
  const count = Math.round(Number(value))

  return Number.isFinite(count) ? Math.min(MAX_POINTS, Math.max(1, count)) : 5
}

/** How much of a long reply the duck tells. */
export type Detail = 'brief' | 'medium' | 'points' | 'full'

export const isDetail = (value: unknown): value is Detail =>
  value === 'brief' || value === 'medium' || value === 'points' || value === 'full'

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

/**
 * A whole reply for the ear: table rows as phrases, links by their name, and
 * code only announced, since hearing it helps nobody.
 */
export const readable = (text: string, codeOnScreen: string): string =>
  text
    .replace(/```[\s\S]*?(?:```|$)/g, `\n${codeOnScreen}\n`)
    .replace(/^[ \t|:-]*-{3,}[ \t|:-]*$/gm, '')
    .replace(/^[ \t]*\|(.+?)\|?[ \t]*$/gm, (_, row: string) =>
      row.split('|').map(cell => cell.trim()).filter(Boolean).join(', '),
    )
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^[ \t]*(?:[-*•]|#+|>)[ \t]+/gm, '')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '')
    // Each line ends, or the voice would run a title into what follows.
    .map(line => (/[.!?:;…,]\W*$/.test(line) ? line : `${line}.`))
    .join(' ')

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

export type Order = 'mute' | 'unmute' | 'back' | 'cancel' | 'stop' | 'branch' | 'pair' | 'do' | 'send' | 'discard' | Detail | VoiceOrder

/** About the voice filter: whose voice the duck obeys. */
export type VoiceOrder = 'learn' | 'forget-voice' | 'filter-on' | 'filter-off'

const LEAD = '(?:(?:bueno|listo|ok|dale|perfecto|genial|okay|great|now|hey|duckie) )*'
// Phrases, since single words often transcribe wrong. Where a slip is common the
// pattern takes it too ("temo una duda", "haramoslo").
const HAND = '(pasa|manda|lleva|conta|cuenta)(le|lo|selo)?( a claude)?'
// The task, as English speakers call it.
const TASK = '(the |our )?(current |main )?(task|conversation|chat)'
const ORDERS: readonly (readonly [Order, RegExp])[] = [
  ['learn', /((volve|vuelve) a )?(registra|registrar|aprende|aprendete|aprender|memoriza|guarda) mi voz|(re ?)?(learn|register|remember|enroll?) my voice/],
  ['forget-voice', /(olvida|olvidate de|borra|elimina) mi voz|(forget|delete|erase|remove) my voice/],
  ['filter-on', /(activa|prende|enciende|pone) el filtro( de voz(es)?)?|(turn|switch) (on the voice filter|the voice filter (back )?on)|filter (the )?voices( again)?/],
  ['filter-off', /(desactiva|apaga|quita|saca) el filtro( de voz(es)?)?|(turn|switch) (off the voice filter|the voice filter off)|stop filtering( voices)?/],
  ['mute', /silencia(te|r)( \w+)?|(quedate|ponete|ponte) (callad[oa]|mud[oa]|sin voz|en silencio)|(contesta|contestame|responde|respondeme) (solo )?por escrito|(apaga|quita|saca) la voz/],
  ['unmute', /(activa|prende|enciende|recupera) la voz|(volve|vuelve) a hablar|ya (podes|puedes) hablar|habla de nuevo/],
  ['back', /(volvamos|volver|volve|vuelve|regresemos|regresa) a la tarea/],
  ['cancel', /(para|frena|deten|detene|cancela|corta|interrumpe) (la tarea|eso|todo|lo que estas haciendo)/],
  ['stop', /(cerra|cierra|apaga) el (microfono|micro)|deja de escuchar( \w+)?|basta|callate|silencio|para|detenete|detente|frena|cancela|cancelalo|chau( \w+)?|adios( \w+)?/],
  ['branch', /(\w+ )?una (duda|pregunta)( aparte)?|(abramos|abri|abre) una rama|esto es aparte/],
  ['pair', /trabajamos juntos|(trabajemos|desarrollemos|sigamos|continuemos)( juntos)?( (con|en) la tarea)?|sigamos (desarrollando|trabajando)( juntos)?/],
  ['do', /ha\w{1,4}moslo|hagamos eso|hacelo|hazlo|implementalo|(llevalo|pasalo|lleva eso|pasa eso) a la tarea/],
  ['do', new RegExp(`${HAND}( todo)? lo que (hablamos|conversamos|charlamos)( \\w+){0,4}`)],
  ['do', new RegExp(`${HAND}( todo| eso| esto)* (a la tarea|a la sesion|a claude|al chat principal)`)],
  ['do', /(mete|agrega|pone|suma)(lo|selo)( todo)? (a|en) la tarea|(pasa|pasale|lleva|manda|mandale)( toda)? (la|esta) (conversacion|charla)( a claude| a la tarea)?/],
  ['mute', /mute( yourself)?|go (mute|silent)|(answer|reply) (only )?in writing|turn (off (the|your) voice|(the|your) voice off)/],
  ['unmute', /unmute( yourself)?|turn (on (the|your) voice|(the|your) voice (back )?on)|(speak|talk) again|you can (speak|talk) again/],
  ['back', new RegExp(`(lets )?(go |get )?back to ${TASK}`)],
  ['cancel', new RegExp(`(stop|cancel) ((the )?(current )?task|that|everything|what youre doing)|cancel it`)],
  ['stop', /(close|turn off) (the |your )?(microphone|mic)|stop( it| listening| talking)?|(be )?quiet|shut up|enough|cancel|(good ?)?bye( \w+)?/],
  ['branch', /(i have |ive got |i got |just )?(a|one) (quick |side )?(question|doubt)|side question|this is on the side/],
  ['pair', new RegExp(`lets (work|build|code|continue|keep going)( together)?( (on|with) ${TASK})?|work together`)],
  ['do', new RegExp(`(lets )?do it|(build|implement) it|(take|send|bring|hand) (it|that|this)( over)? to (${TASK}|claude)`)],
  ['full', /(contame|cuentame|decime|dime|leeme|lee|leelo) (todo|completo|entero|la respuesta (completa|entera))|(tell me|read me|read) (everything|it all|all of it|the whole (thing|reply|answer)|the full (reply|answer))/],
  ['medium', /(contame|cuentame|damelo|dame|decime|dime) (con )?(un poco )?mas detalles?|(tell me|give me) (a (bit|little) )?more details?/],
  ['points', /(contame|cuentame|dame|decime|dime) (los puntos( clave)?|(por|en) puntos)|(tell me|give me) (the|just the) (key )?points/],
  ['brief', /(resumi|resumime|resumimelo|resumeme|resumemelo|resumelo|resumilo)|(contame|cuentame|dame) (el resumen|lo importante)|sum it up|(tell me|give me) (the summary|the short version|what matters)/],
  ['send', /(mandalo|envialo|manda|envia)( ya| ahora)?|(eso|ya) (es|seria) todo|send it( now)?|(thats|that is) (all|it)/],
  ['discard', /(borralo|borra eso|descartalo|descarta eso|olvidalo|olvida eso)|(discard|delete|scratch|forget) (it|that)|never ?mind/],
  ['do', /(tell|send|give|pass|hand) claude (all |everything )?(what |that )?(we|weve) (talked about|discussed|said)( \w+){0,3}/],
]

/** A spoken order to the duck itself; anything longer is for the talk. */
// The pane calls the task the current conversation. Only as a place: "pará la
// conversación" may well mean the one with the duck, and must cancel nothing.
const TASK_PLACE = /\b(a|en|con) la conversacion(?: actual| principal)?\b/g

const IT = '(?:l[oa]s?|sel[oa]s?)'
// The small words get lost in the transcription: "llévala la conversación".
const THERE =
  '(?:(?:a|en|con) )?(?:(?:la|esta) )?(?:tarea|sesion|chat principal|conversacion(?: actual| principal)?)|a claude'
const WHAT =
  '(?:(?:todo|toda|eso|esto|lo ultimo|(?:un|el) resumen|(?:esta|la) charla|lo que (?:hablamos|conversamos|charlamos|dijimos))(?: de)? ?)+'
const WISH = '(?:podes|puedes|podrias|quiero|quisiera|necesito|vamos a|me gustaria)'
const HANDED = [
  new RegExp(`^${LEAD}(?:(?:llevar|pasar|mandar|enviar|meter|agregar|poner)${IT}|llevando(?:l[oa])?) (?:${THERE})$`),
  new RegExp(`\\b(?:lleva|pasa|manda|envia|traslada|mete|agrega|pone|pon|suma)${IT} (?:\\w+ ){0,3}(?:${THERE})\\b`),
  new RegExp(`\\b(?:lleva|pasa|manda|envia|traslada|mete|agrega|pone|pon|suma)(?:le)? ${WHAT}(?:${THERE})\\b`),
  new RegExp(`\\b${WISH} (?:llevar|pasar|mandar|enviar|meter|agregar|poner|sumar)(?:${IT}|(?: \\w+){1,5}) (?:${THERE})\\b`),
  new RegExp(`\\bque (?:(?:me|le|se) )?(?:${IT} )?(?:lleves|pases|mandes|envies|traslades|metas|agregues|pongas|sumes) (?:${WHAT})?(?:${THERE})\\b`),
  /\b(?:pasa|pasale|lleva|manda|mandale)(?: toda)? (?:la|esta) (?:conversacion|charla)(?: a claude| a la tarea)?$/,
  /\b(?:take|bring|move|hand|send|put) (?:it|this|that|all this|all of this|what we (?:discussed|talked about)|a summary) (?:over )?(?:to|in|into) (?:the |our )?(?:(?:current|main) )?(?:conversation|task|chat)\b/,
]
const NOT_YET =
  /\b(?:no (?:podes|puedes|podrias|quiero|quisiera|necesito|vamos a|me gustaria|hace falta)|no (?:l[oa]s? )?(?:lleves|pases|mandes|envies|metas|agregues|pongas)|como hago|(?:que pasa|y) si|(?:dont|do not|cannot|cant|not|when|how)\b(?: \w+){0,3} (?:take|bring|move|hand|send|put))\b/
const LONGEST = 40

/**
 * Whether a longer sentence of a side talk asks to take it to the task: "great,
 * then take it to the conversation and let's work on it there".
 */
export const isHandover = (text: string): boolean => {
  const said = plain(text).replace(TASK_PLACE, '$1 la tarea')

  return (
    said.split(' ').length <= LONGEST &&
    HANDED.some(one => one.test(said)) &&
    !NOT_YET.test(said)
  )
}

const ASIDE =
  /^\W*(?:(?:bueno|ok|okay|y|and|oh|ah|eh|espera|wait|hey|duckie)\W+)*(?:por cierto|a prop[oó]sito|by the way|btw|(?:una |a )?(?:pregunta|duda|consulta|nota) (?:aparte|al margen|r[aá]pida)|(?:a )?(?:quick |side )question|on the side|esto es aparte)\b[\s,.:;]*(?:que\b\s*)?(.+)$/is

/** What is asked in passing, "by the way, what is a mock?", for the duck alone. */
export const asideIn = (text: string): string | undefined => ASIDE.exec(text)?.[1]?.trim()

export const spokenOrder = (text: string): Order | undefined => {
  const said = plain(text).replace(TASK_PLACE, '$1 la tarea')

  return ORDERS.find(([, words]) => new RegExp(`^${LEAD}(?:${words.source})$`).test(said))?.[0]
}

/**
 * Sent in sight, once, with the first dictated words: the engine keeps a
 * plugin's own prompts from its hooks, so nothing can ride beside them.
 */
export const DICTATED =
  '[Note: from here on I dictate and a program transcribes, so some words may be ' +
  'wrong. If one could make you delete, overwrite, publish or send something, ' +
  'confirm it first. Your replies are read aloud: start with the result, in one ' +
  'or two sentences. Keep replying in the language you were using with me.]'

/** What a side talk hands to the task, in full, so nothing is implied. */
export const handover = (branch: readonly Exchange[], said = ''): string =>
  (said && `${said}\n\n`) +
  'What I discussed on the side with the duck:\n\n' +
  branch
    .map(one => `Me: ${one.question}\nDuck: ${one.answer}`)
    .join('\n\n')

const HOW_TO_HAND =
  'You cannot hand this talk to the main ' +
  'conversation, but the program can: when they want that, tell them to say just ' +
  '"take it to the conversation" ("llevalo a la conversación").'

const HASTE =
  'You have no tools: answer straight away from this conversation, without ' +
  'investigating. Use the language the person writes in, or, when they ask to ' +
  'explain a key point, the language of that point. Plain text only, no ' +
  'markdown, since it is read aloud.'

/** What a light question answers when it cannot be answered from its extract. */
export const NEEDS_ALL = 'NEED_FULL_CONVERSATION'

const ONLY_EXTRACT =
  `You see only an extract of a longer conversation, below. If answering well ` +
  `needs something from that conversation that is not in the extract, such as an ` +
  `earlier decision, file or result, reply with exactly ${NEEDS_ALL} and nothing ` +
  `else: you will then be shown all of it. Never guess, and never tell the person ` +
  `that something is missing. General knowledge needs no more than the extract.`

/** Asks about a key point. The words are the pane's, the point is Claude's. */
export const EXPLAIN = 'Explain this point:'

/** Whether a reply, whole or still arriving, may be asking for everything. */
export const mayNeedAll = (reply: string): boolean =>
  NEEDS_ALL.startsWith(reply.trim().slice(0, NEEDS_ALL.length))

const SHAPES = {
  brief:
    'Tell it in at most 3 short sentences and 45 words, as one flowing paragraph.',
  medium:
    'Tell it in at most 7 short sentences and 120 words, as one flowing ' +
    'paragraph, with the why and what it means for them.',
} as const

/** Asks for the report as a teammate would tell it, or as a list of points. */
export const summaryPrompt = (
  report: string,
  limit: number,
  detail: Exclude<Detail, 'full'> = 'brief',
): string =>
  `[Side channel, not part of the task] Sum up what was just done or found for ` +
  `someone overwhelmed by long reports. ` +
  (detail === 'points'
    ? `Write at most ${limit} key points, fewer if fewer matter, one per line ` +
      `starting with "- ", each one short sentence. Put first anything that ` +
      `failed, is pending, or needs the person's decision. `
    : `${SHAPES[detail]} Speak to them as a teammate catching them up would: no ` +
      `list, no numbering, no "first, second". Say what changed, or that ` +
      `nothing did yet, and what failed or is missing. If the report asks them ` +
      `something or waits for their decision, end with that question, so they ` +
      `can answer right away. Say less when there is less to say, and leave out ` +
      `details they can ask for. `) +
  `Write in the language the report is written in. ${HASTE}\n\nThe report:\n${report}`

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
    ` ${HASTE} ${HOW_TO_HAND}` +
    (report ? `\n\nLast report:\n${report}` : '') +
    (told ? `\n\nKey points you gave them:\n${told}` : '') +
    (said ? `\n\nThis side talk so far:\n${said}` : '') +
    `\n\nThey now ask:\n${question}`
  )
}
