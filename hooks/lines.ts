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
  /** Asks for one phrase of the voice it is learning. */
  enrolAsk: (step: number, style: VoiceStyle) => string
  /** Why it asks for the same one again. */
  enrolRetry: Readonly<Record<Retry, string>>
  enrolStopped: string
  enrolDownload: string
  enrolled: string
  /** The same when this turns the filter on. */
  enrolledOn: string
  forgot: string
  filterOn: string
  filterOff: string
  filterNobody: string
  filterInSettings: string
  /** A permission said by a voice it is not sure of. */
  notSure: string
  /** Asked to change whose voice counts, by a voice it is not sure of. */
  onlyYou: string
  lifted: string
}

export type VoiceStyle = 'normal' | 'loud' | 'soft'
export type Retry = 'short' | 'quiet' | 'different' | 'restart'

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
  enrolAsk: (step, style) =>
    `${{ normal: 'In your everyday voice', loud: 'Loudly', soft: 'Softly' }[style]}, say: ${
      [
        'this is my everyday voice, the one I use to chat.',
        'yes, allow it, you have my permission. No, do not allow it.',
        'this is my loud voice, so you hear me over the noise at home!',
        'yes, allow it right now! Stop the task and let us start again!',
        'this is my soft voice, for when I do not want to bother anyone.',
        'yes, allow it. I speak quietly so that others can sleep.',
      ][step - 1] ?? ''
    }`,
  enrolRetry: {
    short: 'That was too short.',
    quiet: 'I could hardly hear you.',
    different: 'That one did not sound like the others.',
    restart: 'Let us start over.',
  },
  enrolStopped: 'Okay, I stopped learning your voice, and I kept nothing.',
  enrolDownload: 'One moment: I am downloading what I need to know your voice.',
  enrolled: 'Done, I know your voice.',
  enrolledOn: 'Done, I know your voice. From now on I only listen to you.',
  forgot: 'I forgot your voice. Now I hear everyone.',
  filterOn: 'Voice filter on.',
  filterOff: 'Voice filter off: I hear everyone.',
  filterNobody: 'I have not learned your voice yet. Say "learn my voice".',
  filterInSettings: 'I could not change that setting. It is under "Voice filter" in the settings.',
  notSure: 'I am not sure it is you. Say it again, a little longer, or say "no".',
  onlyYou: 'I do that only when I am sure it is you.',
  lifted:
    'Okay, I am letting every voice through. I still allow nothing unless I am sure it is you.',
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
  enrolAsk: (step, style) =>
    `${{ normal: 'Con tu voz de siempre', loud: 'Fuerte', soft: 'Bajito' }[style]}, decí: ${
      [
        'esta es mi voz de todos los días, la que uso para conversar.',
        'sí, permitilo, te doy permiso. No, no lo permito.',
        '¡esta es mi voz fuerte, para que me oigas con ruido en la casa!',
        '¡sí, permitilo ahora mismo! ¡Pará la tarea y volvamos a empezar!',
        'esta es mi voz suave, para cuando no quiero molestar a nadie.',
        'sí, permitilo. Hablo bajito para que los demás puedan dormir.',
      ][step - 1] ?? ''
    }`,
  enrolRetry: {
    short: 'Fue muy corto.',
    quiet: 'Casi no te escuché.',
    different: 'Esa no sonó como las otras.',
    restart: 'Empecemos de nuevo.',
  },
  enrolStopped: 'Listo, dejé de aprender tu voz y no guardé nada.',
  enrolDownload: 'Un momento: estoy bajando lo que necesito para reconocer tu voz.',
  enrolled: 'Listo, ya conozco tu voz.',
  enrolledOn: 'Listo, ya conozco tu voz. Desde ahora te escucho solo a vos.',
  forgot: 'Olvidé tu voz. Ahora escucho a todos.',
  filterOn: 'Filtro de voz activado.',
  filterOff: 'Filtro de voz desactivado: escucho a todos.',
  filterNobody: 'Todavía no aprendí tu voz. Decí "registrá mi voz".',
  filterInSettings: 'No pude cambiar ese ajuste. Está en "Voice filter", en la configuración.',
  notSure: 'No estoy seguro de que seas vos. Repetilo, un poco más largo, o decí "no".',
  onlyYou: 'Eso lo hago solo cuando estoy seguro de que sos vos.',
  lifted: 'Bueno, dejo pasar todas las voces. Igual no permito nada si no estoy seguro de que sos vos.',
}

const OWN: Readonly<Record<string, Lines>> = { en: ENGLISH, es: SPANISH }

/** Whether the fixed lines are already in that language. */
export const hasLines = (language: string): boolean => OWN[language] !== undefined

export const linesIn = (language: string): Lines => OWN[language] ?? ENGLISH
