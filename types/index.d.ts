export type Exchange = { question: string; answer: string }

/** What the microphone is doing. */
export type Ears = 'off' | 'loading' | 'on' | 'hearing'

/** Where the person's words go: a side branch, or the task itself. */
export type Aim = 'branch' | 'task'

export type Duck = {
  /** Key points of the last finished task. */
  points: string[]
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
  ears: Ears
  /** The last sound's loudness in dBFS, and whether it was taken as speech. */
  sound: { level: number; isVoice: boolean } | null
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
}

declare module 'claude-code' {
  interface PluginState {
    duckie: { duck: Shaped<Duck>; tick: number }
  }
}
