// node --test bin/speaker.test.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import {
  createEnrolment,
  forgetPrint,
  isCancel,
  isRescue,
  isSafeOrder,
  judge,
  MODEL,
  readPrint,
  scoreOf,
  STYLES,
  trimSilence,
  writePrint,
} from './speaker.mjs'

const homes = []
const home = () => homes[homes.push(mkdtempSync(join(tmpdir(), 'duckie-'))) - 1]
after(() => homes.forEach(one => rmSync(one, { recursive: true, force: true })))

const vector = cos => Float32Array.from([cos, Math.sqrt(1 - cos * cos)])

test('a phrase is compared with its closest sample, not with an average', () => {
  const print = [vector(1), vector(0)]
  assert.ok(Math.abs(scoreOf(print, vector(0)) - 1) < 1e-6)
})

test('longer phrases ask for more likeness than short ones', () => {
  assert.equal(judge(0.4, 2), 'safe')
  assert.equal(judge(0.4, 1), 'maybe')
  assert.equal(judge(0.5, 2), 'maybe')
})

test('only a close match over enough sound is sure', () => {
  assert.equal(judge(0.56, 0.8), 'sure')
  assert.equal(judge(0.54, 3), 'maybe')
  assert.equal(judge(0.9, 0.4), 'maybe')
})

test('a faint likeness is only good enough to say no or stop', () => {
  assert.equal(judge(0.3, 0.5), 'safe')
  assert.equal(judge(0.2, 0.5), 'no')
  for (const text of ['No.', 'No, no lo permito.', 'Pará.', 'Stop!', 'Callate']) assert.ok(isSafeOrder(text), text)
  for (const text of ['Sí.', 'No, mejor borrá todo.', 'Stop the tests and delete them', 'Sí, permitilo']) {
    assert.ok(!isSafeOrder(text), text)
  }
})

test('the phrases that ask to be let in or to give up', () => {
  for (const text of ['Soy yo, Duckie, dejame pasar.', "It's me, Duckie, let me in"]) assert.ok(isRescue(text), text)
  assert.ok(!isRescue('Vamos a comer'))
  for (const text of ['Cancelar', 'cancel', 'Basta.', 'olvidalo']) assert.ok(isCancel(text), text)
  assert.ok(!isCancel('Esta es mi voz, no la cancelo nunca'))
})

test('silence around the voice is not part of it', () => {
  const samples = new Float32Array(16_000)
  samples.fill(0.2, 4096, 8192)
  assert.equal(trimSilence(samples).length, 4096)
})

const sample = (over = {}) => ({ seconds: 3, isLoud: true, embedding: vector(1), ...over })

test('six samples, two of each style, make a voice', () => {
  const enrolment = createEnrolment()
  const asked = []
  let result
  for (let i = 0; i < 6; i += 1) {
    asked.push(enrolment.asks().style)
    result = enrolment.add(sample())
  }
  assert.deepEqual(asked, STYLES)
  assert.deepEqual(STYLES, ['normal', 'normal', 'loud', 'loud', 'soft', 'soft'])
  assert.equal(result.embeddings.length, 6)
})

test('a poor sample is asked for again, saying why', () => {
  const enrolment = createEnrolment()
  assert.equal(enrolment.add(sample({ seconds: 0.8 })).retry, 'short')
  assert.equal(enrolment.add(sample({ isLoud: false })).retry, 'quiet')
  enrolment.add(sample())
  assert.equal(enrolment.add(sample({ embedding: vector(0.2) })).retry, 'different')
  assert.equal(enrolment.asks().step, 2)
})

test('failing three times in a row starts over, in case the first sample was wrong', () => {
  const enrolment = createEnrolment()
  enrolment.add(sample({ embedding: vector(0) }))
  enrolment.add(sample())
  enrolment.add(sample())
  assert.equal(enrolment.add(sample()).retry, 'restart')
  assert.equal(enrolment.asks().step, 1)
})

test('only the embeddings are kept, readable by the owner alone', () => {
  const at = home()
  writePrint(at, [vector(1)])
  const [file] = readdirSync(at)
  assert.deepEqual(readdirSync(at), ['voiceprint.json'])
  assert.equal(statSync(join(at, file)).mode & 0o777, 0o600)
  const kept = JSON.parse(readFileSync(join(at, file), 'utf8'))
  assert.deepEqual(Object.keys(kept).sort(), ['embeddings', 'model', 'version'])
  assert.equal(kept.model, MODEL.sha256)
  assert.ok(Math.abs(readPrint(at)[0][0] - 1) < 1e-6)
  forgetPrint(at)
  assert.deepEqual(readdirSync(at), [])
  assert.equal(readPrint(at), undefined)
})

test('a voiceprint of another model or a broken file is none', () => {
  const at = home()
  for (const text of ['{', JSON.stringify({ version: 1, model: 'other', embeddings: [[1, 0]] })]) {
    writeFileSync(join(at, 'voiceprint.json'), text)
    assert.equal(readPrint(at), undefined)
  }
})

test('setup pins the model that the helper looks for', () => {
  const setup = readFileSync(new URL('./setup.sh', import.meta.url), 'utf8')
  assert.ok(setup.includes(MODEL.file))
  assert.ok(setup.includes(MODEL.sha256))
})
