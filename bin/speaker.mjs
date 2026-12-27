// Whose voice it is: how alike two sounds are, learning the owner's, and the
// one small file that keeps it. It never judges whether a voice is human, so
// an electrolarynx or a synthetic voice is learned like any other.
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { decibels, words } from './speech.mjs'

/** A voiceprint only means something to the model that made it. */
export const MODEL = {
  file: 'wespeaker_en_voxceleb_resnet34_LM.onnx',
  sha256: 'ce2c5db3fb2c438f1d58de35577c951bc27ea0d41ef74968de4a480a1a59e39b',
}

// Cosine likeness, measured with this model on synthetic Spanish voices and the
// sherpa-onnx samples. Under a second and a half even the owner scores low.
const ACCEPT = 0.45
const ACCEPT_SHORT = 0.35
// Enough to say no or stop, which can do no harm.
const SAFE = 0.25
// What allowing something takes, and the least sound it can be judged on.
const SURE = 0.55
const SURE_SECONDS = 0.6
const SHORT_SECONDS = 1.5

const WINDOW = 512
// More of a phrase tells no more about who says it, and only takes longer.
const ENOUGH_SAMPLES = 16_000 * 10

/** The samples without the silence around and between the words. */
export const trimSilence = samples => {
  const windows = []
  for (let at = 0; at + WINDOW <= samples.length; at += WINDOW) {
    windows.push(samples.subarray(at, at + WINDOW))
  }
  const levels = windows.map(decibels)
  const floor = Math.max(-70, levels.reduce((a, b) => Math.max(a, b), -100) - 30)
  const kept = windows.filter((_, i) => levels[i] > floor)
  const all = new Float32Array(Math.min(ENOUGH_SAMPLES, kept.length * WINDOW))
  kept.slice(0, all.length / WINDOW).forEach((window, i) => all.set(window, i * WINDOW))

  return all
}

export const unit = vector => {
  const length = Math.hypot(...vector) || 1

  return Float32Array.from(vector, value => value / length)
}

const likeness = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0)

/** Against the closest sample: loud, normal and soft do not sound alike. */
export const scoreOf = (print, embedding) =>
  Math.max(...print.map(one => likeness(one, embedding)))

/** 'sure', 'maybe', only good to say no ('safe'), or somebody else ('no'). */
export const judge = (score, seconds) => {
  if (score >= SURE && seconds >= SURE_SECONDS) return 'sure'
  if (score >= (seconds < SHORT_SECONDS ? ACCEPT_SHORT : ACCEPT)) return 'maybe'

  return score >= SAFE ? 'safe' : 'no'
}

const said = text => words(text).join(' ')

const SAFE_ORDER =
  /^(?:(?:no|nope) ?)*(?:no|nope|stop|para|basta|callate|silencio|quiet|shut up|no lo permito|no lo autorizo|deny it|dont allow it)(?: duckie)?$/

export const isSafeOrder = text => SAFE_ORDER.test(said(text))

/** The way back for an owner who is not recognized. */
export const isRescue = text =>
  words(text).length <= 10 &&
  /\b(?:dejame (?:pasar|entrar)|let me in|soy yo|it s me)\b/.test(said(text))

export const isCancel = text =>
  /^(?:cancel|cancela|cancelar|cancelalo|stop|para|basta|enough|olvidalo|forget it|never mind)(?: duckie)?$/.test(
    said(text),
  )

export const STYLES = ['normal', 'normal', 'loud', 'loud', 'soft', 'soft']

const SAMPLE_SECONDS = 1.2
// A sample unlike all before it is noise or somebody else.
const CONSISTENT = 0.4
const TRIES = 3

/** Gathers the samples of a voice, one asked at a time. */
export const createEnrolment = () => {
  let embeddings = []
  let fails = 0

  const asks = () => ({
    step: embeddings.length + 1,
    total: STYLES.length,
    style: STYLES[embeddings.length],
  })

  const problem = ({ seconds, isLoud, embedding }) => {
    if (!isLoud) return 'quiet'
    if (seconds < SAMPLE_SECONDS) return 'short'

    return embeddings.length > 0 && scoreOf(embeddings, embedding) < CONSISTENT
      ? 'different'
      : undefined
  }

  /** `{ embeddings }` once complete; else what to ask next, and why if again. */
  const add = sample => {
    const retry = problem(sample)

    if (retry === undefined) {
      embeddings.push(sample.embedding)
      fails = 0

      return embeddings.length === STYLES.length ? { embeddings } : asks()
    }

    fails += 1

    if (fails < TRIES || embeddings.length === 0) return { ...asks(), retry }
    embeddings = []
    fails = 0

    return { ...asks(), retry: 'restart' }
  }

  return { asks, add }
}

const fileIn = home => join(home, 'voiceprint.json')

/** The embeddings kept; undefined when there are none that can be used. */
export const readPrint = home => {
  try {
    const { version, model, embeddings } = JSON.parse(readFileSync(fileIn(home), 'utf8'))

    return version === 1 && model === MODEL.sha256 && embeddings.length > 0
      ? embeddings.map(one => Float32Array.from(one))
      : undefined
  } catch {
    return undefined
  }
}

/** Whole or not at all, and never readable by others. */
export const writePrint = (home, embeddings) => {
  const draft = `${fileIn(home)}.${process.pid}`
  rmSync(draft, { force: true })
  writeFileSync(
    draft,
    JSON.stringify({ version: 1, model: MODEL.sha256, embeddings: embeddings.map(one => [...one]) }),
    { mode: 0o600, flag: 'wx' },
  )
  renameSync(draft, fileIn(home))
}

export const forgetPrint = home => rmSync(fileIn(home), { force: true })
