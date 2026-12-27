import type { Duck } from '../types'

export type Status = {
  /** Whether it hears the person, first of all. */
  text: string
  tone: 'success' | 'warning' | 'error' | 'subtle'
  /** Where what they say or type goes. */
  goesTo: string
}

const wordsOf = (now: Duck): Omit<Status, 'goesTo'> => {
  if (!now.isListening) {
    return { text: '○ APAGADO · no te escucho', tone: 'subtle' }
  }

  if (now.ears === 'off') {
    return { text: '○ SIN MICRÓFONO · escríbeme', tone: 'warning' }
  }

  if (now.ears === 'loading') {
    return { text: '◌ ABRIENDO · espera el saludo', tone: 'warning' }
  }

  if (now.ears === 'hearing') {
    return { text: '● ACTIVO · te oigo…', tone: 'success' }
  }

  if (now.isSpeaking) {
    return { text: '● ACTIVO · hablo yo, puedes interrumpir', tone: 'success' }
  }

  return now.isThinking
    ? { text: '● ACTIVO · pensando', tone: 'success' }
    : { text: '● ACTIVO · te escucho, habla', tone: 'success' }
}

/** What the pane says at the top: is it on, and who gets the words. */
export const statusOf = (now: Duck, name: string): Status => ({
  ...wordsOf(now),
  goesTo: now.isListening && now.aim === 'branch' ? `${name}, aparte` : 'la conversación actual',
})

/** The same under the prompt, where the engine puts the plugin's name first. */
export const statusLine = (now: Duck, name: string): string | undefined => {
  const { text, goesTo } = statusOf(now, name)

  return now.isListening ? `${text} → ${goesTo}` : undefined
}
