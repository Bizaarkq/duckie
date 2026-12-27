import type { Duck } from '../types'

export type Mood =
  | 'idle'
  | 'asleep'
  | 'listening'
  | 'hearing'
  | 'speaking'
  | 'thinking'
  | 'working'
  | 'asking'
  | 'summary'
  | 'cheer'
  | 'trouble'

/** What the duck shows, the most pressing first. */
export const moodOf = (now: Duck): Mood => {
  if (now.isAsking) return 'asking'
  if (now.ears === 'hearing') return 'hearing'
  if (now.isSpeaking) return now.telling ?? 'speaking'
  if (now.isThinking) return 'thinking'
  if (now.problem !== '') return 'trouble'
  if (now.isWorking) return 'working'
  if (now.ears === 'standby') return 'asleep'
  if (now.ears !== 'off') return 'listening'

  return now.isMuted ? 'asleep' : 'idle'
}

type Pose = {
  /** Two columns ahead of the beak: a sign or a tool. */
  sign?: string
  beak?: string
  eye?: string
  wing?: string
  isTailUp?: boolean
  /** Two rows from the forehead up. */
  hat?: readonly [string, string]
}

const BARE = ['', '    __'] as const
const HELMET = ['    __', '  _/__\\_'] as const
const TOP_HAT = ['    __', '  _|__|_'] as const

// One pose per tick, over and over. A single pose stays still and costs nothing.
const POSES: Record<Mood, readonly Pose[]> = {
  idle: [{}],
  asleep: [{ eye: '-', hat: ['       z', '    __ z'] }],
  trouble: [{ eye: 'x', beak: '~' }],
  // Mostly still, with a blink now and then.
  listening: [...Array<Pose>(11).fill({}), { eye: '-' }],
  hearing: [
    { eye: 'O', sign: ' )' },
    { eye: 'O', sign: '))' },
    { eye: 'O' },
  ],
  speaking: [{}, { beak: '-' }, { wing: '^' }, { beak: '-', wing: '^' }],
  // Looks things over with a magnifying glass.
  thinking: [
    { sign: ' Q', hat: ['', '    __ .'] },
    { sign: ' Q', hat: ['', '    __ . o'] },
    { sign: 'Q ', hat: ['          O', '    __ . o'] },
    { sign: 'Q ', hat: ['', '    __'] },
  ],
  working: [
    { hat: HELMET, sign: ' T' },
    { hat: HELMET, sign: 'T ', wing: '^' },
  ],
  asking: [
    { sign: ' ?' },
    { sign: ' ?', isTailUp: true },
    { sign: '? ' },
    { sign: '? ', isTailUp: true },
  ],
  summary: [
    { hat: TOP_HAT, sign: ' !' },
    { hat: TOP_HAT, sign: ' !', beak: '-' },
    { hat: TOP_HAT, sign: ' !', wing: '^' },
    { hat: TOP_HAT, sign: ' !', beak: '-', wing: '^' },
  ],
  cheer: [
    { sign: ' !', wing: '^' },
    { sign: '!!', wing: '^', isTailUp: true },
  ],
}

export const isAnimated = (mood: Mood): boolean => POSES[mood].length > 1

const poseAt = (mood: Mood, tick: number): Pose =>
  POSES[mood][tick % POSES[mood].length] ?? {}

/** Whether a tick changes the picture, so a still one is not drawn again. */
export const isMoving = (mood: Mood, tick: number): boolean =>
  poseAt(mood, tick) !== poseAt(mood, tick + 1) &&
  drawDuck(mood, tick).join() !== drawDuck(mood, tick + 1).join()

const COLUMNS = 12

/**
 * Five rows of the same width, always, so nothing around the duck moves. An
 * empty row would be drawn with no height: each is filled with spaces.
 */
export const drawDuck = (mood: Mood, tick: number): string[] => {
  const pose = poseAt(mood, tick)
  const [top, brow] = pose.hat ?? BARE
  const tail = pose.isTailUp ? ['/', '|'] : [' ', '/']

  return [
    top,
    brow,
    `${pose.sign ?? '  '}${pose.beak ?? '<'}(${pose.eye ?? 'o'} )___${tail[0]}`,
    `   ( .${pose.wing ?? '_'}> ${tail[1]}`,
    "    `---'",
  ].map(row => row.padEnd(COLUMNS))
}

const BARS = '▁▂▃▄▅▆▇█'
export const LOUDEST = BARS.length - 1
const WAVES = 4
const WORDS_EACH = 8
const NEST = 10

/** The last sounds moving into the duck: flat and still in silence. */
export const drawWaves = (levels: readonly number[]): string[] => {
  const last = [...Array<number>(WAVES).fill(0), ...levels].slice(-WAVES)
  const bars = last.map(level => BARS[Math.min(LOUDEST, Math.max(0, level))]).join('')
  const loud = Math.ceil(((last.at(-1) ?? 0) / LOUDEST) * 3)

  // As many rows as the duck, level with its beak.
  return ['', '', `${bars} ${')'.repeat(loud)}`, '', ''].map(row => row.padEnd(8))
}

/** Words kept until they are sent, as a nest that fills. */
export const drawNest = (words: number): string => {
  const eggs = Math.min(NEST, Math.ceil(words / WORDS_EACH))

  return `\\_${'▪'.repeat(eggs)}${'_'.repeat(NEST - eggs)}_/`
}
