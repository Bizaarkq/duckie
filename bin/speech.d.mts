export const words: (text: string) => string[]
export const isWords: (text: string) => boolean
export const isInterruption: (text: string) => boolean
export const decibels: (samples: ArrayLike<number> & Iterable<number>) => number
export const isEcho: (heard: string, said: string) => boolean
export const sentences: (text: string) => string[]
export function barOf(level: number, minLevel: number): number
export function afterWake(text: string, name: string): string | undefined
