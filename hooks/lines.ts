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
  permission: (tool: string) => string
  /** The same when it can be answered aloud: `what` is what the tool will do. */
  mayI: (tool: string, what: string) => string
  howToAllow: string
  howToChoose: string
  allowed: string
  denied: string
  chosen: (answer: string) => string
  goesOnScreen: string
  /** On resting, how to call it back. */
  resting: (name: string) => string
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
  permission: tool => `I need your permission on screen to use ${tool}.`,
  mayI: (tool, what) => `Claude asks for permission to use ${tool}${what === '' ? '' : `: ${what}`}.`,
  howToAllow: 'Say "yes, allow it", or "no".',
  howToChoose: 'Say the number or the name, or "my answer is" and your own words.',
  allowed: 'Allowed, this once.',
  denied: 'Okay, I said no.',
  chosen: answer => `Okay: ${answer}.`,
  goesOnScreen: 'and it goes on, on screen',
  resting: name => `I will rest. Say "hello ${name}" to call me.`,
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
  permission: tool => `Necesito tu permiso en pantalla para usar ${tool}.`,
  mayI: (tool, what) => `Claude pide permiso para usar ${tool}${what === '' ? '' : `: ${what}`}.`,
  howToAllow: 'Decí "sí, permitilo", o "no".',
  howToChoose: 'Decí el número o el nombre, o "mi respuesta es" y tus palabras.',
  allowed: 'Permitido, solo esta vez.',
  denied: 'Listo, dije que no.',
  chosen: answer => `Va: ${answer}.`,
  goesOnScreen: 'y sigue en pantalla',
  resting: name => `Me quedo descansando. Decí "hola ${name}" para llamarme.`,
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
