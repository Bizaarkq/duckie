// node --test bin/voice.test.mjs
// The helper itself, against stand-ins for the models: a phrase is a stretch of
// one sample value, whose thousands say who speaks and the rest what is said.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { after, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

import { MODEL, readPrint, writePrint } from './speaker.mjs'

const OWNER = 3000
const STRANGER = 6000
const COLD = 9000 // the owner, unwell: alike enough for words, not for more
const FAINT = 12000
const TEXTS = [
  'Agregá un test', 'Sí, permitilo', 'Hola, Duckie', 'No', 'Soy yo, Duckie, dejame pasar',
  'Cancelar', 'Borrá todo',
]
const [ADD, ALLOW, CALL, NO, RESCUE, CANCEL, ERASE] = TEXTS.keys()
const VOICES = { 3: [1, 0], 6: [0, 1], 9: [0.5, 0.866], 12: [0.3, 0.954] }

const FAKE = `
const VOICES = ${JSON.stringify(VOICES)}
const TEXTS = ${JSON.stringify(TEXTS)}
const code = samples => Math.round(samples.reduce((top, one) => Math.max(top, Math.abs(one)), 0) * 32768)
const stream = () => ({ acceptWaveform({ samples }) { this.code = code(samples) }, inputFinished() {} })
exports.Vad = class {
  found = []
  active = false
  acceptWaveform(window) {
    const sounds = code(window) > 0
    if (this.active && !sounds) this.found.push(1)
    this.active = sounds
  }
  isDetected() { return this.active }
  isEmpty() { return this.found.length === 0 }
  pop() { this.found.shift() }
}
exports.OfflineRecognizer = {
  createAsync: async () => ({ createStream: stream, decodeAsync: async one => ({ text: TEXTS[one.code % 1000] }) }),
}
exports.OfflineTts = {
  createAsync: async () => ({ sampleRate: 16000, generateAsync: async () => ({ samples: new Float32Array(160) }) }),
}
exports.SpeakerEmbeddingExtractor = class {
  createStream() { return stream() }
  isReady() { return true }
  compute(one) { return Float32Array.from(VOICES[Math.floor(one.code / 1000)]) }
}
`

const running = []
after(() => running.forEach(({ child, home, close }) => {
  close()
  child.kill()
  rmSync(home, { recursive: true, force: true })
}))

const helper = async ({ flags = ['--voice-filter'], print = true, hasModel = true } = {}) => {
  const home = mkdtempSync(join(tmpdir(), 'dk-'))
  const module = join(home, 'runtime/node_modules/sherpa-onnx-node')
  mkdirSync(module, { recursive: true })
  mkdirSync(join(home, 'models/voices/es_AR-x-low'), { recursive: true })
  mkdirSync(join(home, 'models/ears'))
  writeFileSync(join(home, 'models/silero_vad.onnx'), '')
  writeFileSync(join(home, 'runtime/package.json'), '{}')
  writeFileSync(join(module, 'index.js'), FAKE)
  if (hasModel) writeFileSync(join(home, 'models', MODEL.file), '')
  if (print) writePrint(home, [Float32Array.from(VOICES[3])])
  const fifo = join(home, 'mic')
  execFileSync('mkfifo', [fifo])
  const child = spawn('node', [fileURLToPath(new URL('./voice.mjs', import.meta.url)), ...flags], {
    stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, DUCKIE_HOME: home, DUCKIE_MIC_FILE: fifo, DUCKIE_SPEAKER_FILE: join(home, 'spk') },
  })
  let mic
  running.push({ child, home, close: () => mic?.destroy() })
  const told = []
  createInterface({ input: child.stdout }).on('line', line => {
    const message = JSON.parse(line)
    if (message.type !== 'wave') told.push(message)
  })
  let at = 0
  /** The next message of one of these types, not seen by an earlier call. */
  const next = async (...types) => {
    for (let i = 0; i < 300; i += 1) {
      const found = told.findIndex((one, n) => n >= at && types.includes(one.type))
      if (found >= 0) {
        at = found + 1

        return told[found]
      }
      await sleep(10)
    }
    assert.fail(`no ${types}: ${JSON.stringify(told)}`)
  }
  const send = message => child.stdin.write(`${JSON.stringify(message)}\n`)
  const open = async message => {
    send(message)
    mic ??= createWriteStream(fifo).on('error', () => {})
    await next('listening', 'standby')
  }
  /** Fed in pieces, as a microphone would, so checks run while it talks. */
  const speak = async (voice, text, seconds = 1.6, silence = 0.2) => {
    const bytes = Buffer.alloc(Math.round((seconds + silence) * 16_000) * 2)
    for (let i = 0; i < seconds * 16_000; i += 1) bytes.writeInt16LE(voice + text, i * 2)
    for (let i = 0; i < bytes.length; i += 3200) {
      mic.write(bytes.subarray(i, i + 3200))
      await sleep(2)
    }
  }
  const said = () => told.filter(one => one.text !== undefined).map(one => one.text)

  return { home, told, next, send, open, speak, said }
}

const LISTEN = { type: 'listen', on: true }

test('with the filter, another voice is announced without its words', async () => {
  const { open, speak, next, said, told } = await helper()
  await open(LISTEN)
  await speak(STRANGER, ERASE, 4)
  assert.equal((await next('stranger', 'heard')).type, 'stranger')
  await speak(OWNER, ADD)
  assert.deepEqual(await next('heard'), { type: 'heard', text: 'Agregá un test', level: -21, match: 'sure' })
  await speak(COLD, ADD)
  assert.equal((await next('heard')).match, 'maybe')
  // The owner's words show while they talk; a stranger's never do.
  assert.ok(!said().includes('Borrá todo'), JSON.stringify(told))
})

test('without the filter, or with nobody learned, it is as before', async () => {
  for (const options of [{ flags: [] }, { print: false }]) {
    const { open, speak, next } = await helper(options)
    await open(LISTEN)
    await speak(STRANGER, ADD)
    assert.deepEqual(await next('heard', 'stranger'), { type: 'heard', text: 'Agregá un test', level: -15 })
  }
})

test('it says whether there is a voice learned', async () => {
  for (const [print, state] of [[true, 'learned'], [false, 'none']]) {
    const { open, next } = await helper({ print })
    await open(LISTEN)
    assert.equal((await next('voiceprint')).state, state)
  }
})

test('another voice does not wake it from rest', async () => {
  const { open, speak, next, said } = await helper()
  await open({ type: 'standby' })
  await speak(STRANGER, CALL)
  assert.equal((await next('stranger', 'woken')).type, 'stranger')
  assert.deepEqual(said(), [])
  await speak(OWNER, CALL)
  assert.equal((await next('woken')).match, 'sure')
})

test('another voice does not cut the duck off', async () => {
  const { open, speak, send, next, told } = await helper()
  await open(LISTEN)
  send({ type: 'say', id: 1, text: 'Una respuesta larga.', isLast: false })
  await sleep(100)
  await speak(STRANGER, ADD, 3)
  // Over the duck it is not told as a stranger: it is mostly the duck itself.
  await next('quiet')
  assert.ok(!told.some(one => one.type === 'spoken'))
  await speak(OWNER, ADD, 3)
  await next('spoken')
})

test('a faint likeness may still say no, and allows nothing', async () => {
  const { open, speak, next } = await helper()
  await open(LISTEN)
  await speak(FAINT, ALLOW)
  assert.equal((await next('heard', 'stranger')).type, 'stranger')
  await speak(FAINT, NO)
  assert.deepEqual(await next('heard', 'stranger'), { type: 'heard', text: 'No', level: -9, match: 'low' })
})

test('rejected again and again, the rescue phrase lets every voice through, unsure', async () => {
  const { open, speak, next } = await helper()
  await open({ type: 'standby' })
  await speak(STRANGER, RESCUE)
  assert.equal((await next('stranger', 'lifted')).type, 'stranger')
  await speak(STRANGER, CALL)
  assert.equal((await next('stranger', 'lifted')).type, 'stranger')
  await speak(STRANGER, RESCUE)
  assert.equal((await next('stranger', 'lifted')).type, 'lifted')
  assert.equal((await next('woken')).match, 'low')
  await speak(STRANGER, ALLOW)
  assert.equal((await next('heard')).match, 'low')
  await speak(OWNER, ALLOW)
  assert.equal((await next('heard')).match, 'sure')
})

test('a voice is learned without a word of it being told', async () => {
  const { home, open, send, speak, next, said } = await helper({ print: false, flags: [] })
  await open(LISTEN)
  send({ type: 'enrol', on: true })
  assert.deepEqual(await next('enrol'), { type: 'enrol', step: 1, total: 6, style: 'normal' })
  await speak(OWNER, ADD)
  assert.equal((await next('enrol')).step, 2)
  await speak(STRANGER, ADD)
  assert.equal((await next('enrol')).retry, 'different')
  for (let i = 2; i <= 6; i += 1) await speak(OWNER, ALLOW)
  await next('enrolled')
  assert.deepEqual(said(), [])
  assert.equal(readPrint(home).length, 6)
  assert.equal(statSync(join(home, 'voiceprint.json')).mode & 0o777, 0o600)
  await speak(OWNER, ADD)
  assert.equal((await next('heard')).text, 'Agregá un test')
})

test('learning stops when told to, and keeps nothing', async () => {
  const { home, open, send, speak, next } = await helper({ print: false })
  await open(LISTEN)
  send({ type: 'enrol', on: true })
  await next('enrol')
  await speak(OWNER, CANCEL)
  assert.equal((await next('enrol-off', 'enrol')).type, 'enrol-off')
  assert.ok(!existsSync(join(home, 'voiceprint.json')))
})

test('without its model, learning asks for the setup', async () => {
  const { open, send, next } = await helper({ print: false, hasModel: false })
  await open(LISTEN)
  send({ type: 'enrol', on: true })
  assert.equal((await next('enrol', 'enrol-missing')).type, 'enrol-missing')
})

test('a learned voice can be forgotten', async () => {
  const { home, open, send, next } = await helper()
  await open(LISTEN)
  send({ type: 'forget' })
  await next('forgotten')
  assert.ok(!existsSync(join(home, 'voiceprint.json')))
})

test('asked to finish, it takes the words still being said and then closes', async () => {
  const { open, speak, send, next, told } = await helper({ flags: [] })
  await open(LISTEN)
  await speak(OWNER, ADD)
  await next('heard')
  // No silence after it: the person let go right as they ended.
  await speak(OWNER, ERASE, 1.6, 0)
  send({ type: 'finish' })
  assert.equal((await next('heard')).text, 'Borrá todo')
  await next('finished')
  await speak(OWNER, ADD)
  await sleep(100)
  assert.equal(told.at(-1).type, 'finished')
})

test('asked to finish with nothing said, or not open, it says so', async () => {
  const { open, send, next } = await helper({ flags: [] })
  send({ type: 'finish' })
  await next('finished')
  await open(LISTEN)
  send({ type: 'finish' })
  await next('finished')
})
