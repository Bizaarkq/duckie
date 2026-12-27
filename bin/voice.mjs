// Duckie's ears and mouth: a local process that listens to the microphone,
// notices when the person stops talking, transcribes what they said, and speaks.
//
// It reads one JSON object per line and answers the same way:
//   in:  { type: 'listen', on }  { type: 'say', id, text, isLast }  { type: 'hush' }
//        { type: 'busy', on }
//   out: ready | listening | hearing | heard { text, level } | quiet { level } | spoken { id } | idle | error { message }
//
// No audio is stored or leaves this machine.
import { spawn } from 'node:child_process'
import { createReadStream, createWriteStream, existsSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

import { decibels, isEcho, isInterruption, isWords, sentences } from './speech.mjs'

const HOME = process.env.DUCKIE_HOME ?? join(homedir(), '.local/share/duckie')
const MIC_RATE = 16_000
// Silero reads 32 ms at a time.
const WINDOW = 512
// How long a sound must stay loud enough to be someone talking. A knock is loud
// but over in a moment. Cutting the duck off takes more than answering it does.
const TALK_WINDOWS = Math.ceil((0.2 * MIC_RATE) / WINDOW)
const INTERRUPT_WINDOWS = Math.ceil((0.5 * MIC_RATE) / WINDOW)
// Sound from before speech was noticed: it keeps the first syllable, and short
// phrases transcribe better with some quiet ahead of them.
const LEAD_SAMPLES = MIC_RATE * 0.6
const FORGOTTEN_MIC_MS = 180_000
const UNUSED_MS = 60_000

const arg = (name, fallback) => {
  const value = Number(process.argv[process.argv.indexOf(`--${name}`) + 1])

  return process.argv.includes(`--${name}`) && Number.isFinite(value)
    ? value
    : fallback
}

const speed = Math.min(2, Math.max(0.5, arg('speed', 1)))
const pause = Math.min(3, Math.max(0.4, arg('pause', 1)))

// Sounds under this many dBFS are not the person: another room, the street.
const minLevel = Math.min(-10, Math.max(-90, arg('min-level', -45)))

const tell = message => process.stdout.write(`${JSON.stringify(message)}\n`)
const fail = error => tell({ type: 'error', message: String(error?.message ?? error) })

const models = join(HOME, 'models')
const voices = join(models, 'voices')
const wanted = process.argv[process.argv.indexOf('--voice') + 1]

/** The chosen voice, or whichever is installed. */
const voiceFolder = () => {
  const names = existsSync(voices) ? readdirSync(voices).sort() : []
  const name = names.includes(wanted) ? wanted : names[0]

  return join(voices, name ?? 'none')
}

const paths = {
  voice: voiceFolder(),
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

const voiceModel = readdirSync(paths.voice).find(file => file.endsWith('.onnx'))

const mouth = sherpa.OfflineTts.createAsync({
  model: {
    vits: {
      model: join(paths.voice, voiceModel ?? 'missing.onnx'),
      tokens: join(paths.voice, 'tokens.txt'),
      dataDir: join(paths.voice, 'espeak-ng-data'),
    },
    numThreads: 4,
    provider: 'cpu',
  },
})

let player = null
let saying = { id: null, text: '' }
let lastSpokeAt = 0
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

  if (id !== null) {
    endedId = id
    lastSpokeAt = Date.now()
    tell({ type: 'spoken', id })
  }
}

const say = ({ id, text, isLast }) => {
  if (id <= endedId) return

  if (saying.id !== id) {
    hush()
    saying = { id, text: '' }
  }

  saying.text += ` ${text}`
  lastSaid = saying.text
  queue = queue
    .then(async () => {
      const voice = await mouth

      for (const sentence of sentences(text)) {
        if (saying.id !== id) return
        const audio = await voice.generateAsync({ text: sentence, sid: 0, speed })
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
  old?.kill()
}

const listen = async () => {
  if (mic) return
  const mine = (mic = { kill() {} })
  lastHeardAt = Date.now()
  await loadEars()
  // Turned off while the model loaded.
  if (mic !== mine) return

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
  let isChecking = false
  let work = Promise.resolve()
  lastHeardAt = Date.now()

  const heard = async (samples, over, loud, level) => {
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
    tell({ type: 'heard', text, level })
  }

  // Someone talking over the duck: it yields once their words are not its own.
  const interrupt = async (samples, over) => {
    isChecking = true

    try {
      const text = await transcribe(samples)
      if (mic === mine && isInterruption(text) && !isEcho(text, over)) hush()
    } finally {
      isChecking = false
    }
  }

  const step = window => {
    vad.acceptWaveform(window)
    talk.push(window)
    levels.push(decibels(window))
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
      overlapped = isOver ? lastSaid : null
    }

    const loud = levels.filter(level => level >= minLevel).length

    if (isTalking && !isShown && overlapped === null && loud >= TALK_WINDOWS) {
      isShown = true
      tell({ type: 'hearing' })
    }

    if (isTalking && saying.id !== null && !isChecking && loud >= INTERRUPT_WINDOWS) {
      overlapped = saying.text
      void interrupt(join32(talk, size), saying.text).catch(fail)
    }

    while (!vad.isEmpty()) {
      vad.pop()
      const samples = join32(talk, size)
      const over = overlapped
      // The voice itself, without the pauses around it.
      const sorted = levels.sort((a, b) => b - a)
      const level = Math.round(sorted[Math.floor(sorted.length * 0.2)] ?? -100)
      talk = []
      size = 0
      levels = []
      isTalking = false
      isShown = false
      overlapped = null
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
  tell({ type: 'listening' })
}

// ---- Life ----

let lastUsedAt = Date.now()

setInterval(() => {
  const now = Date.now()

  if (saying.id !== null || (isBusy && mic)) {
    lastUsedAt = now
    lastHeardAt = now
  } else if (mic) {
    lastUsedAt = now

    // A forgotten microphone goes off by itself.
    if (now - lastHeardAt > FORGOTTEN_MIC_MS) {
      deafen()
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
    else if (message.type === 'listen' && message.on) void listen().catch(fail)
    else if (message.type === 'listen') deafen()
  } catch (error) {
    fail(error)
  }
})

mouth.then(() => tell({ type: 'ready' }), fail)
