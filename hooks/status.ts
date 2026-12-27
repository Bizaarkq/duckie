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
    return { text: '○ OFF · not listening', tone: 'subtle' }
  }

  if (now.ears === 'off') {
    return { text: '○ NO MICROPHONE · type to me', tone: 'warning' }
  }

  if (now.ears === 'loading') {
    return { text: '◌ OPENING · wait for the greeting', tone: 'warning' }
  }

  if (now.ears === 'hearing') {
    return { text: '● ON · I hear you…', tone: 'success' }
  }

  if (now.isSpeaking) {
    return { text: '● ON · speaking, you can interrupt', tone: 'success' }
  }

  return now.isThinking
    ? { text: '● ON · thinking', tone: 'success' }
    : { text: '● ON · listening, go ahead', tone: 'success' }
}

/** What the pane says at the top: is it on, and who gets the words. */
export const statusOf = (now: Duck, name: string): Status => ({
  ...wordsOf(now),
  goesTo: now.isListening && now.aim === 'branch' ? `${name}, on the side` : 'the current conversation',
})

/** The same under the prompt, where the engine puts the plugin's name first. */
export const statusLine = (now: Duck, name: string): string | undefined => {
  const { text, goesTo } = statusOf(now, name)

  return now.isListening ? `${text} → ${goesTo}` : undefined
}
