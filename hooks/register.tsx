import { atom, read, update } from 'claude-code'
import type { EngineInterface, PluginOptions, Register } from 'claude-code'

import type { Chat, Duck } from '../types'
import { drawDuck, drawNest, drawWaves, isAnimated, isMoving, moodOf } from './art'
import type { Mood } from './art'
import { ENGLISH, hasLines, linesIn } from './lines'
import type { Lines, Retry, VoiceStyle } from './lines'
import { isGoodbye, mannersPrompt, ownManners, parseManners } from './manners'
import type { Manners } from './manners'
import { codeIn, optionsOf } from './options'
import type { OptionKey } from './options'
import { doingOf, elapsed, seenFromAfar, statusLine, statusOf } from './status'
import { dropLast, fixIn, mend } from './correct'
import { findChats, nameOf, parseChats, spokenChat, stillDismissed, waitingOf } from './chats'
import {
  asideIn,
  branchPrompt,
  DICTATED,
  EXPLAIN,
  handover,
  isHandover,
  isDetail,
  MAX_POINTS,
  mayNeedAll,
  parsePoints,
  pointLimit,
  readable,
  speakable,
  splitSpeech,
  spokenOrder,
  summaryPrompt,
} from './text'
import type { Detail, VoiceOrder } from './text'
import { createTaps } from './taps'
import { beforeWait } from './wait'
import { choiceIn, isRepeat, permissionIn } from './answer'
import type { Question } from './answer'

const PANE = 'duckie'
// A light request carries only what it needs, never the conversation. The cap
// leaves room for models that always think.
const LIGHT = { effort: 'low', maxTokens: 4096 } as const
// A shorter reply is its own summary: not worth a model call.
const LONG_REPLY = 400
const SPEECH_LIMIT_MS = 300_000
// Longer than it takes to write down a long phrase; past it the turn is over.
const FINISH_MS = 20_000
// What a side question reads of a resumed conversation: its latest messages.
const SAVED_ROWS = 200
const SAVED_LENGTH = 40_000
const RELOADED =
  'Duckie was reloaded, which closed the microphone. Press Talk to go on.'
const NOT_INSTALLED =
  'To talk by voice, run /duckie setup (downloads about 500 MB or more, depending on the voice).'
const VOICE_NAME = /^(?:[a-z]{2,3}_[A-Z]{2}|supertonic|kokoro)-[A-Za-z0-9_-]+$/
const SAMPLES = 'https://rhasspy.github.io/piper-samples/'

const START: Duck = {
  points: [],
  recap: '',
  report: '',
  branch: [],
  isListening: false,
  aim: 'branch',
  isPairing: false,
  isWorking: false,
  sent: '',
  draft: '',
  delivery: 'none',
  workingSince: 0,
  doing: '',
  micAt: null,
  ears: 'off',
  sound: null,
  voiceprint: '',
  ignored: 0,
  isLifted: false,
  enrol: null,
  isThinking: false,
  isSpeaking: false,
  telling: null,
  isAsking: false,
  isMuted: false,
  isOpen: false,
  hasNews: false,
  problem: '',
  chats: null,
  waiting: [],
}

const duck = atom({ plugin: 'duckie', key: 'duck' } as const, START, {
  shape: 'duck-10',
})

// Apart from the duck, so a frame of animation never races a real change.
const tick = atom({ plugin: 'duckie', key: 'tick' } as const, 0)
// The last loudnesses heard, 0 to 7: apart too, since they change all the time.
const wave = atom({ plugin: 'duckie', key: 'wave' } as const, [] as number[])
// What is being said right now, before the pause that ends it.
const live = atom({ plugin: 'duckie', key: 'live' } as const, '')
// Seconds until what was said goes, and whether they asked for more time.
const count = atom({ plugin: 'duckie', key: 'count' } as const, { left: 0, isHeld: false })
const WAVE_KEPT = 4
// Asked to wait, the pause that sends is this many times longer.
const HELD_TIMES = 3
const FRAME_MS = 350
const UNSPOKEN_MS = 6000
const MANNERS = 'manners'
// How a duck calls another: a note in the store both read.
const CALL = 'call'
// Who has the microphone, kept fresh so one left by a crash goes stale.
const MIC = 'mic'
const MIC_FRESH_MS = 10_000
const MIC_STALE_MS = 25_000
const CALL_CHECK_MS = 1000
// Between tries to have the microphone back, with no hands to open it.
const EAR_RETRY_MS = 10_000
// Changing a setting reloads the plugin, which closes the microphone: a note
// to open it again, good for this long.
const REOPEN = 'reopen'
const REOPEN_MS = 30_000
// A setting waits for the duck to say so, this long at the most.
const SWITCH_MS = 20_000
// Of what a tool will do, as much as is worth hearing.
const TOLD_LENGTH = 160
const WAITING_CHECK_MS = 10_000
// Shared by every duck, so a call dismissed in one is gone from all.
const DISMISSED = 'dismissed'
const DISMISSED_KEPT = 50
// Long enough to open a chat that was not running.
const CALL_LASTS_MS = 45_000
const CHAT_STATE = { waiting: 'waiting for you', working: 'working', idle: '' } as const
// Each opens a tab running what follows it.
const TERMINALS = [
  ['ptyxis', '--tab', '--'],
  ['gnome-terminal', '--tab', '--'],
  ['xdg-terminal-exec'],
] as const

// The first names of the commands. Unknown words are questions, so without this
// an old habit would open the microphone.
const FORMER: Readonly<Record<string, string>> = {
  tarea: 'task',
  juntos: 'together',
  resumen: 'summary',
  silencio: 'mute',
  parar: 'stop',
}

const MOOD_TEXT: Record<Mood, string> = {
  idle: 'quack',
  asleep: 'zzz',
  listening: 'Listening',
  hearing: 'I hear you…',
  speaking: 'Speaking',
  thinking: 'Thinking…',
  working: 'Working…',
  asking: 'I need you on screen',
  summary: 'Here is what matters',
  cheer: 'SIUUU!',
  trouble: 'Oops',
}

const short = (text: string, room: number): string =>
  text.length > room ? `${text.slice(0, room - 1)}…` : text

type Settings = {
  name: string
  limit: number
  detail: Detail
  /** Silence that ends what is dictated to the task, in milliseconds. */
  sendPause: number
  hasVoice: boolean
  /** The person's own phrases, instead of the output style's. */
  hasOwnPhrases: boolean
  /** Empty follows Claude's. */
  language: string
  /** Empty takes one installed for the language, or its lightest. */
  voiceName: string
  rate: number
  pause: number
  minLevel: number
  /** Never needs a key: the microphone rests instead of closing. */
  isHandsFree: boolean
  /** The microphone closes once what was said has gone. */
  isPressToTalk: boolean
  /** Only the owner's voice is obeyed. */
  isFiltering: boolean
  isAnimated: boolean
  readsAll: boolean
  /** Empty for the session's own. */
  model: string
}

const settingsFrom = (options: PluginOptions): Settings => ({
  name: String(options.name ?? '').trim() || 'Duckie',
  limit: pointLimit(options.points),
  detail: isDetail(options.detail) ? options.detail : 'brief',
  hasVoice: options.voice !== false,
  hasOwnPhrases: options.phrases === 'custom',
  language: String(options.language ?? '').trim(),
  voiceName: VOICE_NAME.test(String(options.voiceName ?? '').trim())
    ? String(options.voiceName).trim()
    : '',
  rate: Math.round(Number(options.rate) || 0),
  pause: Number(options.pause) || 1,
  minLevel: Number(options.minLevel) || -45,
  sendPause: (Number(options.sendPause) || 4) * 1000,
  isHandsFree: options.handsFree === true,
  // With no hands there is nobody to press it again.
  isPressToTalk: options.pressToTalk === true && options.handsFree !== true,
  isFiltering: options.voiceFilter === true,
  isAnimated: options.animation !== false,
  readsAll: options.fullContext === true,
  model: String(options.model ?? '').trim(),
})

// Set by `register`, which runs again whenever a setting changes.
let settings = settingsFrom({})

// Only the newest request may answer, and only the newest utterance counts.
let request = 0
let utterance = 0
let asking = new AbortController()
// What the person is still waiting on: more words said meanwhile join it.
let pending = ''
// The task's running turn, which a spoken "stop the task" cancels.
let turn: string | undefined

type Helper = Awaited<ReturnType<EngineInterface['process']['open']>>['token']

// The local process that listens and speaks, started when first needed.
let helper: Helper | undefined
let isHelperMissing = false
let voiceName = ''
let language = 'en'
// The person just opened the microphone and waits to hear it is ready.
let isGreetingDue = false
// Not known at first, so a line left by an earlier load is cleared.
let shownStatus: string | undefined | null = null
// A farewell may be cut by a new greeting; anything else said may not.
let isLeaving = false
let manners = ENGLISH.manners
let hasManners = false
// Where this duck works, to tell it from those of other sessions.
let place = ''
let sessionId = ''
let hasTitle = false
let isInstalling = false
// The voice filter's setting, waiting to change until the duck has said so.
let filterWanted: boolean | undefined
let isRobotSpeaking = false
let lastSaid = ''

let frames: { cancel: () => void } | undefined
let frame = 0
let sending: { cancel: () => void } | undefined
let counting: { cancel: () => void } | undefined
// They asked for time to think: longer pauses until what they say has gone.
let isHeld = false
// Asked on the side before that, and not answered yet.
let heldQuestion = ''
let lastSend = 0
let micNote: Promise<void> = Promise.resolve()
let micNoted = 0
// Hands free, the microphone comes back by itself unless the person closed it.
let mayListenAlone = false
let lastEarTry = -Infinity

/** Something Claude waits for that can be answered aloud. */
type Ask = {
  told: () => string
  /** What the duck says back; undefined when those words answer nothing. */
  take: (text: string, isSure: boolean) => string | undefined
}

// One is told at a time, in the order they came.
let asks: Ask[] = []
// The microphone was resting and opened only to hear an answer.
let isOpenToAsk = false
// Between two taps of the space bar and the next two: what was said, which goes
// all at once.
let held: { texts: string[]; isSure: boolean } | undefined
let turns = 0
let isStarting = false
let isEnding = false
const space = createTaps()

const set = async ($: EngineInterface, change: Partial<Duck>) => {
  const now = await update($, duck, old => ({ ...old, ...change }))
  const line = statusLine(now, settings.name)

  if (line !== shownStatus) {
    shownStatus = line
    $.ui.status(line)
    noteMic($, now)
  }

  if (settings.isAnimated && now.isOpen && isAnimated(moodOf(now))) {
    frames ??= $.clock.every(FRAME_MS, () => void animate($))
  }

  return now
}

type MicNote = { id: string; name: string; text: string; at: number }

const isMicNote = (value: unknown): value is MicNote =>
  typeof value === 'object' && value !== null && 'id' in value && 'text' in value && 'at' in value

/** Tells the other sessions' ducks what this one's microphone is up to. */
const noteMic = ($: EngineInterface, now: Duck) => {
  const text = seenFromAfar(now)
  const isMine = now.ears !== 'off' && (now.isListening || now.ears === 'standby')

  // One at a time, or an older note could land last.
  micNote = micNote
    .then(async () => {
      if (isMine) {
        micNoted = await $.clock.now()
        await $.store.set(MIC, { id: sessionId, name: whoAmI(), text, at: micNoted })
      } else {
        const note = await $.store.get(MIC)

        if (isMicNote(note) && note.id === sessionId) {
          await $.store.delete(MIC)
        }
      }
    })
    .catch(() => undefined)
}

/** Keeps this duck's note fresh, and shows the one of another. */
const seeMic = async ($: EngineInterface) => {
  const now = await read($, duck)

  if (now.ears !== 'off') {
    if ((await $.clock.now()) - micNoted > MIC_FRESH_MS) {
      noteMic($, now)
    }
  }

  const isAlone = settings.isHandsFree && mayListenAlone && now.ears === 'off'

  if (!now.isOpen && !isAlone) {
    return
  }

  const note = await $.store.get(MIC)
  const isTheirs =
    isMicNote(note) &&
    note.id !== sessionId &&
    (await $.clock.now()) - note.at < MIC_STALE_MS
  const micAt = isTheirs ? { name: note.name, text: note.text } : null

  if (JSON.stringify(micAt) !== JSON.stringify(now.micAt)) {
    await set($, { micAt })
  }

  const at = await $.clock.now()

  if (isAlone && !isTheirs && !isHelperMissing && at - lastEarTry >= EAR_RETRY_MS) {
    lastEarTry = at
    await standBy($)
  }
}

/** Waits to be called by name, hearing nothing else. */
const standBy = async ($: EngineInterface) => {
  await set($, { isListening: false, ears: 'standby' })

  if (!(await tell($, { type: 'standby' }))) {
    await set($, { ears: 'off' })
  }
}

/** One step; the timer ends with the last mood that moves. */
const animate = async ($: EngineInterface) => {
  const now = await read($, duck)
  const mood = moodOf(now)

  if (!now.isOpen || !isAnimated(mood)) {
    frames?.cancel()
    frames = undefined

    return
  }

  frame += 1

  // A frame like the one before it is not worth drawing.
  if (isMoving(mood, frame - 1)) {
    await update($, tick, () => frame)
  }
}

const whoAmI = (): string =>
  place === '' ? settings.name : `${settings.name} in ${place}`

const connect = async ($: EngineInterface): Promise<Helper | undefined> => {
  if (helper !== undefined || isHelperMissing) {
    return helper
  }

  try {
    const { token } = await $.process.open({
      argv: [
        'node',
        `${$.plugin.root}/bin/voice.mjs`,
        '--speed',
        String(1 + settings.rate / 200),
        '--pause',
        String(settings.pause),
        '--min-level',
        String(settings.minLevel),
        '--voice',
        voiceName,
        '--language',
        language,
        '--session',
        sessionId,
        '--name',
        whoAmI(),
        '--call-name',
        settings.name,
        ...(settings.isHandsFree ? ['--hands-free'] : []),
        ...(settings.isFiltering ? ['--voice-filter'] : []),
      ],
    })
    helper = token
    void hear($, token)
  } catch {
    isHelperMissing = true
  }

  return helper
}

const tell = async ($: EngineInterface, message: object): Promise<boolean> => {
  // The helper leaves when unused, so the first try may find it gone.
  for (let i = 0; i < 2; i += 1) {
    const token = await connect($)

    if (token === undefined) {
      return false
    }

    try {
      await $.process.send({ token, text: `${JSON.stringify(message)}\n` })

      return true
    } catch {
      if (helper === token) {
        helper = undefined
      }
    }
  }

  return false
}

/** Follows one helper until it exits. */
const hear = async ($: EngineInterface, token: Helper) => {
  let rest = ''

  try {
    for (;;) {
      const piece = await $.process.read({ token })

      if ('exit' in piece) {
        break
      }

      if (piece.stream !== 'stdout' || !('text' in piece)) {
        continue
      }

      const lines = (rest + piece.text).split('\n')
      rest = lines.pop() ?? ''

      for (const line of lines.filter(one => one !== '')) {
        await obey($, JSON.parse(line))
      }
    }
  } catch {
    // A closed or lost helper reads as an exit.
  }

  if (helper === token) {
    helper = undefined
    // The session itself may be what ended.
    await set($, { ears: 'off', isSpeaking: false, enrol: null, isLifted: false }).catch(
      () => undefined,
    )
  }
}

type News = {
  type: string
  text?: string
  id?: number
  message?: string
  level?: number
  bar?: number
  name?: string
  /** How sure the helper is that the owner said it; none with no filter. */
  match?: 'sure' | 'maybe' | 'low'
  inARow?: number
  state?: Duck['voiceprint']
  step?: number
  total?: number
  style?: VoiceStyle
  retry?: Retry
}

const obey = async ($: EngineInterface, news: News) => {
  if (news.type === 'wave') {
    const { bar = 0 } = news
    await update($, wave, old => [...old, bar].slice(-WAVE_KEPT))

    return
  }

  if (news.type === 'partial') {
    const { ears } = await read($, duck)
    await update($, live, () =>
      ears === 'hearing' ? `${soFar()} ${(news.text ?? '').replace(/[.…]+$/, '')}`.trim() : soFar(),
    )

    return
  }

  if (news.type === 'heard' || news.type === 'quiet' || news.type === 'listening') {
    await update($, live, soFar)
  }

  if (news.type === 'standby') {
    return
  }

  if (news.type === 'stranger') {
    await update($, live, () => '')
    const { isListening, ears } = await set($, {
      sound: { level: news.level ?? -100, isVoice: false, isStranger: true },
      ignored: news.inARow ?? 0,
    })

    // What is not sent yet waits on: their words are not the person's.
    if (isListening && ears !== 'standby') {
      await set($, { ears: 'on' })
      await waitToSend($)
    }

    return
  }

  if (await obeyVoice($, news)) {
    return
  }

  if (news.type === 'woken') {
    const words = news.text ?? ''
    await set($, { isListening: true, ears: 'on', problem: '' })

    if (words === '') {
      const { isLifted } = await read($, duck)
      await say($, isLifted && !isOwner(news) ? linesIn(language).lifted : await oneOf($, manners.hello))
    } else {
      await follow($, words, isOwner(news))
    }

    return
  }

  if (news.level !== undefined) {
    await set($, {
      sound: { level: news.level, isVoice: news.type === 'heard' },
      ignored: 0,
    })
  }

  if (news.type === 'listening' || news.type === 'quiet') {
    const { isListening, isSpeaking } = await read($, duck)

    // Closed while it was opening.
    if (!isListening) {
      return
    }

    if (news.type === 'listening') {
      await update($, wave, () => [])
    }

    await set($, { ears: 'on' })
    await waitToSend($)

    // Said once the microphone is open, so it means "you can talk now".
    if (news.type === 'listening' && isGreetingDue) {
      isGreetingDue = false

      if (!isSpeaking || isLeaving) {
        await say($, await oneOf($, manners.hello))
      }
    }
  } else if (news.type === 'hearing') {
    // Still talking: what they said so far waits for the rest.
    await stopCount($)
    await set($, { ears: 'hearing' })
  } else if (news.type === 'heard' && news.text) {
    const { text } = news
    await set($, { ears: 'on' })

    if (held) {
      await addToTurn($, text, isOwner(news))
    } else {
      await follow($, text, isOwner(news))
    }
  } else if (news.type === 'finished') {
    await endTurn($)
  } else if (news.type === 'spoken' && news.id === utterance) {
    await set($, { isSpeaking: false, telling: null })
    await applyFilter($)
  } else if (news.type === 'idle') {
    // Never in silence: they may still believe it hears them.
    if (settings.isHandsFree) {
      await stop($, true)
      await say($, linesIn(language).resting(settings.name))

      return
    }

    await leave($)
    $.ui.toast('Microphone closed: 3 minutes without hearing you. Press Talk to go on.')
  } else if (news.type === 'taken') {
    await deafen($)
    mayListenAlone = true
    lastEarTry = await $.clock.now()
    $.ui.toast(`The microphone moved to ${news.name}`)
  } else if (news.type === 'error') {
    await trouble($, news.message ?? '')
  }
}

// With no filter nothing tells voices apart, and typed words are the person's.
const isOwner = (news: News): boolean => news.match === undefined || news.match === 'sure'

/** What the helper says about voices; false for any other news. */
const obeyVoice = async ($: EngineInterface, news: News): Promise<boolean> => {
  const lines = linesIn(language)

  if (news.type === 'voiceprint') {
    await set($, { voiceprint: news.state ?? '' })
  } else if (news.type === 'enrol') {
    const { step = 1, total = 6, style = 'normal', retry } = news
    // What was not sent yet waits for the learning to end.
    await stopCount($)
    await set($, { enrol: { step, total, style } })
    const again = retry ? `${lines.enrolRetry[retry]} ` : ''
    await say($, `${again}${lines.enrolAsk(step, style)}`)
  } else if (news.type === 'enrol-off') {
    await set($, { enrol: null })
    await say($, lines.enrolStopped)
    await waitToSend($)
  } else if (news.type === 'enrol-missing') {
    if (!isInstalling) {
      await say($, lines.enrolDownload)
      $.clock.after(0, async () => {
        if (await install($, voiceName, true)) await learn($)
      })
    }
  } else if (news.type === 'enrolled') {
    await set($, { enrol: null, isLifted: false, ignored: 0 })

    if (settings.isFiltering) {
      await say($, lines.enrolled)
    } else {
      // They asked to be known by their voice, so the filter goes on.
      await switchFilter($, true, lines.enrolledOn)
    }

    await waitToSend($)
  } else if (news.type === 'forgotten') {
    await set($, { voiceprint: 'none', isLifted: false, ignored: 0 })
    await say($, lines.forgot)
  } else if (news.type === 'lifted') {
    const { ears } = await set($, { isLifted: true, ignored: 0 })

    // Resting, the call that follows says it.
    if (ears !== 'standby') {
      await set($, { ears: 'on' })
      await say($, lines.lifted)
      await waitToSend($)
    }
  } else {
    return false
  }

  return true
}

/** Asks the helper to learn the voice, with the microphone open. */
const learn = async ($: EngineInterface) => {
  await listen($)
  await tell($, { type: 'enrol', on: true })
}

/** Says `line`, and then changes the setting, which reloads the plugin. */
const switchFilter = async ($: EngineInterface, on: boolean, line: string) => {
  filterWanted = on
  await say($, line)
  const { isSpeaking, isMuted } = await read($, duck)

  if (isSpeaking && !isMuted && settings.hasVoice) {
    $.clock.after(SWITCH_MS, () => void applyFilter($))
  } else {
    await applyFilter($)
  }
}

const applyFilter = async ($: EngineInterface) => {
  if (filterWanted === undefined) {
    return
  }

  const value = filterWanted
  filterWanted = undefined
  const { isListening, ears } = await read($, duck)

  if (isListening || ears === 'standby') {
    await $.store.set(REOPEN, {
      id: sessionId,
      at: await $.clock.now(),
      isResting: ears === 'standby',
    })
  }

  const done = await $.config
    .set({ key: 'duckie.voiceFilter', value })
    .catch(() => ({ deny: 'failed' }))

  if (done.deny !== undefined) {
    await $.store.delete(REOPEN)
    await say($, linesIn(language).filterInSettings)
  }
}

type Reopen = { id: string; at: number; isResting: boolean }

const isReopen = (value: unknown): value is Reopen =>
  typeof value === 'object' && value !== null && 'id' in value && 'at' in value

/** The note left before a reload, when it is this session's and still fresh. */
const toReopen = async ($: EngineInterface): Promise<Reopen | undefined> => {
  const note = await $.store.get(REOPEN)

  if (!isReopen(note) || note.id !== sessionId) {
    return undefined
  }

  await $.store.delete(REOPEN)

  return (await $.clock.now()) - note.at < REOPEN_MS ? note : undefined
}

/** Orders about whose voice counts. Loosening that takes being sure it is them. */
const obeyVoiceOrder = async ($: EngineInterface, order: VoiceOrder, isSure: boolean) => {
  const lines = linesIn(language)
  const { voiceprint } = await read($, duck)

  if (order !== 'filter-on' && !isSure) {
    await say($, lines.onlyYou)
  } else if (order === 'learn') {
    await learn($)
  } else if (order === 'forget-voice') {
    await tell($, { type: 'forget' })
  } else if (order === 'filter-off') {
    if (settings.isFiltering) {
      await switchFilter($, false, lines.filterOff)
    } else {
      await say($, lines.filterOff)
    }
  } else if (!settings.isFiltering) {
    await switchFilter($, true, lines.filterOn)
  } else {
    await tell($, { type: 'filter' })
    await set($, { isLifted: false })
    await say($, voiceprint === 'none' ? lines.filterNobody : lines.filterOn)
  }
}

const isVoiceOrder = (order: unknown): order is VoiceOrder =>
  order === 'learn' || order === 'forget-voice' || order === 'filter-on' || order === 'filter-off'

/** Decides what words heard are for: the duck, the branch or the task. */
type Call = { to: string; at: number; isListening: boolean; isPairing: boolean }

const isCall = (value: unknown): value is Call =>
  typeof value === 'object' && value !== null && 'to' in value && 'at' in value

const agents = async ($: EngineInterface): Promise<string> => {
  const run = await $.process.run(['claude', 'agents', '--json']).catch(() => undefined)

  return run?.exitCode === 0 ? run.stdout : ''
}

/** This duck goes by its chat's title, or by its folder until there is one. */
const identify = async ($: EngineInterface) => {
  const title = nameOf(await agents($), sessionId)

  if (title !== '') {
    place = title
    hasTitle = true
  }
}

const openTab = async ($: EngineInterface, attachId: string): Promise<boolean> => {
  for (const terminal of TERMINALS) {
    const run = await $.process
      .run([...terminal, 'claude', 'attach', attachId], { timeoutMs: 10_000 })
      .catch(() => undefined)

    if (run?.exitCode === 0) {
      return true
    }
  }

  return false
}

/** Hands the conversation to another chat's duck, and shows that chat. */
const goTo = async ($: EngineInterface, chat: Chat) => {
  const { isListening, isPairing } = await set($, { chats: null, problem: '' })
  await hush($)
  await $.store.set(CALL, { to: chat.id, at: await $.clock.now(), isListening, isPairing })

  if (chat.attachId === null) {
    $.ui.toast(`"${chat.name}" is open in another terminal: its duck greets you there.`)
  } else if (!(await openTab($, chat.attachId))) {
    $.ui.toast(`Open it with: claude attach ${chat.attachId}`, { timeoutMs: 15_000 })
  }
}

const showChats = async ($: EngineInterface): Promise<Chat[]> => {
  const chats = parseChats(await agents($), sessionId)
  await set($, { chats })

  return chats
}

const dismissals = async ($: EngineInterface): Promise<string[]> => {
  const stored = await $.store.get(DISMISSED).catch(() => undefined)

  return Array.isArray(stored) ? stored.filter(id => typeof id === 'string') : []
}

const dismiss = async ($: EngineInterface, chat: Chat) => {
  const { waiting } = await read($, duck)
  await set($, { waiting: waiting.filter(one => one.id !== chat.id) })
  const others = (await dismissals($)).filter(id => id !== chat.id)
  await $.store.set(DISMISSED, [...others, chat.id].slice(-DISMISSED_KEPT))
}

const seeWaiting = async ($: EngineInterface) => {
  const { isOpen, waiting } = await read($, duck)

  if (!isOpen) {
    return
  }

  const json = await agents($)
  const chats = parseChats(json, sessionId)
  const dismissed = await dismissals($)
  const kept = stillDismissed(dismissed, chats)

  if (kept.length < dismissed.length) {
    await $.store.set(DISMISSED, kept)
  }

  const now = waitingOf(chats, kept)

  // An unreadable list says nothing, and an equal one needs no redraw.
  if (json !== '' && JSON.stringify(now) !== JSON.stringify(waiting)) {
    await set($, { waiting: now })
  }
}

/** Goes to the chat some words name, or shows them all when that is not clear. */
const seek = async ($: EngineInterface, said: string, lines: Lines): Promise<string> => {
  const chats = await showChats($)
  const found = said === '' ? [] : findChats(said, chats)
  const [only] = found

  if (only && found.length === 1) {
    await goTo($, only)

    return lines.goingTo(only.name)
  }

  if (found.length > 1) {
    await set($, { chats: found })

    return lines.alike(found.length)
  }

  if (chats.length === 0) {
    return lines.noChats
  }

  return said === '' ? lines.chats(chats.length) : lines.noSuchChat
}

/** Answers when another chat's duck sends the person here. */
const answerCall = async ($: EngineInterface) => {
  const call = await $.store.get(CALL)

  if (!isCall(call) || call.to !== sessionId) {
    return
  }

  await $.store.delete(CALL)

  if ((await $.clock.now()) - call.at > CALL_LASTS_MS) {
    return
  }

  await open($)
  $.ui.toast(`${settings.name}: here I am, in ${place}`)
  await say($, linesIn(language).hereIn(place))

  if (call.isPairing) {
    await set($, { aim: 'task', isPairing: true })
  }

  if (call.isListening) {
    await listen($)
  }
}

const follow = async ($: EngineInterface, text: string, isSure = true) => {
  if (await answerAsk($, text, isSure)) {
    return
  }

  const chat = spokenChat(text, settings.name)

  if (chat !== undefined) {
    const told = await seek($, chat, linesIn(language))

    // Once it goes elsewhere, the duck there is the one to talk.
    if ((await read($, duck)).chats !== null) {
      await say($, told)
    }

    return
  }

  const { aim, branch, draft, isPairing, report } = await read($, duck)
  const order = spokenOrder(text)
  const aside = asideIn(text)
  const before = beforeWait(text, draft !== '')

  if (before !== undefined) {
    await hold($, before)

    return
  }

  // In a side talk "tell me more" is about the talk: it goes on as a question.
  if (isVoiceOrder(order)) {
    await obeyVoiceOrder($, order, isSure)
  } else if (isDetail(order) && branch.length === 0 && report !== '') {
    await summarize($, order)
  } else if (order === 'mute') {
    await say($, await oneOf($, manners.muted))
    // Only what comes after stays unsaid: those words are already on their way.
    await set($, { isMuted: true })
  } else if (order === 'unmute') {
    await set($, { isMuted: false })
    await say($, await oneOf($, manners.hello))
  } else if (order === 'send' && draft !== '') {
    await sendDraft($)
  } else if (order === 'discard' && draft !== '') {
    await discard($)
  } else if (order === 'pair') {
    await pair($)
  } else if (order === 'branch') {
    await sendDraft($, false)
    await set($, { aim: 'branch' })
    await say($, linesIn(language).goAhead)
  } else if (order === 'back' && isPairing) {
    await pair($)
  } else if (order === 'back') {
    await back($, settings.isHandsFree)
  } else if (order === 'cancel' || (order === 'stop' && aim === 'task' && turn !== undefined)) {
    await cancel($)
  } else if (order === 'stop') {
    await leave($, isGoodbye(text) ? 'bye' : 'quiet', settings.isHandsFree)
  } else if (
    branch.length > 0 &&
    (isHandover(text) || (aim === 'branch' && order === 'do'))
  ) {
    await pair($)
    await closeAfterTurn($)
    // Not awaited here or below: the next words must be heard meanwhile.
    void send($, handover(branch, text), text)
  } else if (aim === 'task' && aside !== undefined) {
    // What is not sent yet waits for the answer, which sending would cut.
    void ask($, aside).then(() => waitToSend($))
  } else if (aim === 'task') {
    await gather($, text)
  } else {
    void ask($, text)
  }
}

const tellAsk = async ($: EngineInterface) => {
  const [first] = asks

  if (first === undefined) {
    return
  }

  if ((await read($, duck)).ears === 'standby') {
    isOpenToAsk = true
    await listen($)
  }

  // Learning a voice takes every word, so the answer could never come.
  if ((await read($, duck)).enrol !== null) {
    await set($, { enrol: null })
    await tell($, { type: 'enrol', on: false })
  }

  await say($, first.told())
}

/** Takes words as the answer Claude waits for; false when they are not one. */
const answerAsk = async (
  $: EngineInterface,
  text: string,
  isSure: boolean,
): Promise<boolean> => {
  const [first] = asks

  if (first === undefined) {
    return false
  }

  if (isRepeat(text)) {
    await tellAsk($)

    return true
  }

  const reply = first.take(text, isSure)

  if (reply !== undefined) {
    await say($, reply)

    return true
  }

  const isOrder = spokenOrder(text) !== undefined || beforeWait(text) !== undefined
  const { aim } = await read($, duck)

  // Opened only for this, it hears a room where nobody was talking to it.
  if (isOpenToAsk) {
    return !isOrder
  }

  // They may ask the duck about it, but nothing half understood goes to Claude.
  if (isOrder || aim === 'branch') {
    return false
  }

  await say($, first.told())

  return true
}

/** Tells what Claude waits for, until `isOver` or the words that answer it. */
const awaitAsk = async ($: EngineInterface, ask: Ask, isOver: Promise<unknown>) => {
  asks = [...asks, ask]

  if (asks.length === 1) {
    void tellAsk($)
  }

  await isOver.catch(() => undefined)
  const wasFirst = asks[0] === ask
  asks = asks.filter(one => one !== ask)

  if (asks.length > 0) {
    if (wasFirst) {
      $.clock.after(0, () => void tellAsk($))
    }
  } else if (isOpenToAsk) {
    isOpenToAsk = false
    await standBy($)
  }
}

/** Whether Claude's prompts may be answered aloud: only for who chose hands free. */
const isByVoice = (now: Duck): boolean =>
  settings.isHandsFree &&
  now.ears !== 'off' && (now.isListening || now.ears === 'standby')

/** The part of a tool's input that says what it will do. */
const deedOf = (input: unknown): string => {
  const one = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  const deed = [one.command, one.file_path, one.url, one.query, one.description].find(
    part => typeof part === 'string' && part !== '',
  )
  const text = speakable(String(deed ?? ''))

  return text.length > TOLD_LENGTH
    ? `${text.slice(0, TOLD_LENGTH)}, ${linesIn(language).goesOnScreen}`
    : text
}

/**
 * Asks aloud for a permission, with its dialog on screen all the while. A hook
 * has seconds of its own, and a person may need minutes: reading from a process
 * that stays quiet until they answer is a wait the engine does not count.
 */
const askPermission = async (
  $: EngineInterface,
  tool: string,
  input: unknown,
  signal: AbortSignal,
): Promise<'allow' | 'deny' | undefined> => {
  const lines = linesIn(language)
  const { token } = await $.process.open({ argv: ['cat'] })
  let decision: 'allow' | 'deny' | undefined
  const end = () => void $.process.send({ token, text: '.\n' }).catch(() => undefined)
  const ask: Ask = {
    told: () => `${lines.mayI(tool, deedOf(input))} ${lines.howToAllow}`,
    take: (text, isSure) => {
      const said = permissionIn(text)

      if (said === undefined) return undefined
      if (said === 'unsure') return lines.howToAllow
      if (said === 'allow' && !isSure) return lines.notSure

      decision = said
      end()

      return said === 'allow' ? lines.allowed : lines.denied
    },
  }
  signal.addEventListener('abort', end)
  permissions.set(ask, { tool, input, end })
  await awaitAsk($, ask, $.process.read({ token }))
  permissions.delete(ask)
  void $.process.close({ token }).catch(() => undefined)

  return decision
}

const permissions = new Map<Ask, { tool: string; input: unknown; end: () => void }>()

/** Forgets the permissions answered on screen: all, or those of one call. */
const dropPermissions = (tool?: string, input?: unknown) => {
  for (const one of permissions.values()) {
    if (
      tool === undefined ||
      (one.tool === tool && JSON.stringify(one.input) === JSON.stringify(input))
    ) {
      one.end()
    }
  }
}

/** Asks aloud what Claude asks on screen, one question after another. */
const askQuestions = async (
  $: EngineInterface,
  questions: readonly Question[],
  isOver: Promise<unknown>,
): Promise<Record<string, string> | undefined> => {
  const lines = linesIn(language)
  const answers: Record<string, string> = {}

  for (const asked of questions) {
    let isAnswered = false
    let finish = () => {}
    const done = new Promise<void>(resolve => (finish = resolve))
    const options = (asked.options ?? []).map((one, i) => `${i + 1}, ${one.label}.`).join(' ')
    await awaitAsk(
      $,
      {
        told: () => `${asked.question} ${options} ${lines.howToChoose}`,
        take: text => {
          const answer = choiceIn(text, asked)

          if (answer === undefined) return undefined
          answers[asked.question] = answer
          isAnswered = true
          finish()

          return lines.chosen(answer)
        },
      },
      Promise.race([done, isOver]),
    )

    if (!isAnswered) {
      return undefined
    }
  }

  return answers
}

/** Adds words to what is not sent yet, or fixes those already there. */
const gather = async ($: EngineInterface, text: string) => {
  const { draft } = await read($, duck)
  const fix = draft === '' ? undefined : fixIn(text)
  const mended = fix === 'last' ? dropLast(draft) : fix && mend(draft, fix)

  // A fix to something they did not say is no fix: those are words like others.
  if (mended === undefined) {
    await set($, { draft: `${draft} ${text}`.trim() })
  } else {
    await set($, { draft: mended })
    await say($, fix === 'last' ? linesIn(language).dropped : linesIn(language).fixed)
  }

  await waitToSend($)
}

/** Gives them time to think, with `before` said ahead of asking for it. */
const hold = async ($: EngineInterface, before: string) => {
  const { aim, draft } = await read($, duck)
  isHeld = true

  if (aim === 'task') {
    await set($, { draft: `${draft} ${before}`.trim() })
  } else {
    heldQuestion = `${heldQuestion} ${pending} ${before}`.trim()
    forget()
    await set($, { isThinking: false })
  }

  await say($, linesIn(language).takeYourTime)
  await waitToSend($)
}

/** From here on, what the person says goes to the task. */
const pair = async ($: EngineInterface) => {
  forget()
  await release($)
  await hush($)
  await set($, {
    aim: 'task',
    isPairing: true,
    branch: [],
    isThinking: false,
    hasNews: false,
    problem: '',
  })
}

const send = async (
  $: EngineInterface,
  text: string,
  shown: string,
  isTold = true,
) => {
  forget()
  await hush($)
  const isFirst = (await read($, duck)).sent === ''
  const mine = (lastSend += 1)
  const isBusy = turn !== undefined
  await set($, { sent: shown, delivery: 'waiting', problem: '' })

  if (isTold) {
    const lines = linesIn(language)
    void say($, isBusy ? lines.sentWhileBusy : lines.sent)
  }

  // Said while the task runs, it joins that turn instead of waiting for its end.
  const isIn = await $.prompt
    .submit({
      text: isFirst ? `${text}\n\n${DICTATED}` : text,
      asUser: true, ...(turn === undefined ? {} : { wait: false }),
    })
    .catch(() => undefined)

  const isLost = isIn === undefined || isIn.drop !== undefined

  if (isLost) {
    await set($, { problem: 'I could not send it to the current conversation.' })
  }

  // It resolves as the words enter the conversation, however long that takes.
  if (mine === lastSend) {
    await set($, { delivery: isLost ? 'none' : 'taken' })
  }
}

/** Sends what was dictated, as one message. */
const sendDraft = async ($: EngineInterface, isTold = true) => {
  await release($)
  const { draft } = await read($, duck)

  if (draft !== '') {
    await set($, { draft: '' })

    if (isTold) {
      await closeAfterTurn($)
    }

    // Not awaited: the next words must be heard meanwhile.
    void send($, draft, draft, isTold)
  }
}

/** A pause may be just to think, so the words go only after a longer one. */
const waitToSend = async ($: EngineInterface) => {
  await stopCount($)
  const { draft } = await read($, duck)

  if (draft === '' && heldQuestion === '') {
    return
  }

  const pause = settings.sendPause * (isHeld ? HELD_TIMES : 1)
  sending?.cancel()
  sending = $.clock.after(pause, () => void (draft === '' ? ask($, '') : sendDraft($)))
  counting?.cancel()
  counting = $.clock.every(1000, () => {
    void update($, count, now => ({ ...now, left: Math.max(1, now.left - 1) }))
  })
  await update($, count, () => ({ left: Math.ceil(pause / 1000), isHeld }))
}

const stopCount = async ($: EngineInterface) => {
  sending?.cancel()
  counting?.cancel()
  await update($, count, () => ({ left: 0, isHeld }))
}

/** What they said has gone, or will not go: pauses are as usual again. */
const release = async ($: EngineInterface) => {
  isHeld = false
  heldQuestion = ''
  await stopCount($)
}

/** Moves the words to the prompt, where they wait for the person to send them. */
const editByHand = async ($: EngineInterface) => {
  await release($)
  const { draft } = await read($, duck)

  if (draft !== '') {
    await set($, { draft: '' })
    await $.prompt.fill({ text: draft, mode: 'append' })
    $.ui.toast('Fix it in the prompt and press Enter. The microphone stays open.')
  }
}

const discard = async ($: EngineInterface) => {
  await release($)
  await set($, { draft: '' })
  await say($, linesIn(language).discarded)
}

const cancel = async ($: EngineInterface) => {
  const turnId = turn

  if (turnId !== undefined) {
    await $.turn.abort({ turnId }).catch(() => undefined)
    await say($, linesIn(language).stopped)
  } else {
    await say($, linesIn(language).nothingRunning)
  }
}

const catalog = async ($: EngineInterface, ...args: string[]) => {
  const { exitCode, stdout } = await $.process.run([
    'node',
    `${$.plugin.root}/bin/catalog.mjs`,
    ...args,
  ])

  return exitCode === 0 ? stdout.split('\n').filter(Boolean) : undefined
}

/** Installs what is missing for a voice, then talks with it. */
const install = async (
  $: EngineInterface,
  name: string,
  withFilter = settings.isFiltering,
): Promise<boolean> => {
  isInstalling = true
  let trail = ''
  let code: number | null = null

  try {
    const run = $.process.spawn({
      argv: [
        'bash',
        `${$.plugin.root}/bin/setup.sh`,
        name,
        language,
        ...(withFilter ? ['filter'] : []),
      ],
    })

    for await (const { text } of run) {
      trail = (trail + text).slice(-300)
    }

    code = (await run.result).code
  } catch {
    trail = 'bash'
  } finally {
    isInstalling = false
  }

  if (code !== 0) {
    $.ui.toast(`I could not install the voice: ${trail.trim()}`)

    return false
  }

  voiceName = name

  // One picked for the language is not kept, so a change of language picks anew.
  if (name !== '') {
    await $.store.set('voice', { name, setting: settings.voiceName })
  }

  await restart($)
  $.ui.toast(`Voice ready: ${/Ready: (\S+)/.exec(trail)?.[1] ?? name}`)
  await say($, linesIn(language).myVoice(settings.name))

  return true
}

/** Swaps the helper for one with the current voice, microphone as it was. */
const restart = async ($: EngineInterface) => {
  const { isListening } = await read($, duck)
  const old = helper
  helper = undefined
  isHelperMissing = false

  if (old !== undefined) {
    await $.process.close({ token: old }).catch(() => undefined)
  }

  await set($, { ears: 'off', isSpeaking: false, problem: '' })

  if (isListening) {
    await listen($)
  }
}

/** The last choice made: by command, or in `/config` if it changed since. */
const chosenVoice = async ($: EngineInterface): Promise<string> => {
  const stored = await $.store.get('voice')
  // Before 0.13 only the name was kept.
  const last = typeof stored === 'string' ? { name: stored, setting: '' } : stored

  return typeof last === 'object' &&
    last !== null &&
    'name' in last &&
    'setting' in last &&
    last.setting === settings.voiceName &&
    VOICE_NAME.test(String(last.name))
    ? String(last.name)
    : settings.voiceName
}

/** The setting, else the language Claude answers in, else English. */
const spokenLanguage = async ($: EngineInterface): Promise<string> => {
  const claudes = await $.settings.read({ key: 'language' }).catch(() => undefined)
  const written = settings.language || (typeof claudes === 'string' ? claudes : '')

  if (written === '') {
    return 'en'
  }

  return (await catalog($, 'language', written).catch(() => undefined))?.[0] ?? 'en'
}

const aboutVoices = async ($: EngineInterface, wanted: string) => {
  if (wanted !== '') {
    const names = await catalog($, 'list', wanted)

    return names === undefined
      ? 'I could not read the voice catalogue.'
      : names.length === 0
        ? `No voices for "${wanted}". Listen to them at ${SAMPLES}`
        : `${names.join('\n')}\n\nChoose one with /duckie voice <name>`
  }

  const mine = (await catalog($, 'installed')) ?? []

  return (
    `Current voice: ${voiceName || `automatic (${language})`}\nInstalled: ${mine.join(', ') || 'none'}\n` +
    `Listen to the catalogue: ${SAMPLES}\n` +
    'List a language: /duckie voice es\nChange the voice: /duckie voice <name>'
  )
}

const busy = async ($: EngineInterface, on: boolean) => {
  await set($, { isWorking: on, doing: '', workingSince: on ? await $.clock.now() : 0 })

  if (helper !== undefined && (await read($, duck)).isListening) {
    await tell($, { type: 'busy', on })
  }
}

const answered = async ($: EngineInterface) => {
  if ((await read($, duck)).isAsking) {
    await set($, { isAsking: false })
  }
}

const trouble = async ($: EngineInterface, message: string) => {
  if (message === 'not-installed') {
    isHelperMissing = true
    const { ears, isListening, isSpeaking } = await read($, duck)

    if (isListening || ears === 'standby') {
      await set($, { ears: 'off', problem: NOT_INSTALLED })
    }

    if (isSpeaking) {
      await robotSay($, lastSaid)
    }
  } else if (message === 'no-microphone') {
    await set($, { ears: 'off', problem: 'I could not open the microphone.' })
  } else {
    $.ui.log(`voice helper: ${message}`, { to: 'debug' })
  }
}

const hush = async ($: EngineInterface) => {
  isLeaving = false
  utterance += 1

  if (isRobotSpeaking) {
    isRobotSpeaking = false
    await $.process.run(['spd-say', '-C']).catch(() => undefined)
  }

  if (helper !== undefined && (await read($, duck)).isSpeaking) {
    await tell($, { type: 'hush' })
  }

  await set($, { isSpeaking: false, telling: null })
}

/** The system's own voice, for a machine without the natural one. */
const robotSay = async ($: EngineInterface, text: string) => {
  const mine = utterance
  isRobotSpeaking = true
  const spoken = await $.process
    .run(
      ['spd-say', '-w', '-l', language, '-r', String(settings.rate), '--', text],
      { timeoutMs: SPEECH_LIMIT_MS },
    )
    .catch(() => undefined)

  if (mine === utterance) {
    isRobotSpeaking = false
    await set($, {
      isSpeaking: false,
      telling: null,
      ...(spoken?.exitCode === 0 ? {} : { problem: 'I could not speak.' }),
    })
  }
}

/** Speaks a reply piece by piece, under one utterance. */
const speak = async (
  $: EngineInterface,
  mine: number,
  text: string,
  isLast: boolean,
) => {
  if (mine !== utterance || !settings.hasVoice || (await read($, duck)).isMuted) {
    return
  }

  lastSaid = `${lastSaid} ${speakable(text)}`.trim()

  if (lastSaid === '') {
    return
  }

  await set($, { isSpeaking: true })
  const isTold = await tell($, {
    type: 'say',
    id: mine,
    text: speakable(text),
    isLast,
    intro: speakable(linesIn(language).iAm(settings.name, place)),
  })

  // The robot voice cannot be fed in pieces: it waits for the whole reply.
  if (!isTold && isLast && mine === utterance) {
    await robotSay($, lastSaid)
  }
}

const say = async (
  $: EngineInterface,
  text: string,
  telling: Duck['telling'] = null,
) => {
  await hush($)
  lastSaid = ''
  const mine = utterance
  const { isMuted } = await set($, { telling })

  // With no voice to end it, the pose lasts long enough to be noticed.
  if (telling !== null && (isMuted || !settings.hasVoice)) {
    $.clock.after(UNSPOKEN_MS, () => {
      if (mine === utterance) {
        void set($, { telling: null })
      }
    })
  }

  await speak($, mine, text, true)
}

/** With `greets`, the person hears a greeting when the microphone is ready. */
const listen = async ($: EngineInterface, greets = false) => {
  await set($, { isListening: true, problem: '' })

  const { ears } = await read($, duck)
  mayListenAlone = true

  if (ears !== 'off' && ears !== 'standby') {
    return
  }

  isGreetingDue = greets
  void learnManners($)
  await set($, { ears: 'loading' })

  if (!(await tell($, { type: 'listen', on: true }))) {
    await set($, { ears: 'off', problem: NOT_INSTALLED })
  }
}

const deafen = async ($: EngineInterface, isResting = false) => {
  const unsent = soFar()
  held = undefined
  isEnding = false
  isGreetingDue = false
  isOpenToAsk = false
  mayListenAlone = isResting

  if (isResting) {
    await tell($, { type: 'standby' })
  } else if (helper !== undefined) {
    await tell($, { type: 'listen', on: false })
  }

  await release($)
  await update($, live, () => '')
  const { draft } = await read($, duck)
  await set($, {
    isListening: false,
    ears: isResting ? 'standby' : 'off',
    aim: 'branch',
    isPairing: false,
    sent: '',
    draft: '',
    delivery: 'none',
    enrol: null,
  })

  // Closing is no order to send, and the words are not to be lost either.
  const words = `${draft} ${unsent}`.trim()

  if (words !== '') {
    await $.prompt.fill({ text: words, mode: 'append' })
    $.ui.toast('What you said is in the prompt, not sent.')
  }
}

/** With press to talk, ends the turn. Unlike `deafen`, the talk goes on as it was. */
const closeAfterTurn = async ($: EngineInterface) => {
  if (!settings.isPressToTalk || !(await read($, duck)).isListening) {
    return
  }

  held = undefined
  await tell($, { type: 'listen', on: false })
  await update($, live, () => '')
  await set($, { isListening: false, ears: 'off' })
}

/** Two taps: opens the microphone, or closes it and sends what was said. */
const toggleTurn = async ($: EngineInterface) => {
  if (isStarting) {
    isStarting = false
  } else if (held !== undefined && !isEnding) {
    await finishTurn($)
  } else if (held === undefined && (await read($, duck)).isListening) {
    // Opened some other way.
    held = { texts: [], isSure: true }
    await finishTurn($)
  } else {
    await startTurn($)
  }
}

/** Until the two taps that end it, all they say is one turn. */
const startTurn = async ($: EngineInterface) => {
  isStarting = true

  // The words before are still being written down.
  while (held !== undefined && isStarting) {
    await $.clock.sleep(50)
  }

  if (!isStarting) {
    return
  }

  isStarting = false
  turns += 1
  held = { texts: [], isSure: true }
  const { isOpen, draft } = await read($, duck)

  if (!isOpen) {
    await open($)
  }

  if (draft !== '') {
    await stopCount($)
  }

  // The duck gives way, and its voice does not get into theirs.
  await hush($)
  await listen($)
}

/** A phrase of a turn still open. An order alone need not wait for its end. */
const addToTurn = async ($: EngineInterface, text: string, isSure: boolean) => {
  if (held === undefined) {
    return
  }

  const order = spokenOrder(text)

  if (order === 'send') {
    await finishTurn($)
  } else if (order === 'discard') {
    held = { texts: [], isSure: true }
  } else if (order === 'stop' || (order !== undefined && held.texts.length === 0)) {
    await follow($, text, isSure)
  } else {
    held = { texts: [...held.texts, text], isSure: held.isSure && isSure }
  }

  await update($, live, soFar)
}

/** What the open turn holds, to be shown until it goes. */
const soFar = (): string => held?.texts.join(' ') ?? ''

/** The helper takes the last words, and then says it is done. */
const finishTurn = async ($: EngineInterface) => {
  const mine = turns
  isEnding = true

  if (held === undefined || !(await tell($, { type: 'finish' }))) {
    await endTurn($)

    return
  }

  $.clock.after(FINISH_MS, () => {
    if (mine === turns) {
      void endTurn($)
    }
  })
}

const endTurn = async ($: EngineInterface) => {
  isEnding = false

  if (held === undefined) {
    return
  }

  const { texts, isSure } = held
  held = undefined
  await update($, live, () => '')
  await set($, { isListening: false, ears: 'off' })

  if (texts.length > 0) {
    await follow($, texts.join(' '), isSure)
  }

  // Closing it says it is all, unless they asked for time.
  if (!isHeld) {
    await sendDraft($)
  }
}

/** Drops whatever answer is on its way. */
const forget = () => {
  request += 1
  pending = ''
  asking.abort()
}

const stop = async ($: EngineInterface, isResting = false) => {
  forget()
  await hush($)
  await deafen($, isResting)
  await set($, { isThinking: false })
}

const failed = ($: EngineInterface) =>
  set($, {
    isThinking: false,
    problem: 'I could not answer. Try again.',
  })

const modelFailed = ($: EngineInterface) =>
  set($, {
    isThinking: false,
    problem: `I could not answer with the model "${settings.model}". Check it in /config.`,
  })

/** For light requests: reading everything stays with the session's, whose cache holds it. */
const lightModel = async ($: EngineInterface): Promise<string> =>
  settings.model || (await $.session.model())

/** In a side talk, even one that has not begun. */
const isAside = (now: Duck): boolean =>
  now.isPairing ? now.aim === 'branch' : now.branch.length > 0

const oneOf = async ($: EngineInterface, lines: readonly string[]): Promise<string> =>
  lines[(await $.clock.now()) % lines.length] ?? ''

/** The person's own output style, as its file has it; '' when there is none. */
const personaOf = async ($: EngineInterface, style: string): Promise<string> => {
  if (!/^[\p{L}\p{N} _-]+$/u.test(style)) {
    return ''
  }

  const home =
    (await $.env.get('CLAUDE_CONFIG_DIR')) ?? `${await $.env.get('HOME')}/.claude`

  for (const folder of [`${await $.session.root()}/.claude`, home]) {
    for (const file of [style, style.toLowerCase()]) {
      const text = await $.fs
        .read(`${folder}/output-styles/${file}.md`)
        .catch(() => undefined)

      if (typeof text === 'string') {
        return text
      }
    }
  }

  return ''
}

const isManners = (value: unknown): value is Manners & { key: string } =>
  typeof value === 'object' &&
  value !== null &&
  'key' in value &&
  'hello' in value &&
  'bye' in value &&
  'quiet' in value &&
  'muted' in value

/**
 * Greets and parts in the manner of Claude's output style. Written by the model
 * once and kept, so it costs nothing after and is there at once.
 */
const learnManners = async ($: EngineInterface) => {
  if (hasManners || settings.hasOwnPhrases || !settings.hasVoice) {
    return
  }

  hasManners = true

  try {
    const chosen = await $.settings.read({ key: 'outputStyle' })
    const style = typeof chosen === 'string' && chosen !== 'default' ? chosen : ''

    // The plain ones will do.
    if (style === '' && hasLines(language)) {
      return
    }

    const persona = await personaOf($, style)
    const prompt = mannersPrompt(settings.name, language, style, persona)
    const key = [settings.name, language, style, prompt.length].join('|')
    const kept = await $.store.get(MANNERS)

    if (isManners(kept) && kept.key === key) {
      manners = kept

      return
    }

    const reply = await $.model.complete({
      ...LIGHT,
      model: await lightModel($),
      prompt,
    })
    const learned = reply.isAnswered ? parseManners(reply.text) : undefined

    if (learned) {
      manners = learned
      await $.store.set(MANNERS, { key, ...learned })
    }
  } catch {
    // The plain ones stay for this session.
  }
}

/** Tells the last long reply: its key points, or all of it. */
const summarize = async ($: EngineInterface, detail: Detail = settings.detail) => {
  const { report } = await read($, duck)
  forget()
  const mine = request

  // Nothing to write, so no model is asked.
  if (detail === 'full') {
    const now = await update($, duck, old => ({
      ...old,
      points: [],
      recap: '',
      isThinking: false,
      problem: '',
      hasNews: isAside(old),
    }))

    if (!isAside(now)) {
      await say($, readable(report, linesIn(language).codeOnScreen), 'summary')
    }

    return
  }

  await set($, { isThinking: true, problem: '' })
  const prompt = summaryPrompt(report, settings.limit, detail)
  const reply = await (settings.readsAll
    ? $.model.fork({ prompt })
    : $.model.complete({ ...LIGHT, model: await lightModel($), prompt })
  ).catch(() => undefined)

  if (mine !== request) {
    return
  }

  if (!reply?.isAnswered) {
    await (settings.model && !settings.readsAll ? modelFailed($) : failed($))

    return
  }

  const isList = detail === 'points'
  const points = isList ? parsePoints(reply.text, settings.limit) : []
  const recap = isList ? '' : reply.text.replace(/\s+/g, ' ').trim()
  const now = await update($, duck, old => ({
    ...old,
    points,
    recap,
    isThinking: false,
    hasNews: isAside(old),
  }))

  // A person in the middle of a branch is not talked over.
  if (!isAside(now)) {
    const isSiuuu = isList && settings.limit === MAX_POINTS
    await say(
      $,
      (isSiuuu ? 'Siuuu! ' : '') +
        (isList ? points.map((p, i) => `${i + 1}. ${p}`).join(' ') : recap),
      isSiuuu ? 'cheer' : 'summary',
    )
  }
}

/** The end of the saved conversation, to follow a prompt; empty when there is none. */
const savedTalk = async ($: EngineInterface): Promise<string> => {
  const rows = await $.session.messages({ last: SAVED_ROWS }).catch(() => [])

  if ('deny' in rows) {
    return ''
  }

  const talk = rows
    .filter(one => one.text.trim() !== '')
    .map(one => `${one.role === 'user' ? 'Person' : 'Claude'}: ${one.text.trim()}`)
    .join('\n\n')
    .slice(-SAVED_LENGTH)

  return talk && `\n\nThe end of the conversation so far, newest last:\n${talk}`
}

const ask = async ($: EngineInterface, said: string) => {
  const question = `${heldQuestion} ${pending} ${said}`.trim()
  forget()
  await release($)
  await closeAfterTurn($)
  pending = question
  asking = new AbortController()
  const { signal } = asking
  const mine = request
  await hush($)
  lastSaid = ''
  const voice = utterance
  const { branch, points: listed, recap, report } = await set($, {
    isThinking: true,
    problem: '',
  })
  const points = recap === '' ? listed : [recap]
  const prompt = branchPrompt(question, branch, points, report)
  let answer = ''
  let unsaid = ''

  // Each sentence is spoken as soon as it is whole.
  const take = async (text: string) => {
    answer += text
    const { ready, rest } = splitSpeech(unsaid + text)
    unsaid = rest

    if (ready !== '') {
      await speak($, voice, ready, false)
    }
  }

  // Most questions are about what was just said: the extract is enough.
  if (!settings.readsAll && (report !== '' || branch.length > 0)) {
    let held = ''

    try {
      const light = {
        ...LIGHT,
        model: await lightModel($),
        prompt: branchPrompt(question, branch, points, report, true),
      }

      for await (const { text } of $.model.stream(light, { signal })) {
        if (mine !== request) {
          return
        }

        held += text

        // Nothing is said while it may still be asking for everything.
        if (!mayNeedAll(held)) {
          await take(answer === '' ? held : text)
        }
      }
    } catch {
      // The whole conversation, next, may still answer.
    }

    // A wrong model must show, not turn every question into a costly one.
    if (held === '' && settings.model && mine === request) {
      await modelFailed($)

      return
    }
  }

  try {
    if (answer === '' && mine === request) {
      for await (const { text } of $.model.stream({ from: {}, prompt }, { signal })) {
        if (mine !== request) {
          return
        }

        await take(text)
      }
    }
  } catch {
    // Before the first turn since the session opened or was resumed, there is no
    // request to continue: what was saved of it is read instead.
    if (mine === request && answer === '') {
      const known = `${prompt}${await savedTalk($)}`
      const reply = await $.model
        .complete({ ...LIGHT, model: await lightModel($), prompt: known }, { signal })
        .catch(() => undefined)

      if (mine === request && reply?.isAnswered) {
        await take(reply.text)
      }
    }
  }

  if (mine !== request) {
    return
  }

  pending = ''

  if (answer.trim() === '') {
    await failed($)

    return
  }

  await update($, duck, now => ({
    ...now,
    branch: [...now.branch, { question, answer: answer.trim() }],
    isThinking: false,
  }))
  await speak($, voice, unsaid, true)
}

// The engine puts a dropped prompt back in the box a moment later. Left there it
// joins the next question, and dictation only starts over an empty box.
const clearBox = async ($: EngineInterface, sent: string) => {
  for (let i = 0; i < 20; i += 1) {
    const { text } = await $.prompt.read()

    if (text.trim() === sent.trim()) {
      await $.prompt.fill({ text: '' })

      return
    }

    await $.clock.sleep(50)
  }
}

/** Stops, with a last word when that ends a talk. */
const leave = async (
  $: EngineInterface,
  last: 'bye' | 'quiet' = 'bye',
  isResting = false,
) => {
  const { isListening } = await read($, duck)
  await stop($, isResting)

  if (isListening) {
    await say($, await oneOf($, manners[last]))
    isLeaving = true
  }
}

const back = async ($: EngineInterface, isResting = false) => {
  await stop($, isResting)
  await set($, {
    branch: [],
    sent: '',
    hasNews: false,
    problem: '',
  })
}

const up = async ($: EngineInterface) => {
  forget()
  await hush($)
  await update($, duck, now => ({
    ...now,
    branch: now.branch.slice(0, -1),
    isThinking: false,
    problem: '',
  }))
}

const mute = async ($: EngineInterface) => {
  await hush($)
  await update($, duck, now => ({ ...now, isMuted: !now.isMuted }))
}

// Leaves a draft: the person decides whether the task hears of it.
const share = async ($: EngineInterface) => {
  const { branch } = await read($, duck)

  if (branch.length > 0) {
    // All of it: going back forgets the talk, and nothing else keeps it.
    await back($)
    await $.prompt.fill({ text: `${handover(branch)}\n`, mode: 'append' })
  }
}

const open = async ($: EngineInterface) => {
  await $.ui.open({ id: PANE, title: settings.name, columns: 52, rows: 18 })
  await set($, { isOpen: true })
  void seeWaiting($)
}

/** Does one of the options, pressed in the pane or typed as a code. */
const choose = async ($: EngineInterface, key: OptionKey) => {
  if (key === 'stop') {
    await leave($)
  } else if (key === 'listen') {
    // Pressed at every turn, a greeting each time would be in the way.
    await listen($, !settings.isPressToTalk)
  } else if (key === 'send') {
    await sendDraft($)
  } else if (key === 'discard') {
    await discard($)
  } else if (key === 'edit') {
    await editByHand($)
  } else if (key === 'shorten') {
    await set($, { draft: dropLast((await read($, duck)).draft) })
    await waitToSend($)
  } else if (key === 'pair') {
    await pair($)
    await listen($, true)
  } else if (key === 'branch') {
    await set($, { aim: 'branch' })
  } else if (key === 'cancel') {
    await cancel($)
  } else if (key === 'share') {
    await share($)
  } else if (key === 'back') {
    await back($)
  } else if (key === 'up') {
    await up($)
  } else if (key === 'mute') {
    await mute($)
  } else if ((await read($, duck)).chats === null) {
    await showChats($)
  } else {
    await set($, { chats: null })
  }
}

/** What a typed code does now, by its label; undefined when it is no code. */
const typedCode = (now: Duck, text: string): string | undefined => {
  const code = now.isOpen ? codeIn(text) : undefined

  if (code === undefined) {
    return undefined
  }

  const [waiting] = now.waiting
  const picked = now.chats?.[Number(code) - 1]

  return (
    optionsOf(now, settings.hasVoice).find(one => one.letter === code)?.label ??
    (waiting && code === 'n' ? `going to ${waiting.name}` : undefined) ??
    (waiting && code === 'x' ? 'call dismissed' : undefined) ??
    (picked ? `going to ${picked.name}` : undefined) ??
    (now.chats === null ? now.points[Number(code) - 1] : undefined)
  )
}

const runCode = async ($: EngineInterface, text: string) => {
  await clearBox($, text)
  const now = await read($, duck)
  const code = codeIn(text)
  const option = optionsOf(now, settings.hasVoice).find(one => one.letter === code)
  const [waiting] = now.waiting
  const picked = now.chats?.[Number(code) - 1]
  const point = now.points[Number(code) - 1]

  if (option) {
    await choose($, option.key)
  } else if (waiting && code === 'n') {
    await goTo($, waiting)
  } else if (waiting && code === 'x') {
    await dismiss($, waiting)
  } else if (picked) {
    await goTo($, picked)
  } else if (point && now.chats === null) {
    await ask($, `${EXPLAIN} ${point}`)
  }
}

export const register: Register = (on, options) => {
  settings = settingsFrom(options)
  const { name, limit, hasVoice } = settings
  const isSiuuu = settings.detail === 'points' && limit === MAX_POINTS

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'duckie',
      description: `Talk with ${name}: ask on the side, or work on the task by voice`,
      argumentHint: '[question | together | task | summary [brief, medium, points, full] | go | voice | learn | forget | setup | mute | stop]',
      immediate: true,
    })
    place = (await $.session.root()).split('/').at(-1) ?? ''
    sessionId = await $.session.id()
    void identify($)
    $.clock.every(CALL_CHECK_MS, () => void answerCall($))
    $.clock.every(CALL_CHECK_MS, () => void seeMic($).catch(() => undefined))
    $.clock.every(WAITING_CHECK_MS, () => void seeWaiting($))
    voiceName = await chosenVoice($)
    language = await spokenLanguage($)
    const plainOnes = linesIn(language).manners
    manners = settings.hasOwnPhrases ? ownManners(options, plainOnes) : plainOnes
    // A reload loses the request and the microphone, which only the person opens.
    const before = await read($, duck)
    await set($, {
      isThinking: false,
      isSpeaking: false,
      telling: null,
      isAsking: false,
      isListening: false,
      aim: 'branch',
      isPairing: false,
      isWorking: false,
      draft: '',
      delivery: 'none',
      doing: '',
      micAt: null,
      ears: 'off',
      chats: null,
      waiting: [],
      voiceprint: '',
      ignored: 0,
      isLifted: false,
      enrol: null,
      problem: '',
    })
    const reopen = await toReopen($)

    if (before.isListening && !settings.isHandsFree && !reopen) {
      await set($, { problem: RELOADED })
    }
    await update($, live, () => '')
    await release($)

    if (before.draft !== '') {
      await $.prompt.fill({ text: before.draft, mode: 'append' })
    }

    mayListenAlone = e.isInteractive

    if (e.isInteractive) {
      void open($)
    }

    if (reopen) {
      $.clock.after(0, () => void (reopen.isResting ? standBy($) : listen($)))
    }

    return next(e)
  })

  on('session.end', async ($, e, next) => {
    await stop($)

    if (e.reason === 'clear') {
      await update($, duck, now => ({
        ...START,
        isMuted: now.isMuted,
        isOpen: now.isOpen,
      }))
    }

    return next(e)
  })

  on('ui.key', { component: 'Prompt', key: 'space' }, async ($, e, next) => {
    if (!settings.isPressToTalk) {
      return next(e)
    }

    const at = await $.clock.now()

    if (!space.isWaiting()) {
      const { text } = await $.prompt.read()

      // Amid words it is a space, and while learning a voice nothing else is heard.
      if (text.trim() !== '' || (await read($, duck)).enrol !== null) {
        return next(e)
      }
    }

    space.press(at, {
      after: (ms, then) => $.clock.after(ms, then),
      twice: () => void toggleTurn($),
      typed: times => void $.prompt.fill({ text: ' '.repeat(times), mode: 'append' }),
    })

    return {}
  })

  on('ui.close', { id: PANE }, async ($, e, next) => {
    const closed = await next(e)
    await back($)
    await set($, { isOpen: false })

    return closed
  })

  on('command.run', { command: 'duckie' }, async ($, e) => {
    const typed = e.args.trim()
    const args = FORMER[typed] ?? typed
    const told = (text: string) => ({ text, isTextDisplayOnly: true as const })

    if (args === 'task') {
      await back($)

      return told('Back in the current conversation.')
    }

    const chat = /^go(?:\s+(.+))?$/.exec(args)

    if (chat) {
      await open($)

      return told(await seek($, chat[1] ?? '', ENGLISH))
    }

    if (args === 'stop') {
      await leave($)

      return told(`${name} stopped talking and listening.`)
    }

    if (args === 'mute') {
      await mute($)
      const { isMuted } = await read($, duck)

      return told(isMuted ? `${name} is muted.` : `${name} speaks again.`)
    }

    const wanted = /^voice(?:\s+(\S+))?$/.exec(args)

    if (args === 'setup' || (wanted?.[1] && VOICE_NAME.test(wanted[1]))) {
      if (isInstalling) {
        return told('An installation is already running.')
      }

      const name = wanted?.[1] ?? voiceName
      $.clock.after(0, () => void install($, name))

      return told(
        `Preparing ${name === '' ? `a light voice (${language})` : `the voice ${name}`}. ` +
          'I will tell you when it is ready.',
      )
    }

    if (wanted) {
      return told(await aboutVoices($, wanted[1] ?? ''))
    }

    await open($)

    if (args === 'learn') {
      $.clock.after(0, () => void learn($))

      return told(`${name} will ask you for a few short phrases. Say "cancel" to stop.`)
    }

    if (args === 'forget') {
      await tell($, { type: 'forget' })

      return told(`${name} is forgetting your voice.`)
    }

    const summary = /^summary(?:\s+(\S+))?$/.exec(args)

    if (summary && (summary[1] === undefined || isDetail(summary[1]))) {
      const detail = isDetail(summary[1]) ? summary[1] : settings.detail

      if ((await read($, duck)).report === '') {
        return told('There is no task to sum up yet.')
      }

      $.clock.after(0, () => void summarize($, detail))

      return told(detail === 'full' ? `${name} is reading it all.` : `${name} is summing up.`)
    }

    if (args === 'together') {
      await pair($)
      void listen($, true)

      return told(
        `What you say goes to the current conversation. Say "I have a question" to ask on the side and "close the microphone" to finish.`,
      )
    }

    if (args === '') {
      void listen($, true)
    } else {
      // The answer itself tells them it is there.
      void listen($)
      $.clock.after(0, () => void ask($, args))
    }

    return told(
      `Talk with ${name}: it answers when you pause. /duckie stop stops it and /duckie task returns to the current conversation. Say "let's work together" to talk to the current conversation.`,
    )
  })

  on('prompt.submit', async ($, e, next) => {
    const kind = e.origin.kind

    const now = await read($, duck)
    // An attached background session may not attest the person's Enter.
    const isPerson =
      kind === 'composer' || kind === 'bridge' || kind === 'unclassified'
    const chosen =
      isPerson && !e.command && !e.isMeta && !e.attachments?.length
        ? typedCode(now, e.text)
        : undefined

    if (chosen !== undefined) {
      $.clock.after(0, () => void runCode($, e.text))

      return { drop: `${name}: ${chosen}` }
    }

    const isForDuck =
      isPerson && !e.command && !e.isMeta && now.isListening && now.aim === 'branch'

    if (!isForDuck) {
      return next(e)
    }

    if (e.attachments?.length) {
      return {
        drop: `${name} sees no images. Use /duckie task to send it to the current conversation.`,
      }
    }

    // Runs past this hook, so the prompt does not wait on the model.
    $.clock.after(0, () => void follow($, e.text))
    $.clock.after(0, () => void clearBox($, e.text))

    return {
      drop:
        spokenOrder(e.text) === undefined && beforeWait(e.text) === undefined
          ? `${name} answers on the side; the current conversation does not see it.`
          : `${name} is on it.`,
    }
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      turn = e.turnId
      await busy($, true)
    }

    return next(e)
  })

  // What Claude is on, so a long silence does not look like a stuck duck.
  on('tool.call', async ($, e, next) => {
    if (e.agentId === undefined) {
      void set($, { doing: doingOf(e) })
    }

    return next(e)
  })

  // A question on screen would leave someone who is only listening waiting.
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    if (e.agentId !== undefined) {
      return next(e)
    }

    try {
      const now = await set($, { isAsking: true })

      if (!isByVoice(now)) {
        if (now.isPairing) {
          const lines = linesIn(language)
          const asked = e.questions
            .map(one => `${one.question} ${one.options.map(o => o.label).join(`, ${lines.or} `)}.`)
            .join(' ')
          $.clock.after(0, () => void say($, `${lines.choose} ${asked}`))
        }

        return await next(e)
      }

      // On screen all the while: whichever comes first answers.
      const onScreen = next(e)
      const aloud = askQuestions($, e.questions, onScreen).then(answers =>
        answers === undefined
          ? onScreen
          : ({ result: { questions: e.questions, answers } } as Awaited<typeof onScreen>),
      )

      return await Promise.race([onScreen, aloud])
    } finally {
      await set($, { isAsking: false })
    }
  })

  on('classic.PermissionRequest', async ($, e, next) => {
    const answer = await next(e)

    // Only what still reaches the person: a hook may have decided already.
    if (answer.decision === undefined && e.tool_name !== 'AskUserQuestion') {
      const now = await set($, { isAsking: true })

      if (isByVoice(now)) {
        const said = await askPermission($, e.tool_name, e.tool_input, next.signal).catch(
          () => void say($, linesIn(language).permission(e.tool_name)),
        )

        if (said !== undefined) {
          await set($, { isAsking: asks.length > 0 })

          return { ...answer, decision: { behavior: said } }
        }
      } else if (now.isPairing) {
        $.clock.after(0, () => void say($, linesIn(language).permission(e.tool_name)))
      }
    }

    return answer
  })

  // However a tool ends, the question about it is over.
  on('classic.PostToolUse', async ($, e, next) => {
    dropPermissions(e.tool_name, e.tool_input)
    await answered($)

    return next(e)
  })
  on('classic.PostToolUseFailure', async ($, e, next) => {
    dropPermissions(e.tool_name, e.tool_input)
    await answered($)

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)

    if (e.agentId === undefined) {
      turn = undefined
      dropPermissions()
      await answered($)
      await busy($, false)

      if (!hasTitle) {
        void identify($)
      }
    }

    if (e.agentId === undefined && e.reason === 'answer' && e.answer !== '') {
      const { isOpen, aim, isPairing, enrol } = await update($, duck, old => ({
        ...old,
        report: e.answer,
        // Something asked in passing gives way to what Claude says.
        branch: old.isPairing && old.aim === 'task' ? [] : old.branch,
      }))

      // Nothing talks over the phrase it is asking for.
      if (enrol !== null) {
        await set($, { hasNews: true })
      } else if (isOpen && e.answer.length >= LONG_REPLY) {
        $.clock.after(0, () => void summarize($))
      } else if (isPairing && aim === 'task') {
        $.clock.after(0, () => void say($, e.answer))
      } else if (isPairing) {
        await set($, { hasNews: true })
      }
    }

    return done
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const now = await read($, duck)
    const last = now.branch.at(-1)
    const trail = ['Current conversation', ...now.branch.map(one => short(one.question, 18))]
    const mood = moodOf(now)
    const status = statusOf(now, name)
    const { left, isHeld: hasTime } = await read($, count)

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column">
          {status.tone === 'subtle' ? (
            <Text bold dimColor>{status.text}</Text>
          ) : (
            <Text bold color={status.tone}>{status.text}</Text>
          )}
          <Text dimColor>What you {now.isListening ? 'say or type' : 'type'} goes to: {status.goesTo}</Text>
        </Box>
        <Box gap={2}>
          {settings.isAnimated && now.isListening && now.ears !== 'off' && now.ears !== 'loading' && (
            <Box mono flexDirection="column">
              {drawWaves(await read($, wave)).map(line => (
                <Text color="success">{line}</Text>
              ))}
            </Box>
          )}
          <Box mono flexDirection="column">
            {drawDuck(mood, settings.isAnimated ? await read($, tick) : 0).map(
              line => (
                <Text color="warning">
                  <Text color={mood === 'asking' ? 'error' : 'success'}>
                    {line.slice(0, 2)}
                  </Text>
                  {line.slice(2)}
                </Text>
              ),
            )}
          </Box>
          <Box flexDirection="column">
            <Text bold>{name}</Text>
            <Text dimColor={mood === 'idle' || mood === 'asleep'}>
              {MOOD_TEXT[mood]}
            </Text>
            {now.isListening && now.ears !== 'off' && now.sound && !now.sound.isStranger && (
              <Text dimColor>
                {now.sound.isVoice ? 'voice' : 'ignored'} {now.sound.level} dB
                {' '}(min. {settings.minLevel})
              </Text>
            )}
            {now.ears !== 'off' && now.sound?.isStranger && (
              <Text dimColor>ignored, not your voice</Text>
            )}
            {isSiuuu && <Text color="success">SIUUU!</Text>}
          </Box>
        </Box>

        {now.branch.length > 0 && (
          <Text dimColor>{trail.slice(-4).join(' › ')}</Text>
        )}
        {settings.isPressToTalk && !now.isListening && (
          <Text dimColor>Tap the space bar twice, quickly, to talk, and twice again to send.</Text>
        )}
        {now.problem !== '' && <Text color="error">{now.problem}</Text>}
        {now.enrol !== null && (
          <Box flexDirection="column">
            <Text bold color="warning">
              Learning your voice · {now.enrol.step} of {now.enrol.total} · {now.enrol.style}
            </Text>
            <Text>{linesIn(language).enrolAsk(now.enrol.step, now.enrol.style)}</Text>
            <Text dimColor>Say "cancel" to stop. No audio or words are kept.</Text>
          </Box>
        )}
        {settings.isFiltering && now.voiceprint === 'none' && now.enrol === null && (
          <Text color="warning">
            Voice filter is on, but no voice is learned, so every voice is heard. Say "learn my voice".
          </Text>
        )}
        {now.isLifted && (
          <Text color="warning">
            Every voice gets through. Nothing is allowed by voice unless it is surely yours.
          </Text>
        )}
        {now.ignored >= 3 && now.enrol === null && (
          <Text color="warning">If it is you, say "it's me, {name}, let me in".</Text>
        )}
        {now.hasNews && (
          <Text color="success">The current conversation has a new summary.</Text>
        )}

        {now.isWorking && (
          <Text dimColor>
            Claude is working{settings.isAnimated ? ` · ${elapsed((await $.clock.now()) - now.workingSince)}` : ''}
            {now.doing === '' ? '' : ` · ${now.doing}`}
          </Text>
        )}

        {now.isListening && now.aim === 'task' && now.draft === '' && (await read($, live)) === '' && (
          <Box gap={1}>
            <Box mono><Text dimColor>{drawNest(0)}</Text></Box>
            <Text dimColor>
              {hasTime ? 'Take your time: I wait for your words' : 'Empty: what you say gathers here'}
            </Text>
          </Box>
        )}

        {now.draft === '' && (await read($, live)) !== '' && (
          <Text dimColor>{await read($, live)}…</Text>
        )}

        {now.draft !== '' && (
          <Box flexDirection="column">
            <Box gap={1}>
              <Box mono><Text color="warning">{drawNest(now.draft.split(' ').length)}</Text></Box>
              <Text bold color="warning">Not sent yet · {now.draft.split(' ').length} words</Text>
            </Box>
            <Text>
              {now.draft.length > 300 ? `…${now.draft.slice(-300)}` : now.draft}
              {(await read($, live)) !== '' && <Text dimColor> {await read($, live)}…</Text>}
            </Text>
            {left === 0 && (
              <Text dimColor>
                I send it after {(settings.sendPause * (hasTime ? HELD_TIMES : 1)) / 1000} s of silence, or say "send it"
              </Text>
            )}
          </Box>
        )}

        {left > 0 && (
          <Text color={hasTime ? 'warning' : undefined} dimColor={!hasTime}>
            {now.draft === '' ? 'I answer' : 'I send it'} in {left} s. Go on, or say "wait" for {hasTime ? 'the full time again' : 'more time'}
          </Text>
        )}

        {now.aim === 'task' && now.sent !== '' && (
          <Box flexDirection="column">
            {now.delivery === 'waiting' ? (
              <Text color="warning">◌ Waiting for Claude to read it, between steps</Text>
            ) : (
              now.delivery === 'taken' && <Text color="success">✓ Claude has it</Text>
            )}
            <Text dimColor>Sent: {short(now.sent, 120)}</Text>
          </Box>
        )}

        {last ? (
          <Box flexDirection="column">
            <Text bold>{last.question}</Text>
            <Text>{last.answer}</Text>
          </Box>
        ) : now.recap !== '' ? (
          <Text>{now.recap}</Text>
        ) : now.points.length === 0 ? (
          <Text dimColor>
            {now.report.length >= LONG_REPLY
              ? 'The whole reply is in the conversation. Ask me about any part.'
              : 'When a long task ends, I tell you what matters.'}
          </Text>
        ) : (
          <Box flexDirection="column">
            {now.points.map((point, i) => (
              <Button
                key={`point-${i + 1}`}
                hotkey={String(i + 1)}
                plain
                label={point}
                onPress={() => ask($, `${EXPLAIN} ${point}`)}
              />
            ))}
          </Box>
        )}

        {now.waiting.length > 0 && (
          <Box flexDirection="column">
            {now.waiting.map((chat, i) => (
              <Box key={`row-${chat.id}`} gap={1}>
                <Button
                  key={`waiting-${chat.id}`}
                  hotkey={i === 0 ? 'n' : undefined}
                  label={`"${short(chat.name, 26)}" needs you`}
                  onPress={() => goTo($, chat)}
                />
                <Button
                  key={`dismiss-${chat.id}`}
                  hotkey={i === 0 ? 'x' : undefined}
                  label="✕"
                  onPress={() => dismiss($, chat)}
                />
              </Box>
            ))}
          </Box>
        )}

        <Box flexDirection="column">
          {optionsOf(now, hasVoice).map(({ key, letter, label }) => (
            <Button key={key} hotkey={letter} plain label={label} onPress={() => choose($, key)} />
          ))}
          <Text dimColor>
            {e.props.isFocused
              ? 'Press the letter of an option'
              : 'Click, or type d and the letter: dt, dw, do…'}
          </Text>
        </Box>
        {now.chats !== null && (
          <Box flexDirection="column">
            <Text bold>{now.chats.length === 0 ? 'No other chats' : 'Go to another chat'}</Text>
            {now.chats.map((chat, i) => (
              <Button
                key={`chat-${chat.id}`}
                hotkey={String(i + 1)}
                plain
                label={[chat.name, chat.folder, CHAT_STATE[chat.state]]
                  .filter((part, i, all) => part !== '' && all.indexOf(part) === i)
                  .join(' · ')}
                onPress={() => goTo($, chat)}
              />
            ))}
          </Box>
        )}
      </Box>
    )
  })
}
