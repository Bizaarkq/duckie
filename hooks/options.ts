import type { Duck } from '../types'

export type OptionKey =
  | 'stop'
  | 'listen'
  | 'pair'
  | 'branch'
  | 'cancel'
  | 'share'
  | 'back'
  | 'up'
  | 'mute'
  | 'chats'

export type Option = { key: OptionKey; letter: string; label: string }

/** What can be done now, the main thing first. The pane lists exactly these. */
export const optionsOf = (now: Duck, hasVoice: boolean): Option[] => {
  const isInTalk = now.branch.length > 0
  const all: (Option | false)[] = [
    (now.isListening || now.isSpeaking) && { key: 'stop', letter: 'p', label: 'Parar' },
    !now.isListening && { key: 'listen', letter: 'h', label: 'Hablar' },
    now.aim === 'branch'
      ? { key: 'pair', letter: 'j', label: 'Trabajar juntos' }
      : { key: 'branch', letter: 'd', label: 'Duda aparte' },
    now.isPairing && now.isWorking && { key: 'cancel', letter: 'c', label: 'Cancelar tarea' },
    isInTalk && { key: 'share', letter: 'l', label: 'Llevar a la conversación' },
    (isInTalk || now.isListening) && {
      key: 'back',
      letter: 't',
      label: 'Volver a la conversación',
    },
    isInTalk && { key: 'up', letter: 'a', label: 'Atrás' },
    hasVoice && { key: 'mute', letter: 's', label: now.isMuted ? 'Activar voz' : 'Silenciar' },
    { key: 'chats', letter: 'o', label: now.chats === null ? 'Otros chats' : 'Ocultar chats' },
  ]

  return all.filter(one => one !== false)
}

/** The letter or digit of a typed code, "dh" or "d1", when that is all there is. */
export const codeIn = (text: string): string | undefined =>
  /^d([a-z1-9])$/i.exec(text.trim())?.[1]?.toLowerCase()
