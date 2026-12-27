// node --test bin/flock.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

import { createFlock } from './flock.mjs'
import {
  codeOf,
  folderOf,
  installedFor,
  lightestFor,
  packed,
  packedFor,
} from './voices.mjs'

const homes = []
const pair = () => {
  const home = mkdtempSync(join(tmpdir(), 'duckie-'))
  homes.push(home)
  const events = []
  const duck = id =>
    createFlock({
      home,
      id,
      name: id,
      onTaken: by => events.push(`${id} gave the microphone to ${by}`),
      onHushed: () => events.push(`${id} hushed`),
    })

  return { a: duck('a'), b: duck('b'), events }
}
const always = () => true

after(() => homes.forEach(home => rmSync(home, { recursive: true, force: true })))

test('one speaks at a time, and the next waits for the end', async () => {
  const { a, b } = pair()
  assert.equal(await a.takeFloor(always), true)
  let hasTurn = false
  const turn = b.takeFloor(always).then(() => (hasTurn = true))
  await sleep(250)
  assert.equal(hasTurn, false)
  a.yieldFloor()
  await turn
  assert.equal(hasTurn, true)
  b.yieldFloor()
})

test('a duck told to stop leaves the line', async () => {
  const { a, b } = pair()
  await a.takeFloor(always)
  let isWanted = true
  const turn = b.takeFloor(() => isWanted)
  isWanted = false
  assert.equal(await turn, false)
  a.yieldFloor()
})

test('the microphone moves to the duck that asks last', async () => {
  const { a, b, events } = pair()
  assert.equal(await a.takeEars(), true)
  assert.equal(await b.takeEars(), true)
  assert.deepEqual(events, ['a gave the microphone to b'])
  assert.equal(await a.takeEars(), true)
  a.dropEars()
})

test('the one listening knows what another says, and can hush it', async () => {
  const { a, b, events } = pair()
  await a.takeEars()
  await b.takeFloor(always)
  b.announce('Terminé la tarea.')
  await sleep(100)
  assert.match(a.heard(), /Terminé la tarea/)
  a.hushOthers()
  await sleep(100)
  assert.deepEqual(events, ['b hushed'])
  b.yieldFloor()
  await sleep(600)
  assert.equal(a.heard(), null)
  a.dropEars()
})

test('nobody listening is no trouble', async () => {
  const { a } = pair()
  await a.takeFloor(always)
  a.announce('Hola.')
  await sleep(50)
  a.yieldFloor()
})

test('a duck introduces itself only after another has spoken', () => {
  const { a, b } = pair()
  assert.equal(a.spokeLast(), false)
  assert.equal(a.spokeLast(), false)
  assert.equal(b.spokeLast(), true)
  assert.equal(b.spokeLast(), false)
})

test('packed voices share a folder, and others have their own', () => {
  assert.equal(packed('supertonic-m2').sid, 6)
  assert.equal(packed('supertonic-x9'), undefined)
  assert.equal(packed('constructor-name'), undefined)
  assert.equal(folderOf('kokoro-alex'), 'kokoro')
  assert.equal(folderOf('es_AR-daniela-high'), 'es_AR-daniela-high')
  assert.equal(packedFor('es').length, 12)
  assert.deepEqual(packedFor('zz'), [])
})

test('with none chosen, a voice of the language is taken, or its lightest', () => {
  assert.equal(installedFor(['en_US-amy-low', 'kokoro'], 'es'), 'kokoro-dora')
  assert.equal(installedFor(['en_US-amy-low', 'kokoro'], 'fr'), undefined)

  const files = [
    { name: 'es_AR-big', size: 100 },
    { name: 'es_ES-small', size: 25 },
    { name: 'en_US-tiny', size: 5 },
    { name: 'sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2', size: 90 },
  ]
  assert.equal(lightestFor(files, 'es'), 'es_ES-small')
  assert.equal(lightestFor(files, 'ja'), 'supertonic-f1')
  assert.equal(lightestFor(files, 'zz'), undefined)
})

test('a language is understood by code or by name', () => {
  assert.equal(codeOf('Español'), 'es')
  assert.equal(codeOf('es-AR'), 'es')
  assert.equal(codeOf('English'), 'en')
  assert.equal(codeOf('Português do Brasil'), 'pt')
  assert.equal(codeOf('francés'), 'fr')
  assert.equal(codeOf('Klingon'), undefined)
})

test('the helper starts with each kind of voice, none being chosen', () => {
  for (const voice of ['es_AR-daniela-high', 'kokoro', 'supertonic']) {
    const home = mkdtempSync(join(tmpdir(), 'duckie-'))
    const engine = join(home, 'runtime/node_modules/sherpa-onnx-node')
    mkdirSync(engine, { recursive: true })
    mkdirSync(join(home, 'models/voices', voice), { recursive: true })
    mkdirSync(join(home, 'models/ears'))
    writeFileSync(join(home, 'runtime/package.json'), '{}')
    writeFileSync(join(home, 'models/silero_vad.onnx'), '')
    // Any class of the engine, loading nothing.
    writeFileSync(
      join(engine, 'index.js'),
      'module.exports = new Proxy({}, { get: () => class { static async createAsync() { return new this() } } })',
    )
    const run = spawnSync(process.execPath, [join(import.meta.dirname, 'voice.mjs')], {
      env: { ...process.env, DUCKIE_HOME: home },
      encoding: 'utf8',
      input: '',
      timeout: 10_000,
    })
    rmSync(home, { recursive: true })
    assert.match(run.stdout, /"ready"/, `${voice}: ${run.stderr}`)
  }
})
