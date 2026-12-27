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
  isJumping?: boolean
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
    { sign: '!!', wing: '^', isTailUp: true, isJumping: true },
  ],
}

export const isAnimated = (mood: Mood): boolean => POSES[mood].length > 1

const poseAt = (mood: Mood, tick: number): Pose =>
  POSES[mood][tick % POSES[mood].length] ?? {}

/** Whether a tick changes the picture, so a still one is not drawn again. */
export const isMoving = (mood: Mood, tick: number): boolean =>
  poseAt(mood, tick) !== poseAt(mood, tick + 1) &&
  drawDuck(mood, tick).join() !== drawDuck(mood, tick + 1).join()

/** Five rows, always, so nothing below the duck moves. */
export const drawDuck = (mood: Mood, tick: number): string[] => {
  const pose = poseAt(mood, tick)
  const [top, brow] = pose.hat ?? BARE
  const tail = pose.isTailUp ? ['/', '|'] : [' ', '/']
  const duck = [
    brow,
    `${pose.sign ?? '  '}${pose.beak ?? '<'}(${pose.eye ?? 'o'} )___${tail[0]}`,
    `   ( .${pose.wing ?? '_'}> ${tail[1]}`,
    "    `---'",
  ]

  // A jump takes the row a hat would.
  return pose.isJumping ? [...duck, "     ' '"] : [top, ...duck]
}
