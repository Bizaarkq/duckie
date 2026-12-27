export type Exchange = { question: string; answer: string }

/** What the microphone is doing. On standby it only waits to be called. */
export type Ears = 'off' | 'loading' | 'on' | 'hearing' | 'standby'

/** Where the person's words go: a side branch, or the task itself. */
export type Aim = 'branch' | 'task'

/** Another session of Claude Code. */
export type Chat = {
  /** Its session id. */
  id: string
  /** What `claude attach` takes; null when only its own terminal shows it. */
  attachId: string | null
  name: string
  folder: string
  state: 'waiting' | 'working' | 'idle'
  isRunning: boolean
  startedAt: number
}

export type Duck = {
  /** Key points of the last finished task. */
  points: string[]
  /** The same told as one short paragraph, when it is not a list. */
  recap: string
  /** Full text those points came from. */
  report: string
  /** The side branch, oldest question first; empty at the task itself. */
  branch: Exchange[]
  isListening: boolean
  aim: Aim
  /** Working on the task by voice, so a branch goes back there. */
  isPairing: boolean
  /** The task's own turn is running. */
  isWorking: boolean
  /** The last words sent to the task by voice. */
  sent: string
  /** Dictated for the task and not sent yet, so a pause does not cut it. */
  draft: string
  /** Whether the conversation has taken what was last sent. */
  delivery: 'none' | 'waiting' | 'taken'
  /** When the running turn began, and the tool it is using. */
  workingSince: number
  doing: string
  /** Another session's duck with the microphone, and what it is up to. */
  micAt: { name: string; text: string } | null
  ears: Ears
  /** The last sound's loudness in dBFS, and whether it was taken as speech. */
  sound: { level: number; isVoice: boolean; isStranger?: boolean } | null
  /** Whether a voice is learned, as the helper says; '' while the filter is off. */
  voiceprint: '' | 'none' | 'learned'
  /** Voices ignored in a row. */
  ignored: number
  /** The owner asked to be let through, so every voice passes. */
  isLifted: boolean
  /** The phrase asked for, while a voice is learned. */
  enrol: { step: number; total: number; style: 'normal' | 'loud' | 'soft' } | null
  isThinking: boolean
  isSpeaking: boolean
  /** What is being told, when it is a summary. */
  telling: 'summary' | 'cheer' | null
  /** A permission or a question waits for the person on screen. */
  isAsking: boolean
  isMuted: boolean
  isOpen: boolean
  /** A summary arrived while the person was in a branch. */
  hasNews: boolean
  problem: string
  /** The other chats to choose from, while they are shown. */
  chats: Chat[] | null
  /** The other chats that wait for the person right now. */
  waiting: Chat[]
}

declare module 'claude-code' {
  interface PluginState {
    duckie: {
      duck: Shaped<Duck>
      tick: number
      wave: number[]
      live: string
      /** Seconds until what was said goes, 0 while nothing counts down. */
      count: { left: number; isHeld: boolean }
    }
  }
}
