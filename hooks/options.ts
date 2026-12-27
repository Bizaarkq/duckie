import type { Duck } from '../types'

export type OptionKey =
  | 'stop'
  | 'listen'
  | 'send'
  | 'discard'
  | 'edit'
  | 'shorten'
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
    (now.isListening || now.isSpeaking) && { key: 'stop', letter: 's', label: 'Stop' },
    now.ears === 'standby' &&
      !now.isSpeaking && { key: 'stop', letter: 's', label: 'Close the microphone' },
    now.draft !== '' && { key: 'send', letter: 'e', label: 'Send now' },
    now.draft !== '' && { key: 'edit', letter: 'f', label: 'Fix it by hand' },
    now.draft !== '' && { key: 'shorten', letter: 'l', label: 'Remove the last sentence' },
    now.draft !== '' && { key: 'discard', letter: 'r', label: 'Discard what I said' },
    !now.isListening && {
      key: 'listen',
      letter: 't',
      label: now.micAt === null ? 'Talk' : 'Talk here instead',
    },
    now.aim === 'branch'
      ? { key: 'pair', letter: 'w', label: 'Work together' }
      : { key: 'branch', letter: 'q', label: 'Side question' },
    now.isPairing && now.isWorking && { key: 'cancel', letter: 'c', label: 'Cancel task' },
    isInTalk && { key: 'share', letter: 'h', label: 'Hand over to the conversation' },
    (isInTalk || now.isListening) && {
      key: 'back',
      letter: 'b',
      label: 'Back to the conversation',
    },
    isInTalk && { key: 'up', letter: 'p', label: 'Previous question' },
    hasVoice && { key: 'mute', letter: 'm', label: now.isMuted ? 'Unmute' : 'Mute' },
    { key: 'chats', letter: 'o', label: now.chats === null ? 'Other chats' : 'Hide chats' },
  ]

  return all.filter(one => one !== false)
}

/** The letter or digit of a typed code, "dt" or "d1", when that is all there is. */
export const codeIn = (text: string): string | undefined =>
  /^d([a-z1-9])$/i.exec(text.trim())?.[1]?.toLowerCase()
