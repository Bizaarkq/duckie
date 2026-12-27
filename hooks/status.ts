import type { Duck } from '../types'

export type Status = {
  /** Whether it hears the person, first of all. */
  text: string
  tone: 'success' | 'warning' | 'error' | 'subtle'
  /** Where what they say or type goes. */
  goesTo: string
}

const wordsOf = (now: Duck, name: string): Omit<Status, 'goesTo'> => {
  if (now.ears === 'standby') {
    return { text: `◐ RESTING · say "hello ${name}" to talk`, tone: 'warning' }
  }

  if (!now.isListening) {
    if (now.micAt !== null) {
      return {
        text: `○ OFF HERE · ${now.micAt.name} has the microphone (${now.micAt.text})`,
        tone: 'warning',
      }
    }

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
  ...wordsOf(now, name),
  goesTo: now.isListening && now.aim === 'branch' ? `${name}, on the side` : 'the current conversation',
})

/** The same under the prompt, where the engine puts the plugin's name first. */
export const statusLine = (now: Duck, name: string): string | undefined => {
  const { text, goesTo } = statusOf(now, name)

  return now.isListening || now.ears === 'standby' ? `${text} → ${goesTo}` : undefined
}

/** What this duck is doing, as the ducks of other sessions tell it. */
export const seenFromAfar = (now: Duck): string => {
  if (now.ears === 'loading') return 'opening it'
  if (now.ears === 'standby') return 'resting until called'
  if (now.ears === 'hearing') return 'hearing you now'
  if (now.isSpeaking) return 'speaking'

  return now.isThinking ? 'thinking' : 'listening'
}

/** Minutes and seconds, as a clock shows them. */
export const elapsed = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1000))

  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** A tool call in a few words: "Bash: Run the tests", "Edit: login.ts". */
export const doingOf = (call: Readonly<Record<string, unknown>>): string => {
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
  const about =
    text(call.description) ||
    (text(call.file_path).split('/').at(-1) ?? '') ||
    text(call.pattern) ||
    text(call.query)
  const tool = text(call.tool).replace(/^mcp__.+?__/, '')

  return about === '' ? tool : `${tool}: ${about.split('\n')[0]?.slice(0, 60)}`
}
