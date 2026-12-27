// node --test bin/flock.test.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

import { createFlock } from './flock.mjs'
import { folderOf, packed, packedFor } from './voices.mjs'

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
