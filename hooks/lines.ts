import type { Manners } from './manners'

/**
 * What the duck says aloud, in the language of its voice. What it shows is
 * always in English, so none of this belongs in the pane.
 */
export type Lines = {
  manners: Manners
  iAm: (name: string, place: string) => string
  hereIn: (place: string) => string
  myVoice: (name: string) => string
  goAhead: string
  stopped: string
  nothingRunning: string
  choose: string
  or: string
  permission: (tool: string) => string
  goingTo: (chat: string) => string
  alike: (count: number) => string
  noChats: string
  chats: (count: number) => string
  noSuchChat: string
  /** Instead of a block of code, when a whole reply is read. */
  codeOnScreen: string
  sent: string
  sentWhileBusy: string
  discarded: string
  fixed: string
  dropped: string
  /** They asked for time to think. */
  takeYourTime: string
}

export const ENGLISH: Lines = {
  manners: {
    hello: ['Hi! I am listening.'],
    bye: ['See you! I will be here.'],
    quiet: ['Fine, closing my beak.'],
    muted: ['Okay, okay, easy there.'],
  },
  iAm: (name, place) => (place === '' ? `This is ${name}.` : `This is ${name}, from ${place}.`),
  hereIn: place => `Here I am, in ${place}.`,
  myVoice: name => `Hi, I am ${name}. This is my voice.`,
  goAhead: 'Go ahead.',
  stopped: 'Done, I stopped it.',
  nothingRunning: 'Nothing is running.',
  choose: 'I need you to choose on screen.',
  or: 'or',
  permission: tool => `I need your permission on screen to use ${tool}.`,
  goingTo: chat => `Going to ${chat}.`,
  alike: count => `${count} chats look alike. Choose in the pane.`,
  noChats: 'I found no other open chats.',
  chats: count =>
    `You have ${count === 1 ? 'one other chat' : `${count} other chats`}. Choose in the pane.`,
  noSuchChat: 'I did not find that chat. Choose in the pane.',
  codeOnScreen: 'The code is on screen.',
  sent: 'Sent.',
  sentWhileBusy: 'Sent. Claude is busy and will read it between steps.',
  discarded: 'Okay, forgotten.',
  fixed: 'Fixed.',
  dropped: 'I took out the last part.',
  takeYourTime: 'Take your time.',
}

const SPANISH: Lines = {
  manners: {
    hello: ['¡Hola! Te escucho.'],
    bye: ['¡Hasta luego! Aquí estaré.'],
    quiet: ['Bueno, cierro el pico.'],
    muted: ['Ok, tranquilo, viejo.'],
  },
  iAm: (name, place) => (place === '' ? `Soy ${name}.` : `Soy ${name}, de ${place}.`),
  hereIn: place => `Aquí estoy, en ${place}.`,
  myVoice: name => `Hola, soy ${name}. Esta es mi voz.`,
  goAhead: 'Contame.',
  stopped: 'Listo, paré.',
  nothingRunning: 'No hay nada en marcha.',
  choose: 'Necesito que elijas en pantalla.',
  or: 'o',
  permission: tool => `Necesito tu permiso en pantalla para usar ${tool}.`,
  goingTo: chat => `Vamos con ${chat}.`,
  alike: count => `Hay ${count} parecidos. Elige en el panel.`,
  noChats: 'No encontré otros chats abiertos.',
  chats: count =>
    `Tienes ${count === 1 ? 'otro chat' : `otros ${count} chats`}. Elige en el panel.`,
  noSuchChat: 'No encontré ese chat. Elige en el panel.',
  codeOnScreen: 'El código está en pantalla.',
  sent: 'Enviado.',
  sentWhileBusy: 'Enviado. Claude está ocupado y lo lee entre un paso y otro.',
  discarded: 'Listo, olvidado.',
  fixed: 'Corregido.',
  dropped: 'Saqué lo último.',
  takeYourTime: 'Dale, pensalo tranquilo.',
}

const OWN: Readonly<Record<string, Lines>> = { en: ENGLISH, es: SPANISH }

/** Whether the fixed lines are already in that language. */
export const hasLines = (language: string): boolean => OWN[language] !== undefined

export const linesIn = (language: string): Lines => OWN[language] ?? ENGLISH
