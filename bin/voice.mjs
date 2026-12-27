// Duckie's ears and mouth: a local process that listens to the microphone,
// notices when the person stops talking, transcribes what they said, and speaks.
//
// It reads one JSON object per line and answers the same way:
//   in:  { type: 'listen', on }  { type: 'say', id, text, isLast }  { type: 'hush' }
//        { type: 'busy', on }  { type: 'standby' }
//        `intro` on a 'say' is spoken first when another session's duck spoke last.
//   out: ready | listening | hearing | heard { text, level } | quiet { level } | spoken { id } | idle
//        taken { name } | error { message } | standby | woken { text }
//
// On standby it only waits to be called by its name: nothing else it hears is
// told to anyone.
//
// No audio is stored or leaves this machine.
import { spawn } from 'node:child_process'
import { createReadStream, createWriteStream, existsSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

import { createFlock } from './flock.mjs'
import { afterWake, barOf, decibels, isEcho, isInterruption, isWords, sentences } from './speech.mjs'
import { folderOf, installedFor, packed, voicesIn } from './voices.mjs'

const HOME = process.env.DUCKIE_HOME ?? join(homedir(), '.local/share/duckie')
const MIC_RATE = 16_000
// Silero reads 32 ms at a time.
const WINDOW = 512
// How long a sound must stay loud enough to be someone talking. A knock is loud
// but over in a moment. Cutting the duck off takes more than answering it does.
// How often the waves of the pane move: four times a second.
const WAVE_WINDOWS = Math.ceil((0.25 * MIC_RATE) / WINDOW)
// How long to wait before writing the words again, at the least, and how many
// times what the last one took, so a slow computer still keeps up.
const LIVE_MS = 500
const LIVE_REST = 3
const WAVE_BARS = 4
const TALK_WINDOWS = Math.ceil((0.2 * MIC_RATE) / WINDOW)
const INTERRUPT_WINDOWS = Math.ceil((0.5 * MIC_RATE) / WINDOW)
// Sound from before speech was noticed: it keeps the first syllable, and short
// phrases transcribe better with some quiet ahead of them.
const LEAD_SAMPLES = MIC_RATE * 0.6
const FORGOTTEN_MIC_MS = 180_000
const UNUSED_MS = 60_000
// A call comes first in a phrase: no need to transcribe all a television says.
const CALL_SAMPLES = MIC_RATE * 6
const STUCK_MS = 120_000

const arg = (name, fallback) => {
  const value = Number(process.argv[process.argv.indexOf(`--${name}`) + 1])

  return process.argv.includes(`--${name}`) && Number.isFinite(value)
    ? value
    : fallback
}

const word = (name, fallback) =>
  process.argv.includes(`--${name}`)
    ? process.argv[process.argv.indexOf(`--${name}`) + 1]
    : fallback

const speed = Math.min(2, Math.max(0.5, arg('speed', 1)))
const pause = Math.min(3, Math.max(0.4, arg('pause', 1)))

// Sounds under this many dBFS are not the person: another room, the street.
const minLevel = Math.min(-10, Math.max(-90, arg('min-level', -45)))

const tell = message => process.stdout.write(`${JSON.stringify(message)}\n`)
const fail = error => tell({ type: 'error', message: String(error?.message ?? error) })

const models = join(HOME, 'models')
const voices = join(models, 'voices')
const language = word('language', 'en')

const folders = existsSync(voices) ? readdirSync(voices).sort() : []
const chosen = word('voice', '')
/** The chosen voice, else one that speaks the language, else any. */
const wanted = folders.includes(folderOf(chosen))
  ? chosen
  : (installedFor(folders, language) ?? voicesIn(folders[0] ?? 'none')[0])

const paths = {
  voice: join(voices, folderOf(wanted)),
  ears: join(models, 'ears'),
  vad: join(models, 'silero_vad.onnx'),
}

let sherpa

try {
  sherpa = createRequire(join(HOME, 'runtime/package.json'))('sherpa-onnx-node')
} catch {
  tell({ type: 'error', message: 'not-installed' })
  process.exit(3)
}

if (!Object.values(paths).every(existsSync)) {
  tell({ type: 'error', message: 'not-installed' })
  process.exit(3)
}

// ---- Mouth ----

const flock = createFlock({
  home: HOME,
  id: word('session', String(process.pid)),
  name: word('name', 'Duckie'),
  onTaken: name => {
    deafen()
    tell({ type: 'taken', name })
  },
  onHushed: () => hush(),
})

const inVoice = file => join(paths.voice, file)
const engine = folderOf(wanted)
// Another voice of the folder in use is as good as none being chosen.
const sid = packed(wanted)?.pack === engine ? packed(wanted).sid : 0

const ENGINES = {
  supertonic: () => ({
    supertonic: {
      durationPredictor: inVoice('duration_predictor.int8.onnx'),
      textEncoder: inVoice('text_encoder.int8.onnx'),
      vectorEstimator: inVoice('vector_estimator.int8.onnx'),
      vocoder: inVoice('vocoder.int8.onnx'),
      ttsJson: inVoice('tts.json'),
      unicodeIndexer: inVoice('unicode_indexer.bin'),
      voiceStyle: inVoice('voice.bin'),
    },
  }),
  kokoro: () => ({
    kokoro: {
      model: inVoice('model.onnx'),
      voices: inVoice('voices.bin'),
      tokens: inVoice('tokens.txt'),
      dataDir: inVoice('espeak-ng-data'),
      lexicon: inVoice('lexicon-us-en.txt'),
      lang: 'es',
    },
  }),
  piper: () => ({
    vits: {
      model: inVoice(readdirSync(paths.voice).find(file => file.endsWith('.onnx')) ?? 'missing.onnx'),
      tokens: inVoice('tokens.txt'),
      dataDir: inVoice('espeak-ng-data'),
    },
  }),
}

const mouth = sherpa.OfflineTts.createAsync({
  model: { ...(ENGINES[engine] ?? ENGINES.piper)(), numThreads: 4, provider: 'cpu' },
})

// Supertonic talks slowly, and past five steps it only gets later, not clearer.
const request = text =>
  engine === 'supertonic'
    ? {
        text,
        generationConfig: { sid, speed: speed * 1.1, numSteps: 5, extra: { lang: language } },
      }
    : { text, sid, speed }

let player = null
let saying = { id: null, text: '' }
let lastSpokeAt = 0
// When the last piece of a reply came: one that never ends must not keep the turn.
let lastPieceAt = 0
// Ids grow: a piece of a reply already cut off is dropped.
let endedId = 0
let lastSaid = ''
let queue = Promise.resolve()

const openSpeaker = rate =>
  process.env.DUCKIE_SPEAKER_FILE
    ? { sink: createWriteStream(process.env.DUCKIE_SPEAKER_FILE), kill() {} }
    : (() => {
        const child = spawn(
          'aplay',
          ['-q', '-t', 'raw', '-f', 'S16_LE', '-r', String(rate), '-c', '1', '-'],
          { stdio: ['pipe', 'ignore', 'ignore'] },
        )
        child.on('error', fail)

        return { sink: child.stdin, child, kill: () => child.kill() }
      })()

const pcm = samples => {
  const bytes = Buffer.alloc(samples.length * 2)
  samples.forEach((sample, i) =>
    bytes.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32767), i * 2),
  )

  return bytes
}

const hush = () => {
  const { id } = saying
  saying = { id: null, text: '' }
  player?.kill()
  player = null
  flock.yieldFloor()

  if (id !== null) {
    endedId = id
    lastSpokeAt = Date.now()
    tell({ type: 'spoken', id })
  }
}

const say = ({ id, text, isLast, intro }) => {
  if (id <= endedId) return

  if (saying.id !== id) {
    hush()
    saying = { id, text: '' }
  }

  lastPieceAt = Date.now()
  queue = queue
    .then(async () => {
      const voice = await mouth

      if (!(await flock.takeFloor(() => saying.id === id))) return
      // In a conversation the person knows who is answering.
      const isStranger = saying.text === '' && flock.spokeLast() && mic === null
      const all = intro && isStranger ? `${intro} ${text}` : text
      saying.text += ` ${all}`
      lastSaid = saying.text
      flock.announce(all)

      for (const sentence of sentences(all)) {
        if (saying.id !== id) return
        const audio = await voice.generateAsync(request(sentence))
        if (saying.id !== id) return
        player ??= openSpeaker(voice.sampleRate)
        // A player that dies must not take the process with it.
        if (player.sink.listenerCount('error') === 0) player.sink.on('error', () => {})
        player.sink.write(pcm(audio.samples))
        player.sink.write(Buffer.alloc(Math.round(voice.sampleRate * 0.18) * 2))
      }

      if (!isLast || saying.id !== id) return
      const ending = player
      const done = () => {
        if (saying.id === id) {
          player = null
          hush()
        }
      }

      if (!ending) return done()
      ;(ending.child ?? ending.sink).once('close', done)
      ending.sink.end()
    })
    .catch(fail)
}

// ---- Ears ----

let ears = null
let mic = null
let lastHeardAt = 0
// The task is running: silence is waiting, not a forgotten microphone.
let isBusy = false
// With no hands to open the microphone again, it rests instead of closing.
const isHandsFree = process.argv.includes('--hands-free')
const callName = word('call-name', 'Duckie')
let isStandby = false

const loadEars = () =>
  (ears ??= sherpa.OfflineRecognizer.createAsync({
    featConfig: { sampleRate: MIC_RATE, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: join(paths.ears, 'encoder.int8.onnx'),
        decoder: join(paths.ears, 'decoder.int8.onnx'),
        joiner: join(paths.ears, 'joiner.int8.onnx'),
      },
      tokens: join(paths.ears, 'tokens.txt'),
      modelType: 'nemo_transducer',
      numThreads: 4,
      provider: 'cpu',
    },
  }))

const transcribe = async samples => {
  const recognizer = await loadEars()
  const stream = recognizer.createStream()
  stream.acceptWaveform({ sampleRate: MIC_RATE, samples })

  return (await recognizer.decodeAsync(stream)).text.trim()
}

const join32 = (chunks, size) => {
  const all = new Float32Array(size)
  let at = 0
  for (const chunk of chunks) {
    all.set(chunk, at)
    at += chunk.length
  }

  return all
}

const openMic = () => {
  if (process.env.DUCKIE_MIC_FILE) {
    const source = createReadStream(process.env.DUCKIE_MIC_FILE)

    return { source, kill: () => source.destroy() }
  }

  const child = spawn(
    'arecord',
    ['-q', '-t', 'raw', '-f', 'S16_LE', '-r', String(MIC_RATE), '-c', '1', '-'],
    { stdio: ['ignore', 'pipe', 'ignore'] },
  )

  return { source: child.stdout, child, kill: () => child.kill() }
}

const deafen = () => {
  const old = mic
  mic = null
  flock.dropEars()
  old?.kill()
}

const standBy = () => {
  isStandby = true
  if (mic?.source) tell({ type: 'standby' })
  else void listen().catch(fail)
}

const attend = () => {
  isStandby = false
  lastHeardAt = Date.now()
  if (mic?.source) tell({ type: 'listening' })
  else void listen().catch(fail)
}

const listen = async () => {
  if (mic) return
  const mine = (mic = { kill() {} })
  lastHeardAt = Date.now()
  await loadEars()
  // Turned off while the model loaded.
  if (mic !== mine) return

  if (!(await flock.takeEars())) {
    if (mic === mine) mic = null
    tell({ type: 'error', message: 'no-microphone' })
    return
  }

  if (mic !== mine) {
    if (mic === null) flock.dropEars()
    return
  }

  const vad = new sherpa.Vad(
    {
      sileroVad: {
        model: paths.vad,
        threshold: 0.5,
        minSpeechDuration: 0.25,
        minSilenceDuration: pause,
        maxSpeechDuration: 45,
        windowSize: WINDOW,
      },
      sampleRate: MIC_RATE,
      numThreads: 1,
      provider: 'cpu',
    },
    60,
  )
  const opened = openMic()
  Object.assign(mine, opened)
  opened.child?.on('error', fail)
  opened.child?.on('exit', () => {
    if (mic === mine) {
      mic = null
      tell({ type: 'error', message: 'no-microphone' })
    }
  })

  let rest = Buffer.alloc(0)
  let talk = []
  let size = 0
  let isTalking = false
  let isShown = false
  let levels = []
  let overlapped = null
  let peak = -100
  let peeks = 0
  let still = WAVE_BARS
  let isChecking = false
  let phrase = 0
  let isWriting = false
  let writeAt = 0
  let doubts = 0
  let work = Promise.resolve()
  lastHeardAt = Date.now()

  /** On standby: wakes when called, and forgets the rest. */
  const called = async (samples, over, loud) => {
    if (loud < TALK_WINDOWS) return
    const start = await transcribe(samples.slice(0, CALL_SAMPLES))
    if (afterWake(start, callName) === undefined) return
    if (over !== null && isEcho(start, over)) return
    const text = samples.length > CALL_SAMPLES ? await transcribe(samples) : start
    if (mic !== mine || !isStandby) return
    isStandby = false
    lastHeardAt = Date.now()
    hush()
    flock.hushOthers()
    tell({ type: 'woken', text: afterWake(text, callName) ?? '' })
  }

  const heard = async (samples, over, loud, level) => {
    if (isStandby) return called(samples, over, loud)
    const isLoud = loud >= (over === null ? TALK_WINDOWS : INTERRUPT_WINDOWS)
    const text = isLoud ? await transcribe(samples) : ''
    const isPerson =
      over === null ? isWords(text) : isInterruption(text) && !isEcho(text, over)

    if (mic !== mine) return

    if (!isPerson) {
      tell({ type: 'quiet', level })
      return
    }

    lastHeardAt = Date.now()
    hush()
    flock.hushOthers()
    tell({ type: 'heard', text, level })
  }

  // Someone talking over the duck: it yields once their words are not its own.
  // A word cut in half reads as another, so a single check proves nothing.
  const interrupt = async (samples, over) => {
    isChecking = true

    try {
      const text = await transcribe(samples)
      doubts = isInterruption(text) && !isEcho(text, over) ? doubts + 1 : 0

      if (mic === mine && doubts >= 2) {
        hush()
        flock.hushOthers()
      }
    } finally {
      isChecking = false
    }
  }

  // The words so far, while they talk. Only to be seen: the ones that count are
  // those of the whole phrase, and one that has ended shows no more of these.
  const write = async samples => {
    const mineIs = phrase
    const startedAt = Date.now()
    isWriting = true

    try {
      const text = await transcribe(samples)
      if (mic === mine && phrase === mineIs && isWords(text)) tell({ type: 'partial', text })
    } finally {
      isWriting = false
      writeAt = Date.now() + Math.max(LIVE_MS, (Date.now() - startedAt) * LIVE_REST)
    }
  }

  // How loud it is right now, while they talk. Not over a duck, whose own voice
  // would look like theirs; and silence only until every bar is flat.
  const wave = level => {
    peak = Math.max(peak, level)
    peeks += 1
    if (peeks < WAVE_WINDOWS) return
    const isDuck = saying.id !== null || flock.heard() !== null
    const next = isDuck ? 0 : barOf(peak, minLevel)
    still = next > 0 ? 0 : still + 1
    if (still <= WAVE_BARS) tell({ type: 'wave', bar: next })
    peak = -100
    peeks = 0
  }

  const step = window => {
    const level = decibels(window)
    vad.acceptWaveform(window)
    talk.push(window)
    levels.push(level)
    if (!isStandby) wave(level)
    size += window.length

    if (!vad.isDetected() && !isTalking) {
      while (size - talk[0].length > LEAD_SAMPLES) {
        size -= talk.shift().length
        levels.shift()
      }
    }

    if (vad.isDetected() && !isTalking) {
      isTalking = true
      const isOver = saying.id !== null || Date.now() - lastSpokeAt < 400
      overlapped = isOver ? lastSaid : flock.heard()
    }

    const loud = levels.filter(level => level >= minLevel).length

    if (!isStandby && isTalking && !isShown && overlapped === null && loud >= TALK_WINDOWS) {
      isShown = true
      tell({ type: 'hearing' })
    }

    if (isShown && vad.isDetected() && !isWriting && Date.now() >= writeAt) {
      void write(join32(talk, size)).catch(fail)
    }

    const inAir = saying.id !== null ? saying.text : flock.heard()

    if (!isStandby && isTalking && inAir !== null && !isChecking && loud >= INTERRUPT_WINDOWS) {
      overlapped = inAir
      void interrupt(join32(talk, size), inAir).catch(fail)
    }

    while (!vad.isEmpty()) {
      vad.pop()
      const samples = join32(talk, size)
      const over = overlapped
      phrase += 1
      // The voice itself, without the pauses around it.
      const sorted = levels.sort((a, b) => b - a)
      const level = Math.round(sorted[Math.floor(sorted.length * 0.2)] ?? -100)
      talk = []
      size = 0
      levels = []
      isTalking = false
      isShown = false
      overlapped = null
      doubts = 0
      work = work.then(() => heard(samples, over, loud, level)).catch(fail)
    }
  }

  opened.source.on('error', fail)
  opened.source.on('data', data => {
    if (mic !== mine) return
    rest = Buffer.concat([rest, data])

    while (rest.length >= WINDOW * 2) {
      const window = new Float32Array(WINDOW)
      for (let i = 0; i < WINDOW; i += 1) window[i] = rest.readInt16LE(i * 2) / 32768
      rest = rest.subarray(WINDOW * 2)
      step(window)
    }
  })
  tell({ type: isStandby ? 'standby' : 'listening' })
}

// ---- Life ----

let lastUsedAt = Date.now()

setInterval(() => {
  const now = Date.now()

  if (saying.id !== null && player === null && now - lastPieceAt > STUCK_MS) hush()

  if (saying.id !== null || (isBusy && mic)) {
    lastUsedAt = now
    lastHeardAt = now
  } else if (mic) {
    lastUsedAt = now

    // A forgotten microphone goes off by itself.
    if (!isStandby && now - lastHeardAt > FORGOTTEN_MIC_MS) {
      if (isHandsFree) {
        isStandby = true
      } else {
        deafen()
      }

      tell({ type: 'idle' })
    }
  } else if (now - lastUsedAt > UNUSED_MS) {
    process.exit(0)
  }
}, 1000)

const quit = () => {
  deafen()
  saying = { id: null, text: '' }
  player?.kill()
  process.exit(0)
}

for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, quit)
process.stdout.on('error', quit)

const lines = createInterface({ input: process.stdin })
lines.on('close', quit)
lines.on('line', line => {
  lastUsedAt = Date.now()

  try {
    const message = JSON.parse(line)
    if (message.type === 'say') say(message)
    else if (message.type === 'hush') hush()
    else if (message.type === 'busy') isBusy = message.on
    else if (message.type === 'listen' && message.on) attend()
    else if (message.type === 'standby') standBy()
    else if (message.type === 'listen') deafen()
  } catch (error) {
    fail(error)
  }
})

mouth.then(() => tell({ type: 'ready' }), fail)
