import { createTaps } from '../hooks/taps'
import { doingOf } from '../hooks/status'
import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { On } from 'claude-code'

import { afterWake, barOf, decibels, isEcho, isInterruption, isWords, sentences } from '../bin/speech.mjs'
import { dropLast, fixIn, mend } from '../hooks/correct'
import { drawDuck, drawNest, drawWaves, isAnimated, moodOf } from '../hooks/art'
import type { Mood } from '../hooks/art'
import { isGoodbye, parseManners } from '../hooks/manners'

import { findChats, parseChats, spokenChat } from '../hooks/chats'
import { beforeWait } from '../hooks/wait'
import { choiceIn, isRepeat, permissionIn } from '../hooks/answer'
import {
  asideIn,
  mayNeedAll,
  parsePoints,
  pointLimit,
  readable,
  summaryPrompt,
  speakable,
  splitSpeech,
  isHandover,
  spokenOrder,
} from '../hooks/text'

const HANDS_FREE = { handsFree: true }

type TestEngine = Parameters<TestBody>[0]

const PANE = {
  plugin: 'duckie',
  component: 'Pane',
  requestId: 'duckie',
  surface: 'terminal',
  props: {
    title: 'Duckie',
    isFocused: false,
    bodyColumns: 52,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const LONG = 'The login now validates the token. '.repeat(20)

/**
 * Stands for the engine, recording what reaches the model, voice and task.
 * The voice helper is there only when asked for; `hear` speaks for it.
 */
const AGENTS = JSON.stringify([
  { id: 'aaaaaaaa', sessionId: 's1', cwd: '/work/panaderia', kind: 'background', name: '' },
  { pid: 1, id: 'bbbbbbbb', sessionId: 's2', cwd: '/work/tienda', kind: 'background', name: 'Pagos con tarjeta', state: 'working', startedAt: 2 },
  { id: 'cccccccc', sessionId: 's3', cwd: '/work/tienda', kind: 'background', name: 'Reporte de ventas', state: 'blocked', startedAt: 3 },
  { pid: 2, sessionId: 's4', cwd: '/work/blog', kind: 'interactive', status: 'idle', startedAt: 1 },
])

const engine = (
  on: On,
  reply: string,
  hasHelper = false,
  lightReply = reply,
  stored: Record<string, unknown> = {},
) => {
  const seen = {
    forks: [] as string[],
    /** Which of those read the whole conversation. */
    whole: [] as string[],
    models: [] as string[],
    tabs: [] as string[][],
    agents: AGENTS,
    spoken: [] as string[],
    task: [] as string[],
    drafts: [] as string[],
    box: '',
    /** No request yet in this process: there is none to continue. */
    isResumed: false,
    aborted: [] as string[],
    /** How each voice helper was started. */
    helpers: [] as string[][],
    /** Keeps a submitted prompt out of the conversation until it resolves. */
    hold: Promise.resolve(),
    told: [] as { type: string; text?: string; on?: boolean; intro?: string }[],
  }
  const clock = mock.clock(on)
  mock.store(on, stored)
  on('command.register', () => ({ value: { command: 'duckie' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', () => ({ text: '' }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.abort', (_, e) => {
    seen.aborted.push(e.turnId)

    return { value: undefined }
  })
  on('prompt.submit', async (_, e) => {
    seen.task.push(e.text)
    await seen.hold

    return { text: e.text }
  })
  on('prompt.read', () => ({ value: { text: seen.box, cursor: 0 } }))
  on('prompt.fill', (_, e) => {
    seen.drafts.push(e.text)
    seen.box = e.text

    return { isFilled: true }
  })
  const answer = (prompt: string, text = reply) => {
    seen.forks.push(prompt)

    return {
      value: {
        isAnswered: true as const,
        text,
        usage: {
          input_tokens: 1,
          output_tokens: 1,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0,
        },
      },
    }
  }
  on('session.root', () => ({ value: '/work/panaderia' }))
  on('session.id', () => ({ value: 's1' }))
  on('session.model', () => ({ value: 'test-model' }))
  on('model.fork', (_, e) => {
    seen.whole.push(e.prompt)

    return answer(e.prompt)
  })
  on('model.complete', (_, e) => {
    if (e.from) {
      if (seen.isResumed) {
        throw new Error('nothing to read yet')
      }

      seen.whole.push(e.prompt)

      return answer(e.prompt)
    }

    seen.models.push(e.model)

    if (e.model === 'broken') {
      throw new Error('no such model')
    }

    return answer(e.prompt, /They now ask/.test(e.prompt) ? lightReply : reply)
  })
  on('process.run', (_, e) => {
    const isList = e.argv.includes('agents')

    if (e.argv.includes('attach')) {
      seen.tabs.push([...e.argv])
    } else if (!isList) {
      seen.spoken.push(e.argv.at(-1) ?? '')
    }

    return {
      value: {
        exitCode: 0,
        stdout: isList ? seen.agents : e.argv.includes('Español') ? 'es' : '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })

  const news: string[] = []
  let wake = () => {}
  const hear = async (message: object) => {
    news.push(`${JSON.stringify(message)}\n`)
    wake()
    await clock.settle()
  }
  // Another process stays quiet until it is written to: the wait for an answer.
  const gates = new Map<unknown, () => void>()
  on('process.open', (_, e) => {
    if (e.argv[0] === 'cat') {
      return { value: {} }
    }

    if (!hasHelper) {
      throw new Error('no node')
    }

    seen.helpers.push([...e.argv])

    return { value: {} }
  })
  on('process.close', () => ({ value: undefined }))
  on('process.send', (_, e) => {
    if (e.subject.argv[0] === 'cat') {
      gates.get(e.token)?.()

      return { value: undefined }
    }

    seen.told.push(JSON.parse(e.text))

    return { value: undefined }
  })
  on('process.read', async (_, e) => {
    if (e.subject.argv[0] === 'cat') {
      await new Promise<void>(resolve => gates.set(e.token, resolve))

      return { value: { stream: 'stdout' as const, text: '.' } }
    }

    while (news.length === 0) {
      await new Promise<void>(resolve => {
        wake = resolve
      })
    }

    return { value: { stream: 'stdout' as const, text: news.shift() ?? '' } }
  })

  return { seen, clock, hear }
}

const START = { cwd: '/', surface: 'terminal', isInteractive: true } as const
const COMMAND = {
  command: 'duckie',
  origin: { kind: 'composer' },
  presentation: { isFullscreen: true, columns: 160 },
} as const
const finished = (answer: string) =>
  ({
    answer,
    durationMs: 1,
    isAborted: false,
    turnId: 't',
    reason: 'answer',
  }) as const

test('the point limit stays between 1 and 7', () => {
  expect(pointLimit(7)).toBe(7)
  expect(pointLimit(99)).toBe(7)
  expect(pointLimit(0)).toBe(1)
  expect(pointLimit('x')).toBe(5)
})

test('points lose their bullets and markup is not spoken', () => {
  expect(parsePoints('- one\n\n2. two\n* three', 2)).toEqual(['one', 'two'])
  expect(speakable('**Hi** `x` [doc](http://a)')).toBe('Hi x doc')
})

test('a long reply is summed up in the pane and aloud', { options: { detail: 'points' } }, async ($, on) => {
  const { seen, clock } = engine(on, '- Token validado\n- Falta un test')
  await $.session.start(START)
  await $.turn.complete(finished(LONG))
  await clock.advance(1)
  await clock.settle()

  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ key: 'point-1' }))?.text).toMatch(/Token validado/)
  expect(await ui.find({ type: 'Text', text: /SIUUU/ })).toBeUndefined()
  expect(seen.spoken).toEqual(['1. Token validado 2. Falta un test'])
  await ui.unmount()
})

test('a short reply costs no model call', async ($, on) => {
  const { seen, clock } = engine(on, '- x')
  await $.session.start(START)
  await $.turn.complete(finished('Listo.'))
  await clock.advance(1)
  expect(seen.forks).toEqual([])
})

test(
  'seven points cheer, under the chosen name',
  { options: { detail: 'points', points: 7, name: 'Rubbuckie' } },
  async ($, on) => {
    const { seen, clock } = engine(on, '- Listo')
    await $.session.start(START)
    await $.turn.complete(finished(LONG))
    await clock.advance(1)
    await clock.settle()

    const ui = await $.ui.mount(PANE)
    expect(await ui.find({ type: 'Text', text: /SIUUU/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Rubbuckie/ })).toBeDefined()
    expect(seen.spoken[0]).toMatch(/^Siuuu!/)
    expect(seen.forks[0]).toMatch(/at most 7 key points/)
    await ui.unmount()
  },
)

test('a branch never reaches the task, and going back does', async ($, on) => {
  const { seen, clock } = engine(on, 'Un token firmado.')
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: '' })

  for (const text of ['¿Qué es un JWT?', '¿Y firmado?']) {
    const sent = await $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
    expect(sent.drop).toBeDefined()
    // As the engine does with a dropped prompt.
    seen.box = text
    await clock.advance(1)
    await clock.settle()
  }

  expect(seen.task).toEqual([])
  expect(seen.box).toBe('')
  // The second question carries the first one's exchange.
  expect(seen.forks[1]).toMatch(/Person: ¿Qué es un JWT\?/)

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /^Current conversation › / })).toBeDefined()
  await ui.press({ key: 'back' })
  expect(await ui.find({ type: 'Text', text: /^Current conversation › / })).toBeUndefined()
  await ui.unmount()

  await $.prompt.submit({ text: 'Seguí', wait: false, origin: { kind: 'composer' } })
  expect(seen.task).toEqual(['Seguí'])
})

test('sharing leaves a draft and sends nothing', async ($, on) => {
  const { seen, clock } = engine(on, 'Un token firmado.')
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: '¿Qué es un JWT?' })
  await clock.advance(1)
  await clock.settle()

  await $.prompt.submit({ text: '¿Y firmado?', wait: false, origin: { kind: 'composer' } })
  seen.box = '¿Y firmado?'
  await clock.advance(1)
  await clock.settle()

  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'share' })
  await ui.unmount()
  expect(seen.drafts.at(-1)).toMatch(/Me: ¿Qué es un JWT\?\nDuck: Un token firmado\.\n\nMe: ¿Y firmado\?/)
  expect(seen.task).toEqual([])
})

test('a conversation flows by voice, with nothing typed', async ($, on) => {
  const { seen, clock, hear } = engine(on, 'Un sello. Lo firma el servidor.', true)
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: '' })
  await clock.settle()
  expect(seen.told).toEqual([{ type: 'listen', on: true }])

  await hear({ type: 'listening' })
  await hear({ type: 'heard', text: '¿Qué es una firma?' })
  await clock.settle()
  const said = seen.told.filter(one => one.type === 'say')
  expect(said.map(one => one.text)).toEqual(['Hi! I am listening.', 'Un sello.', 'Lo firma el servidor.'])

  await hear({ type: 'heard', text: '¿Y quién la revisa?' })
  await clock.settle()
  expect(seen.forks[1]).toMatch(/Person: ¿Qué es una firma\?/)
  expect(seen.task).toEqual([])

  await hear({ type: 'heard', text: 'Volvamos a la tarea.' })
  await clock.settle()
  expect(seen.told.at(-1)).toEqual({ type: 'listen', on: false })
  expect(seen.forks.length).toBe(2)

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /^Current conversation › / })).toBeUndefined()
  await ui.unmount()
})

test('stop closes the microphone and keeps the branch', async ($, on) => {
  const { seen, clock, hear } = engine(on, 'Un sello.', true)
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: '' })
  await clock.settle()
  await hear({ type: 'listening' })
  await hear({ type: 'heard', text: '¿Qué es una firma?' })
  await clock.settle()
  await $.command.run({ ...COMMAND, args: 'stop' })
  expect(seen.told.at(-2)).toEqual({ type: 'listen', on: false })

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /● ON/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^Current conversation › / })).toBeDefined()
  await ui.unmount()
})

test('spoken orders are short phrases, not questions', () => {
  expect(spokenOrder('Volvamos a la tarea.')).toBe('back')
  expect(spokenOrder('¡Pará!')).toBe('stop')
  expect(spokenOrder('Chau, Duckie.')).toBe('stop')
  expect(spokenOrder('¿Para qué sirve?')).toBeUndefined()
  expect(spokenOrder('Dale, sigamos')).toBe('pair')
  expect(spokenOrder('Temo una duda.')).toBe('branch')
  expect(spokenOrder('Dale, haramoslo.')).toBe('do')
  expect(spokenOrder('Cancelá eso')).toBe('cancel')
  expect(spokenOrder('Cerrá el micrófono')).toBe('stop')
  expect(spokenOrder('Cancelá la tarea programada del viernes')).toBeUndefined()
  expect(spokenOrder('Tengo una duda con el login')).toBeUndefined()
  expect(spokenOrder('Hacelo más corto')).toBeUndefined()
})

test('speech splits at whole sentences and spots its own echo', () => {
  expect(splitSpeech('Hola. Qué')).toEqual({ ready: 'Hola.', rest: ' Qué' })
  expect(splitSpeech('v2.1')).toEqual({ ready: '', rest: 'v2.1' })
  expect(sentences('Usa la v2.1 hoy. ¿Sí?')).toEqual(['Usa la v2.1 hoy.', '¿Sí?'])
  expect(isEcho('el servidor firma', 'Y el servidor firma el token')).toBe(true)
  expect(isEcho('esperá, qué es la clave', 'La clave firma el token')).toBe(false)
})

test('hums and stray words do not interrupt, orders and phrases do', () => {
  expect(isWords('Mm.')).toBe(false)
  expect(isWords('Sí.')).toBe(true)
  expect(isInterruption('Yeah.')).toBe(false)
  expect(isInterruption('Bueno.')).toBe(false)
  expect(isInterruption('¡Pará!')).toBe(true)
  expect(isInterruption('No entendí eso')).toBe(true)
  expect(Math.round(decibels([0.1, -0.1]))).toBe(-20)
})

test('the pane shows an ignored sound next to the minimum', async ($, on) => {
  const { seen, clock, hear } = engine(on, 'x', true)
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: '' })
  await clock.settle()
  await hear({ type: 'listening' })
  await hear({ type: 'quiet', level: -58 })

  const ui = await $.ui.mount(PANE)
  const row = await ui.find({ type: 'Text', text: /ignored/ })
  expect(row?.text).toMatch(/-58 dB.*-45/)
  expect(seen.forks).toEqual([])
  await ui.unmount()
})

const talking = async ($: TestEngine, on: On, reply: string) => {
  const kit = engine(on, reply, true)
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: '' })
  await kit.clock.settle()
  await kit.hear({ type: 'listening' })
  const say = async (text: string) => {
    await kit.hear({ type: 'heard', text })
    await kit.clock.advance(1)
    await kit.clock.settle()
  }

  return { ...kit, say }
}

test('working together sends words to the task and speaks its reply', async ($, on) => {
  const { seen, clock, say } = await talking($, on, 'x')
  await say('Trabajemos juntos.')
  await say('Agregá un test al login')
  await clock.advance(4000)
  await clock.settle()
  expect(seen.task[0]).toMatch(/^Agregá un test al login\n\n\[Note: .*dictate/)
  await say('Y otro al logout')
  await clock.advance(4000)
  await clock.settle()
  expect(seen.task[1]).toBe('Y otro al logout')
  expect(seen.forks).toEqual([])

  await $.turn.complete(finished('Agregué el test y pasa.'))
  await clock.advance(1)
  await clock.settle()
  expect(seen.told.findLast(one => one.type === 'say')?.text).toBe('Agregué el test y pasa.')
})

test('a doubt while working stays aside, then goes back to the task', async ($, on) => {
  const { seen, clock, say } = await talking($, on, 'Es un doble.')
  await say('Trabajemos juntos')
  await say('Tengo una duda')
  await say('¿Qué es un mock?')
  expect(seen.task).toEqual([])
  await say('Volvamos a la tarea')
  await say('Usá un mock ahí')
  await clock.advance(4000)
  await clock.settle()
  expect(seen.task[0]).toMatch(/^Usá un mock ahí/)
})

test('an agreed idea goes to the task with its side talk', async ($, on) => {
  const { seen, say } = await talking($, on, 'Conviene un mock.')
  await say('¿Cómo lo pruebo sin red?')
  await say('Dale, hagámoslo')
  expect(seen.task.length).toBe(1)
  expect(seen.task[0]).toMatch(/hagámoslo[^]*sin red\?[^]*Conviene un mock/)
})

test('pará cancels the running task and keeps listening', async ($, on) => {
  const { seen, say } = await talking($, on, 'x')
  await say('Trabajemos juntos')
  await $.turn.start({ turnId: 'run-1', text: 'x' } as never)
  await say('Pará la tarea')
  expect(seen.aborted).toEqual(['run-1'])
  expect(seen.told.some(one => one.type === 'listen' && one.on === false)).toBe(false)
})

test('commands are in English, and their first names still work', async ($, on) => {
  const { seen, clock } = engine(on, 'x', true)
  await $.session.start(START)

  for (const args of ['together', 'juntos']) {
    await $.command.run({ ...COMMAND, args })
    await clock.settle()
    const ui = await $.ui.mount(PANE)
    expect(await ui.find({ type: 'Text', text: /goes to: the current conversation/ })).toBeDefined()
    await ui.unmount()
    await $.command.run({ ...COMMAND, args: args === 'together' ? 'task' : 'tarea' })
    expect(seen.told.at(-1)).toEqual({ type: 'listen', on: false })
  }

  const muted = await $.command.run({ ...COMMAND, args: 'mute' })
  expect(muted.text).toMatch(/is muted/)
  const empty = await $.command.run({ ...COMMAND, args: 'summary' })
  expect(empty.text).toMatch(/no task to sum up/)
  expect(seen.forks).toEqual([])
})

test('a new voice is installed, kept and used', async ($, on) => {
  const { seen, clock } = engine(on, 'x', true)
  const ran: string[][] = []
  on('ui.toast', () => ({ value: undefined }))
  on('process.spawn', async function* (_, e) {
    ran.push([...e.argv])
    yield { stream: 'stdout' as const, text: 'Ready' }

    return { value: { code: 0, signal: null } }
  })
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: 'voice en_US-amy-medium' })
  await clock.advance(1)
  await clock.settle()
  expect(ran[0]?.slice(-2)).toEqual(['en_US-amy-medium', 'en'])
  expect(seen.told.at(-1)?.type).toBe('say')
  const about = await $.command.run({ ...COMMAND, args: 'voice' })
  expect(about.text).toMatch(/Current voice: en_US-amy-medium/)
})

test('a voice name that is not one never reaches the installer', async ($, on) => {
  const { clock } = engine(on, 'x', true)
  let runs = 0
  on('process.spawn', async function* () {
    runs += 1

    return { value: { code: 0, signal: null } }
  })
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: 'voice ../../etc' })
  await clock.advance(1)
  expect(runs).toBe(0)
})

test('every pose keeps its five rows, so the pane never jumps', () => {
  const moods: Mood[] = [
    'idle', 'asleep', 'listening', 'hearing', 'speaking', 'thinking',
    'working', 'asking', 'summary', 'cheer', 'trouble',
  ]

  for (const mood of moods) {
    for (let tick = 0; tick < 12; tick += 1) {
      expect(drawDuck(mood, tick).length).toBe(5)
      expect(drawDuck(mood, tick).every(row => row.length === 12)).toBe(true)
      // The body never moves within them either.
      expect(drawDuck(mood, tick)[4]?.trim()).toBe("`---'")
    }
  }

  expect(isAnimated('idle')).toBe(false)
  expect(drawDuck('speaking', 0).join()).not.toBe(drawDuck('speaking', 1).join())
})

test('a waiting question outranks everything else', () => {
  const busy = { isAsking: true, isSpeaking: true, isThinking: true } as Parameters<typeof moodOf>[0]
  expect(moodOf(busy)).toBe('asking')
})

test('the tail wags while a permission waits, then stops', async ($, on) => {
  const { clock } = engine(on, 'x', true)
  on('classic.PermissionRequest', () => ({}))
  on('classic.PostToolUse', () => ({}))
  await $.session.start(START)
  await clock.settle()
  const ui = await $.ui.mount(PANE)
  const ask = { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: {} }
  await $.classic.PermissionRequest(ask as never)
  expect(await ui.find({ type: 'Text', text: /I need you on screen/ })).toBeDefined()
  await clock.advance(350)
  await clock.settle()
  expect(await ui.find({ type: 'Text', text: /___\// })).toBeDefined()

  await $.classic.PostToolUse({ hook_event_name: 'PostToolUse', tool_name: 'Bash' } as never)
  expect(await ui.find({ type: 'Text', text: /^quack$/ })).toBeDefined()
  await ui.unmount()
})

test('the top hat stays on while a summary is told', async ($, on) => {
  const { clock, hear } = engine(on, '- Listo', true)
  await $.session.start(START)
  await $.turn.complete(finished(LONG))
  await clock.advance(1)
  await clock.settle()
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /_\|__\|_/ })).toBeDefined()

  await hear({ type: 'spoken', id: 1 })
  expect(await ui.find({ type: 'Text', text: /_\|__\|_/ })).toBeUndefined()
  await ui.unmount()
})

const askAfterReport = async ($: TestEngine, question: string) => {
  await $.session.start(START)
  await $.turn.complete(finished(LONG))
  await $.command.run({ ...COMMAND, args: question })
}

test('a summary and a question leave the conversation unread', async ($, on) => {
  const { seen, clock } = engine(on, 'Un sello.', true)
  await askAfterReport($, '¿Qué es una firma?')
  await clock.advance(1)
  await clock.settle()
  expect(seen.whole).toEqual([])
  expect(seen.forks.at(-1)).toMatch(/Last report:/)
  expect(seen.told.some(one => one.text === 'Un sello.')).toBe(true)
})

test('a question the extract cannot answer reads it all, unspoken until then', async ($, on) => {
  const { seen, clock } = engine(on, 'Elegimos Go.', true, 'NEED_FULL_CONVERSATION')
  await askAfterReport($, '¿Qué decidimos al principio?')
  await clock.advance(1)
  await clock.settle()
  expect(seen.whole.length).toBe(1)
  const said = seen.told.filter(one => one.type === 'say').map(one => one.text)
  expect(said).toContain('Elegimos Go.')
  expect(said.join()).not.toMatch(/NEED/)
})

test('the setting always reads it all', { options: { fullContext: true } }, async ($, on) => {
  const { seen, clock } = engine(on, 'Un sello.', true)
  await askAfterReport($, '¿Qué es una firma?')
  await clock.advance(1)
  await clock.settle()
  expect(seen.whole.length).toBe(seen.forks.length)
  expect(seen.whole.length > 0).toBe(true)
})

test('a reply is held only while it may be asking for everything', () => {
  expect(['', 'NEED', ' NEED_FULL_CONVERSATION.'].map(mayNeedAll)).toEqual([true, true, true])
  expect(['Necesitas', 'No.'].map(mayNeedAll)).toEqual([false, false])
})

test('the duck uses the session\'s model unless given one', async ($, on) => {
  const { seen, clock } = engine(on, 'Un sello.', true)
  await askAfterReport($, '¿Qué es una firma?')
  await clock.advance(1)
  await clock.settle()
  expect(new Set(seen.models)).toEqual(new Set(['test-model']))
})

test('a chosen model answers, and the session\'s reads it all', { options: { model: 'haiku' } }, async ($, on) => {
  const { seen, clock } = engine(on, 'Elegimos Go.', true, 'NEED_FULL_CONVERSATION')
  await askAfterReport($, '¿Qué decidimos al principio?')
  await clock.advance(1)
  await clock.settle()
  expect(new Set(seen.models)).toEqual(new Set(['haiku']))
  expect(seen.whole.length).toBe(1)
})

test('a wrong model says so and reads nothing more', { options: { model: 'broken' } }, async ($, on) => {
  const { seen, clock } = engine(on, 'x', true)
  await askAfterReport($, '¿Qué es una firma?')
  await clock.advance(1)
  await clock.settle()
  expect(seen.whole).toEqual([])
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /model "broken"/ })).toBeDefined()
  await ui.unmount()
})

test('a duck knows its project, and yields the microphone to another', async ($, on) => {
  const { seen, clock, hear } = engine(on, '- Listo', true)
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })
  await $.session.start(START)
  await $.turn.complete(finished(LONG))
  await clock.advance(1)
  await clock.settle()
  expect(seen.told.find(one => one.type === 'say')?.intro).toBe('This is Duckie, from panaderia.')

  await $.command.run({ ...COMMAND, args: '' })
  await hear({ type: 'listening' })
  await hear({ type: 'taken', name: 'Duckie in tienda' })
  await clock.settle()
  expect(toasts).toEqual(['The microphone moved to Duckie in tienda'])
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /● ON/ })).toBeUndefined()
  await ui.unmount()
})

test('an order to change chats has to say duck or chat', () => {
  const said = (text: string) => spokenChat(text, 'Duckie')
  expect(said('Vamos con Ducky Facturas.')).toBe('facturas')
  expect(said('Vamos con Docky de la consulta de precios.')).toBe('de la consulta de precios')
  expect(said('Llévame al chat del reporte automático.')).toBe('del reporte automatico')
  expect(said('Mostrame los chats.')).toBe('')
  expect(said('Vamos con la base de datos primero.')).toBeUndefined()
  expect(said('Vamos con dos cambios.')).toBeUndefined()
  expect(said('Volvamos a la tarea.')).toBeUndefined()
})

test('a chat is found by its title or folder, slips included', () => {
  const chats = parseChats(AGENTS, 's1')
  expect(chats.map(chat => chat.id)).toEqual(['s2', 's4', 's3'])
  const ids = (said: string) => findChats(said, chats).map(chat => chat.id)
  expect(ids('de los pagos')).toEqual(['s2'])
  expect(ids('reportes de venta')).toEqual(['s3'])
  expect(ids('tienda')).toEqual(['s2', 's3'])
  expect(ids('blog')).toEqual(['s4'])
  expect(ids('el clima')).toEqual([])
  expect(parseChats('nope', 's1')).toEqual([])
})

test('a spoken order opens the other chat and leaves the task alone', async ($, on) => {
  const { seen, clock, hear } = engine(on, 'x', true)
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: 'together' })
  await hear({ type: 'listening' })
  await hear({ type: 'heard', text: 'Vamos con Ducky pagos.' })
  await clock.settle()
  expect(seen.tabs).toEqual([['ptyxis', '--tab', '--', 'claude', 'attach', 'bbbbbbbb']])
  expect(seen.task).toEqual([])
  expect(seen.forks).toEqual([])
})

test('the pane lists the other chats, and a press goes there', async ($, on) => {
  const { seen, clock } = engine(on, 'x', true)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'chats' })
  await clock.settle()
  await ui.press({ key: 'chat-s3' })
  await clock.settle()
  expect(seen.tabs[0]?.at(-1)).toBe('cccccccc')
  expect(await ui.find({ type: 'Text', text: /Go to another chat/ })).toBeUndefined()
  await ui.unmount()
})

const called = async ($: TestEngine, on: On, to: string, at: number) => {
  const call = { to, at, isListening: true, isPairing: false }
  const { seen, clock } = engine(on, 'x', true, 'x', { call })
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start(START)

  for (let i = 0; i < 3; i += 1) {
    await clock.advance(1000)
    await clock.settle()
  }

  return seen.told.map(one => one.type)
}

test('a duck called from another chat greets and listens, once', async ($, on) => {
  expect(await called($, on, 's1', 0)).toEqual(['say', 'listen'])
})

test('a call to another chat is not its own', async ($, on) => {
  expect(await called($, on, 's9', 0)).toEqual([])
})

test('an old call opens no microphone', async ($, on) => {
  expect(await called($, on, 's1', -60_000)).toEqual([])
})

test('a live chat that waits gets its own button, until it no longer waits', async ($, on) => {
  const { seen, clock } = engine(on, 'x', true)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await clock.settle()
  // s3 is blocked too, but its process ended.
  expect(await ui.find({ key: 'waiting-s3' })).toBeUndefined()

  seen.agents = AGENTS.replace('"working"', '"blocked"')
  await clock.advance(10_000)
  await clock.settle()
  expect((await ui.find({ key: 'waiting-s2' }))?.props.label).toBe('"Pagos con tarjeta" needs you')
  await ui.press({ key: 'waiting-s2' })
  await clock.settle()
  expect(seen.tabs[0]?.at(-1)).toBe('bbbbbbbb')

  seen.agents = AGENTS
  await clock.advance(10_000)
  await clock.settle()
  expect(await ui.find({ key: 'waiting-s2' })).toBeUndefined()
  await ui.unmount()
})

test('a dismissed call stays away until that chat waits anew', async ($, on) => {
  const { seen, clock } = engine(on, 'x', true)
  const waits = AGENTS.replace('"working"', '"blocked"')
  const check = async () => {
    await clock.advance(10_000)
    await clock.settle()
  }
  seen.agents = waits
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await clock.settle()
  await ui.press({ key: 'dismiss-s2' })
  await clock.settle()
  expect(await ui.find({ key: 'waiting-s2' })).toBeUndefined()
  expect(seen.tabs).toEqual([])

  await check()
  expect(await ui.find({ key: 'waiting-s2' })).toBeUndefined()

  seen.agents = AGENTS
  await check()
  seen.agents = waits
  await check()
  expect(await ui.find({ key: 'waiting-s2' })).toBeDefined()
  await ui.unmount()
})

test('with no voice chosen, setup leaves the choice to the language', async ($, on) => {
  const { clock } = engine(on, 'x', true)
  const ran: string[][] = []
  on('ui.toast', () => ({ value: undefined }))
  on('process.spawn', async function* (_, e) {
    ran.push([...e.argv])
    yield { stream: 'stdout' as const, text: 'Ready: es_ES-x-low' }

    return { value: { code: 0, signal: null } }
  })
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: 'setup' })
  await clock.advance(1)
  await clock.settle()
  expect(ran[0]?.slice(-2)).toEqual(['', 'en'])
  const about = await $.command.run({ ...COMMAND, args: 'voice' })
  expect(about.text).toMatch(/Current voice: automatic \(en\)/)
})

const voiceWith = async ($: TestEngine, on: On, voice: unknown) => {
  engine(on, 'x', true, 'x', { voice })
  await $.session.start(START)

  return (await $.command.run({ ...COMMAND, args: 'voice' })).text
}

test('a voice kept by an earlier version still counts', async ($, on) => {
  expect(await voiceWith($, on, 'kokoro-alex')).toMatch(/Current voice: kokoro-alex/)
})

test('a setting changed after the command wins', async ($, on) => {
  const kept = { name: 'kokoro-alex', setting: 'kokoro-dora' }
  expect(await voiceWith($, on, kept)).toMatch(/Current voice: automatic/)
})

test('the duck greets once the microphone is open, and only then', async ($, on) => {
  const { seen, clock, hear } = engine(on, 'x', true)
  const said = () => seen.told.filter(one => one.type === 'say').map(one => one.text)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'listen' })
  await clock.settle()
  expect(said()).toEqual([])

  await hear({ type: 'listening' })
  await clock.settle()
  expect(said()).toEqual(['Hi! I am listening.'])

  // The helper says it again when it recovers the microphone by itself.
  await hear({ type: 'listening' })
  await clock.settle()
  expect(said().length).toBe(1)
  await ui.unmount()
})

test('working together greets too, but not when closed while opening', async ($, on) => {
  const { seen, clock, hear } = engine(on, 'x', true)
  const said = () => seen.told.filter(one => one.text === 'Hi! I am listening.').length
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: 'together' })
  await clock.settle()
  await $.command.run({ ...COMMAND, args: 'stop' })
  await hear({ type: 'listening' })
  await clock.settle()
  expect(said()).toBe(0)

  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'pair' })
  await hear({ type: 'listening' })
  await clock.settle()
  expect(said()).toBe(1)
  await ui.unmount()
})

test('a goodbye is told apart from a request for silence', () => {
  expect(isGoodbye('Chau, Duckie.')).toBe(true)
  expect(isGoodbye('Cerrá el micrófono.')).toBe(true)
  expect(isGoodbye('¡Callate!')).toBe(false)
  expect(isGoodbye('Pará.')).toBe(false)
})

test('only well-formed greetings and farewells are taken', () => {
  expect(parseManners('HELLO: ¡Dale, te escucho!\n**BYE:** ¡Nos vemos!\nQUIET: Ya, ya.\nMUTED: Ok, ok.')).toEqual({
    hello: ['¡Dale, te escucho!'],
    bye: ['¡Nos vemos!'],
    quiet: ['Ya, ya.'],
    muted: ['Ok, ok.'],
  })
  expect(parseManners('HELLO: Hola.\nBYE: Chau.')).toBeUndefined()
  expect(parseManners(`HELLO: Hola.\nMUTED: Ok.\nQUIET: Ya.\nBYE: ${'x'.repeat(200)}`)).toBeUndefined()
})

test('it says goodbye after closing the microphone, if it was talking', async ($, on) => {
  const { seen, clock, hear } = engine(on, 'x', true)
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: 'stop' })
  await clock.settle()
  expect(seen.told).toEqual([])

  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'listen' })
  await hear({ type: 'listening' })
  await clock.settle()
  await ui.press({ key: 'stop' })
  await clock.settle()
  const [closed, bye] = seen.told.slice(-2)
  expect(closed).toEqual({ type: 'listen', on: false })
  expect(bye?.text).toBe('See you! I will be here.')

  await ui.press({ key: 'listen' })
  await hear({ type: 'listening' })
  await hear({ type: 'heard', text: '¡Callate!' })
  await clock.settle()
  expect(seen.told.at(-2)).toEqual({ type: 'listen', on: false })
  expect(seen.told.at(-1)?.text).toBe('Fine, closing my beak.')
  await ui.unmount()
})

test('the manners of the output style are written once and kept', async ($, on) => {
  const lines = 'HELLO: ¡Dale, te escucho!\nBYE: ¡Nos vemos, loco!\nQUIET: Ya, ya.\nMUTED: Ok.'
  const { seen, clock, hear } = engine(on, lines, true)
  on('settings.read', () => ({ value: { outputStyle: 'Pirate' } }))
  on('env.get', () => ({ value: '/home/x' }))
  on('fs.read', (_, e) => {
    if (!e.path.endsWith('/output-styles/pirate.md')) throw new Error('none')

    return { value: 'Talk like a pirate.' }
  })
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)

  for (let i = 0; i < 2; i += 1) {
    await ui.press({ key: 'listen' })
    await clock.settle()
    await hear({ type: 'listening' })
    await clock.settle()
    await ui.press({ key: 'stop' })
    await clock.settle()
    expect(seen.told.at(-1)?.text).toBe('¡Nos vemos, loco!')
  }

  const asked = seen.forks.filter(prompt => /HELLO/.test(prompt))
  expect(asked.length).toBe(1)
  expect(asked[0]).toMatch(/Talk like a pirate/)
  await ui.unmount()
})

const OWN = { phrases: 'custom', greeting: 'Hable.', quiet: 'Vamos cerrando el papoi.', farewell: '' }

test('custom phrases are said as written, with no request', { options: OWN }, async ($, on) => {
  const { seen, clock, hear } = engine(on, 'x', true)
  on('settings.read', () => ({ value: { outputStyle: 'Pirate' } }))
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  const talk = async () => {
    await ui.press({ key: 'listen' })
    await hear({ type: 'listening' })
    await clock.settle()
  }
  await talk()
  await hear({ type: 'heard', text: '¡Callate!' })
  await clock.settle()
  await talk()
  await ui.press({ key: 'stop' })
  await clock.settle()
  expect(seen.told.filter(one => one.type === 'say').map(one => one.text)).toEqual([
    'Hable.',
    'Vamos cerrando el papoi.',
    'Hable.',
    'See you! I will be here.',
  ])
  expect(seen.forks).toEqual([])
  await ui.unmount()
})

test('told to go mute, it says so and goes on in writing', async ($, on) => {
  const { seen, clock, say } = await talking($, on, 'Un sello.')
  const said = () => seen.told.filter(one => one.type === 'say').map(one => one.text)
  await say('Silénciate.')
  expect(said().at(-1)).toBe('Okay, okay, easy there.')
  expect(seen.told.at(-1)?.type).toBe('say')
  const before = said().length

  await say('¿Qué es una firma?')
  await clock.settle()
  expect(said().length).toBe(before)
  expect(seen.forks.length).toBe(1)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /Un sello/ })).toBeDefined()
  await ui.unmount()

  await say('Activá la voz.')
  expect(said().at(-1)).toBe('Hi! I am listening.')
})

test('orders to mute are told apart from questions about it', () => {
  expect(spokenOrder('Silenciate')).toBe('mute')
  expect(spokenOrder('Ok, silénciate viejo.')).toBe('mute')
  expect(spokenOrder('Volvé a hablar')).toBe('unmute')
  expect(spokenOrder('¡Silencio!')).toBe('stop')
  expect(spokenOrder('¿Cómo silencio las alertas?')).toBeUndefined()
  expect(spokenOrder('Silenciar los avisos del login')).toBeUndefined()
})

test('a typed order is followed, not answered', async ($, on) => {
  const { seen, clock } = engine(on, 'Conviene Redis.', true)
  const type = async (text: string) => {
    const sent = await $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
    seen.box = text
    await clock.advance(1)
    await clock.settle()

    return sent
  }
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: '' })
  await type('¿Qué caché conviene?')
  const sent = await type('llevalo a la tarea')
  expect(sent.drop).toBe('Duckie is on it.')
  expect(seen.forks.length).toBe(1)
  expect(seen.task[0]).toMatch(/^llevalo a la tarea/)
  expect(seen.task[0]).toMatch(/Conviene Redis/)
})

test('handing the talk over can be said in several ways', () => {
  expect(spokenOrder('Pasale a Claude lo que hablamos.')).toBe('do')
  expect(spokenOrder('Pásale todo lo que hablamos a la tarea')).toBe('do')
  expect(spokenOrder('Mandáselo a Claude')).toBe('do')
  expect(spokenOrder('Pasa')).toBeUndefined()
  expect(spokenOrder('¿Qué pasa si le mando eso a Claude?')).toBeUndefined()
})

test('the first line tells whether it is on, and who gets the words', async ($, on) => {
  const { clock, hear } = engine(on, 'x', true)
  const lines: (string | undefined)[] = []
  on('ui.status', (_, e) => {
    lines.push(e.text)

    return { value: undefined }
  })
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  const shows = async (text: RegExp) =>
    expect(await ui.find({ type: 'Text', text })).toBeDefined()
  await shows(/○ OFF/)
  await shows(/type goes to: the current conversation/)

  await ui.press({ key: 'listen' })
  await clock.settle()
  await shows(/◌ OPENING/)
  await hear({ type: 'listening' })
  await clock.settle()
  await shows(/● ON/)
  await shows(/goes to: Duckie, on the side/)
  expect(lines.at(-1)).toMatch(/^● ON .* → Duckie, on the side$/)

  await ui.press({ key: 'pair' })
  await clock.settle()
  expect(lines.at(-1)).toMatch(/→ the current conversation$/)

  await hear({ type: 'idle' })
  await clock.settle()
  await shows(/○ OFF/)
  expect(lines.at(-1)).toBeUndefined()
  await ui.unmount()
})

test('closing by itself after a silence is said aloud', async ($, on) => {
  const { seen, clock, hear } = engine(on, 'x', true)
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: '' })
  await clock.settle()
  await hear({ type: 'listening' })
  await hear({ type: 'idle' })
  await clock.settle()
  expect(seen.told.at(-1)?.text).toBe('See you! I will be here.')
  expect(toasts.at(-1)).toMatch(/Microphone closed/)
})

test('orders name the conversation as the pane does', () => {
  expect(spokenOrder('Volvamos a la conversación.')).toBe('back')
  expect(spokenOrder('Llevalo a la conversación actual')).toBe('do')
  expect(spokenOrder('Sigamos con la conversación')).toBe('pair')
  expect(spokenOrder('Pará la conversación')).toBeUndefined()
})

test('the options are a list with the main one first', async ($, on) => {
  const { clock, hear } = engine(on, 'x', true)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  const options = async () =>
    (await ui.findAll({ type: 'Button' })).map(one => `${one.props.hotkey}: ${one.props.label}`)
  expect(await options()).toEqual([
    't: Talk',
    'w: Work together',
    'm: Mute',
    'o: Other chats',
  ])
  await ui.press({ key: 'listen' })
  await hear({ type: 'listening' })
  await clock.settle()
  expect((await options())[0]).toBe('s: Stop')
  expect(await options()).not.toContain('t: Talk')
  await ui.unmount()
})

test('a code typed as the whole message picks that option', async ($, on) => {
  const { seen, clock, hear } = engine(on, 'x', true)
  const type = async (text: string) => {
    const sent = await $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
    seen.box = sent.drop === undefined ? '' : text
    await clock.advance(1)
    await clock.settle()

    return sent.drop
  }
  await $.session.start(START)
  await clock.settle()
  // Not on screen, or not alone: as any other message.
  expect(await type('ds')).toBeUndefined()
  expect(await type('do it')).toBeUndefined()
  expect(await type('d')).toBeUndefined()
  expect(seen.task).toEqual(['ds', 'do it', 'd'])

  expect(await type('dt')).toBe('Duckie: Talk')
  expect(seen.told.at(-1)).toEqual({ type: 'listen', on: true })
  expect(seen.box).toBe('')
  await hear({ type: 'listening' })
  expect(await type('DS')).toBe('Duckie: Stop')
  expect(seen.told.some(one => one.type === 'listen' && !one.on)).toBe(true)

  expect(await type('do')).toBe('Duckie: Other chats')
  expect(await type('d1')).toBe('Duckie: going to Pagos con tarjeta')
  expect(seen.tabs[0]?.at(-1)).toBe('bbbbbbbb')
  expect(seen.task.length).toBe(3)
  expect(seen.forks).toEqual([])
})

test('orders are understood in English too', () => {
  const orders = {
    mute: ['Mute yourself.', 'Turn off your voice', 'Answer in writing'],
    unmute: ['Unmute', 'Turn your voice back on'],
    back: ["Let's go back to the current conversation.", 'Back to the task'],
    cancel: ['Stop the task', 'Cancel that'],
    stop: ['Stop!', 'Close the microphone.', 'Shut up', 'Bye, Duckie.', 'Stop listening'],
    branch: ['I have a question.', 'Side question'],
    pair: ["Let's work together", "Let's continue with the task"],
    do: ["Okay, let's do it.", 'Take it to the conversation', 'Tell Claude what we talked about'],
  } as const
  for (const [order, said] of Object.entries(orders)) {
    for (const one of said) {
      expect([one, spokenOrder(one)]).toEqual([one, order])
    }
  }
  for (const talk of ['Stop the server on port 80', 'How do I mute the alerts?', 'Do it in Rust instead', 'I have a question about tokens']) {
    expect([talk, spokenOrder(talk)]).toEqual([talk, undefined])
  }
  expect(isGoodbye('Bye!')).toBe(true)
  expect(isGoodbye('Shut up')).toBe(false)
  expect(isInterruption('Stop')).toBe(true)

  const said = (text: string) => spokenChat(text, 'Duckie')
  expect(said("Let's go to Duckie billing.")).toBe('billing')
  expect(said('Take me to the billing report chat')).toBe('billing report')
  expect(said('Show me my chats')).toBe('')
  expect(said('Go to the main chat')).toBeUndefined()
  expect(said('Go to the login page')).toBeUndefined()
})

test('it speaks the language of Claude, and the pane stays in English', async ($, on) => {
  const { seen, clock, hear } = engine(on, 'x', true)
  on('settings.read', () => ({ value: { language: 'Español' } }))
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'listen' })
  await hear({ type: 'listening' })
  await clock.settle()
  const last = seen.told.at(-1)
  expect(last?.text).toBe('¡Hola! Te escucho.')
  expect(last?.intro).toBe('Soy Duckie, de panaderia.')
  expect(await ui.find({ type: 'Text', text: /● ON/ })).toBeDefined()
  expect((await ui.find({ key: 'stop' }))?.props.label).toBe('Stop')
  await ui.unmount()
})

const REPLY = [
  '## Login fixed',
  'The token is checked now. '.repeat(20),
  '| File | Change |',
  '| --- | --- |',
  '| auth.ts | checks the token |',
  '```ts',
  'const secret = 1',
  '```',
  '- See [the guide](http://a.b)',
].join('\n')

test('a whole reply is told with nothing lost but the code', () => {
  const told = readable(REPLY, 'The code is on screen.')
  expect(told).toMatch(/^Login fixed\. The token/)
  expect(told).toMatch(/File, Change\. auth\.ts, checks the token\. The code is on screen\. See the guide\.$/)
  expect(told).not.toMatch(/secret|---|\||http/)
})

test('a summary flows, and only points come as a list', () => {
  const brief = summaryPrompt('r', 3)
  expect(brief).toMatch(/at most 3 short sentences.*no list.*end with that question/)
  expect(brief).toMatch(/language the report is written in/)
  expect(summaryPrompt('r', 3, 'medium')).toMatch(/at most 7 short sentences.*the why/)
  expect(summaryPrompt('r', 3, 'points')).toMatch(/at most 3 key points.*one per line/)
})

test('a full telling reads the reply itself and asks no model', { options: { detail: 'full' } }, async ($, on) => {
  const { seen, clock } = engine(on, '- Listo', true)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await $.command.run({ ...COMMAND, args: '' })
  await $.turn.complete(finished(REPLY))
  await clock.advance(1)
  await clock.settle()
  expect(seen.told.findLast(one => one.type === 'say')?.text).toMatch(/^Login fixed\..*See the guide\.$/)
  expect(seen.forks).toEqual([])
  await ui.unmount()
})

test('another level can be asked for one reply', async ($, on) => {
  const { seen, clock, hear } = engine(on, '- Listo', true)
  const settle = async () => {
    await clock.advance(1)
    await clock.settle()
  }
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: 'together' })
  await hear({ type: 'listening' })
  await $.turn.complete(finished(REPLY))
  await settle()
  expect(seen.forks.length).toBe(1)
  expect(seen.forks[0]).toMatch(/at most 3 short sentences/)

  await $.command.run({ ...COMMAND, args: 'summary medium' })
  await settle()
  expect(seen.forks[1]).toMatch(/at most 7 short sentences/)

  await hear({ type: 'heard', text: 'Contame todo.' })
  await settle()
  expect(seen.told.findLast(one => one.type === 'say')?.text).toMatch(/^Login fixed\./)
  await hear({ type: 'heard', text: 'Sum it up' })
  await settle()
  expect(seen.forks.length).toBe(3)
  expect(seen.forks[2]).toMatch(/at most 3 short sentences/)
  expect(seen.task).toEqual([])
})

test('the levels are asked for by whole phrases', () => {
  expect(spokenOrder('Contame todo')).toBe('full')
  expect(spokenOrder('Read the whole reply.')).toBe('full')
  expect(spokenOrder('Dame más detalle')).toBe('medium')
  expect(spokenOrder('Dame el resumen')).toBe('brief')
  expect(spokenOrder('Dame los puntos')).toBe('points')
  expect(spokenOrder('Contame todo sobre los tokens')).toBeUndefined()
  expect(spokenOrder('Resumí el archivo de ventas')).toBeUndefined()
})

test('pauses do not cut what is dictated: it goes as one message', async ($, on) => {
  const { seen, clock, hear, say } = await talking($, on, 'x')
  const ui = await $.ui.mount(PANE)
  const shows = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
  const wait = async (ms: number) => {
    await clock.advance(ms)
    await clock.settle()
  }
  await say('Trabajemos juntos')
  await say('Quiero que el conteo')
  await wait(3000)
  // Talking again keeps it, however long that takes.
  await hear({ type: 'hearing' })
  await wait(30_000)
  expect(seen.task).toEqual([])
  await say('tenga cumpleaños')
  expect(await shows(/Not sent yet · 6 words/)).toBe(true)
  expect(await shows(/^Quiero que el conteo tenga cumpleaños$/)).toBe(true)
  await wait(4000)
  expect(seen.task.length).toBe(1)
  expect(seen.task[0]).toMatch(/^Quiero que el conteo tenga cumpleaños\n/)
  expect(await shows(/Not sent yet/)).toBe(false)
  expect(await shows(/✓ Claude has it/)).toBe(true)
  expect(seen.told.findLast(one => one.type === 'say')?.text).toBe('Sent.')

  // At once when told, or not at all.
  await say('Y navidad')
  await say('Mandalo')
  expect(seen.task[1]).toBe('Y navidad')
  await say('Y borrá todo')
  await say('Olvidalo')
  await wait(10_000)
  expect(seen.task.length).toBe(2)
  await ui.unmount()
})

test('closing the microphone keeps unsent words in the prompt', async ($, on) => {
  const { seen, clock, say } = await talking($, on, 'x')
  await say('Trabajemos juntos')
  await say('Agregá el año nuevo')
  await $.command.run({ ...COMMAND, args: 'stop' })
  await clock.advance(10_000)
  await clock.settle()
  expect(seen.task).toEqual([])
  expect(seen.box).toBe('Agregá el año nuevo')
})

test('it shows that a busy Claude has not read the words yet, and what it does', async ($, on) => {
  const { seen, clock, say } = await talking($, on, 'x')
  let enter = () => {}
  const ui = await $.ui.mount(PANE)
  const shows = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
  await say('Trabajemos juntos')
  await $.turn.start({ turnId: 'run-1', text: 'x' } as never)
  await clock.advance(65_000)
  expect(await shows(/Claude is working · 1:0[45]/)).toBe(true)
  seen.hold = new Promise<void>(resolve => {
    enter = resolve
  })
  await say('Y otra cosa')
  await clock.advance(4000)
  await clock.settle()
  expect(await shows(/Waiting for Claude to read it/)).toBe(true)
  expect(seen.told.findLast(one => one.type === 'say')?.text).toMatch(/Claude is busy/)
  enter()
  await clock.settle()
  expect(await shows(/✓ Claude has it/)).toBe(true)
  await ui.unmount()
})

test('what a tool call is about, in a few words', () => {
  expect(doingOf({ tool: 'Bash', command: 'npm t', description: 'Run the tests' })).toBe('Bash: Run the tests')
  expect(doingOf({ tool: 'Edit', file_path: '/a/b/login.ts' })).toBe('Edit: login.ts')
  expect(doingOf({ tool: 'mcp__engram__mem_save' })).toBe('mem_save')
})

test('a duck says which other one has the microphone, until that one goes quiet', async ($, on) => {
  const { clock } = engine(on, 'x', true, 'x', {
    mic: { id: 's2', name: 'Duckie in tienda', text: 'hearing you now', at: 0 },
  })
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: 'go' })
  const ui = await $.ui.mount(PANE)
  await clock.advance(1000)
  await clock.settle()
  expect(await ui.find({ type: 'Text', text: /OFF HERE · Duckie in tienda has the microphone \(hearing you now\)/ })).toBeDefined()
  expect((await ui.find({ key: 'listen' }))?.props.label).toBe('Talk here instead')
  await clock.advance(30_000)
  await clock.settle()
  expect(await ui.find({ type: 'Text', text: /○ OFF · not listening/ })).toBeDefined()
  await ui.unmount()
})

test('a recap is told and shown as it is, and a question knows it', async ($, on) => {
  const { seen, clock } = engine(on, 'Todavía no cambió nada.\n¿Lo hago?', true)
  await askAfterReport($, '¿Hacer qué?')
  const ui = await $.ui.mount(PANE)
  await clock.settle()
  expect(seen.forks.at(-1)).toMatch(/Todavía no cambió nada\. ¿Lo hago\?/)
  await ui.unmount()
})

test('the waves follow the voice and lie flat in silence, always the same size', () => {
  expect(drawWaves([])[2]).toBe('▁▁▁▁    ')
  expect(drawWaves([0, 3, 7])[2]).toBe('▁▁▄█ )))')
  expect(drawWaves([7, 0])[2]).toBe('▁▁█▁    ')
  for (const levels of [[], [1], [9, -2, 7, 7, 7, 7]]) {
    expect(drawWaves(levels).map(row => row.length)).toEqual([8, 8, 8, 8, 8])
  }
  expect(barOf(-60, -45)).toBe(0)
  expect(barOf(-45, -45)).toBe(1)
  expect(barOf(-5, -45)).toBe(7)
})

test('the nest fills with words, always the same size', () => {
  expect(drawNest(0)).toBe('\\____________/')
  expect(drawNest(20)).toBe('\\_▪▪▪________/')
  expect(drawNest(900).length).toBe(drawNest(0).length)
})

test('the pane shows the live waves only with the microphone open', async ($, on) => {
  const { hear } = await talking($, on, 'x')
  const ui = await $.ui.mount(PANE)
  await hear({ type: 'wave', bar: 7 })
  expect(await ui.find({ type: 'Text', text: /▁▁▁█ \)\)\)/ })).toBeDefined()
  await $.command.run({ ...COMMAND, args: 'stop' })
  expect(await ui.find({ type: 'Text', text: /▁/ })).toBeUndefined()
  await ui.unmount()
})

test('a fix is told from words for Claude', () => {
  expect(fixIn('Corregí login por logout.')).toEqual({ wrong: 'login', right: 'logout' })
  expect(fixIn('No dije login, dije logout')).toEqual({ wrong: 'login', right: 'logout' })
  expect(fixIn('Correct log in to logout.')).toEqual({ wrong: 'log in', right: 'logout' })
  expect(fixIn('I didn’t say login, I said logout.')).toEqual({ wrong: 'login', right: 'logout' })
  expect(fixIn('Duki se escribe D, U, C, K, I, E.')).toEqual({ wrong: 'Duki', right: 'duckie' })
  expect(fixIn('Duki se escribe de u ce ka i e')).toEqual({ wrong: 'Duki', right: 'duckie' })
  expect(fixIn('Duki is spelled D-U-C-K-I-E')).toEqual({ wrong: 'Duki', right: 'duckie' })
  expect(fixIn('No dice botón, dice menú.')).toEqual({ wrong: 'botón', right: 'menú' })
  expect(fixIn('Borrá lo último')).toBe('last')
  expect(fixIn('Por lo último.')).toBe('last')
  expect(fixIn('Por lo último que vimos, falta el login')).toBeUndefined()
  expect(fixIn('Delete the last sentence.')).toBe('last')
  for (const text of ['Cambiá rojo por azul', 'Change red to blue', 'Borrá la última fila de la tabla']) {
    expect(fixIn(text)).toBeUndefined()
  }
})

test('a fix lands on what sounds the most like it, and on nothing else', () => {
  const fix = (draft: string, wrong: string, right: string) => mend(draft, { wrong, right })
  expect(fix('Que tenba cumpleaños, sí.', 'tenga', 'tenga')).toBe('Que tenga cumpleaños, sí.')
  expect(fix('Arreglá el log in, ya.', 'login', 'logout')).toBe('Arreglá el logout, ya.')
  expect(fix('Duki habla.', 'duki', 'duckie')).toBe('Duckie habla.')
  expect(fix('Hola mundo.', 'servidor', 'x')).toBeUndefined()
  expect(dropLast('Uno. Dos tres.')).toBe('Uno.')
  expect(dropLast('Solo una')).toBe('')
})

test('dictated words show as they are said, and can be fixed before they go', async ($, on) => {
  const { seen, clock, hear, say } = await talking($, on, 'x')
  await say('Trabajemos juntos')
  const ui = await $.ui.mount(PANE)
  await hear({ type: 'hearing' })
  await hear({ type: 'partial', text: 'Revisá el' })
  expect(await ui.find({ type: 'Text', text: /Revisá el…/ })).toBeDefined()
  await say('Revisá el login.')
  expect(await ui.find({ type: 'Text', text: /Revisá el…/ })).toBeUndefined()
  // One that comes late, once the phrase has ended, is not shown.
  await hear({ type: 'partial', text: 'Revisá el log' })
  expect(await ui.find({ type: 'Text', text: /el log…/ })).toBeUndefined()
  await say('Y esto no.')
  await say('Borrá lo último.')
  await say('No dije login, dije logout.')
  expect(seen.task).toEqual([])
  await clock.advance(4000)
  await clock.settle()
  expect(seen.task.length).toBe(1)
  expect(seen.task[0]).toMatch(/^Revisá el logout\.\n/)
  await ui.unmount()
})

test('a long sentence may take the side talk to the conversation', async ($, on) => {
  const { seen, say } = await talking($, on, 'Se puede.')
  await say('¿Se puede ver en tiempo real?')
  await say(
    'Perfecto, entonces llévalo a la conversación y trabajémosla aquí, o sea, trabajémosla juntos en la conversación actual.',
  )
  expect(seen.task[0]).toMatch(/ver en tiempo real[\s\S]*Se puede\./)
  expect(isHandover('Sí, great, then take it to the conversation and work there')).toBe(true)
  expect(isHandover('¿Podés llevar todo esto a la conversación?')).toBe(true)
  for (const text of [
    'El botón lleva el texto a la conversación',
    '¿Cómo se lleva algo a la conversación?',
    'No quiero llevarlo a la conversación',
    'How do I send it to the conversation?',
  ]) {
    expect(isHandover(text)).toBe(false)
  }
})

test('a reload says that it closed the microphone', async ($, on) => {
  const { say } = await talking($, on, 'x')
  await say('Trabajemos juntos')
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /was reloaded, which closed the microphone/ })).toBeDefined()
  await ui.unmount()
})

test('what is not sent yet can be cut or fixed by hand', async ($, on) => {
  const { seen, clock, say } = await talking($, on, 'x')
  await say('Trabajemos juntos')
  await say('Revisá el login.')
  await say('Esto no va.')
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'shorten' })
  expect(await ui.find({ type: 'Text', text: /Esto no va/ })).toBeUndefined()
  await ui.press({ key: 'edit' })
  await clock.advance(5000)
  await clock.settle()
  expect(seen.drafts).toEqual(['Revisá el login.'])
  expect(seen.task).toEqual([])
  await ui.unmount()
})

test('asking for time is told from words that only mention waiting', () => {
  for (const text of [
    'Espérame.',
    'No, no. Espérame, espérame. Eférame. Espera. Entonces. Eh. Justamente. Eh.',
    'Dame un segundo',
    'Dejame pensar',
    'Wait for me',
    'Hold on a second.',
    "I'm still thinking",
    'Attends',
    'Warte mal',
  ]) {
    expect(beforeWait(text)).toBe('')
  }

  expect(beforeWait('Quiero un botón rojo, espérame')).toBe('Quiero un botón rojo')
  expect(beforeWait('Add a button. Wait.')).toBe('Add a button.')
  for (const text of [
    'Espera a que termine el login',
    'Agregá un tiempo de espera',
    'Wait for the server to start',
    'Quiero que la espera dure más',
    'No',
    'Stop',
  ]) {
    expect(beforeWait(text)).toBeUndefined()
  }
  // With words not sent yet, stopping is about them.
  expect(beforeWait('Stop', true)).toBe('')
  expect(beforeWait('Pará la tarea', true)).toBeUndefined()
})

test('asked to wait, it triples the pause, counts down, and starts again if told', async ($, on) => {
  const { seen, clock, say } = await talking($, on, 'x')
  const ui = await $.ui.mount(PANE)
  const shows = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
  const wait = async (ms: number) => {
    await clock.advance(ms)
    await clock.settle()
  }
  await say('Trabajemos juntos')
  await say('Quiero un botón')
  expect(await shows(/I send it in 4 s/)).toBe(true)
  await say('Espérame')
  expect(seen.told.findLast(one => one.type === 'say')?.text).toBe('Take your time.')
  expect(await shows(/I send it in 12 s/)).toBe(true)
  await wait(5000)
  expect(await shows(/I send it in 7 s/)).toBe(true)
  await say('Stop')
  await wait(11_000)
  expect(seen.task).toEqual([])
  // Someone still thinking talks in bits: the longer pause lasts until it goes.
  await say('que sea rojo')
  await wait(11_000)
  expect(seen.task).toEqual([])
  await wait(1000)
  expect(seen.task.length).toBe(1)
  expect(seen.task[0]).toMatch(/^Quiero un botón que sea rojo\n/)

  await say('Y otro azul')
  await wait(4000)
  expect(seen.task[1]).toBe('Y otro azul')
  await ui.unmount()
})

test('asked to wait before anything is said, it sends nothing', async ($, on) => {
  const { seen, clock, say } = await talking($, on, 'x')
  await say('Trabajemos juntos')
  await say('Espérame')
  await clock.advance(60_000)
  await clock.settle()
  expect(seen.task).toEqual([])
  await say('Agregá un test')
  await clock.advance(11_000)
  await clock.settle()
  expect(seen.task).toEqual([])
  await clock.advance(1000)
  await clock.settle()
  expect(seen.task.length).toBe(1)
})

test('in a side talk waiting is no question, and what was said is answered after', async ($, on) => {
  const { seen, clock, say } = await talking($, on, 'Es un doble.')
  await say('Espérame')
  await clock.advance(20_000)
  await clock.settle()
  expect(seen.forks).toEqual([])
  await say('¿Qué es un mock? Espérame')
  expect(seen.forks).toEqual([])
  await clock.advance(12_000)
  await clock.settle()
  expect(seen.forks.length).toBe(1)
  expect(seen.forks[0]).toMatch(/They now ask:\n¿Qué es un mock\?$/)
})

test('stop with nothing waiting to be sent still closes the microphone', async ($, on) => {
  const { seen, say } = await talking($, on, 'x')
  await say('Trabajemos juntos')
  await say('Stop')
  expect(seen.told.some(one => one.type === 'listen' && one.on === false)).toBe(true)
})

test('only a call by name wakes the duck, and what follows is kept', () => {
  for (const text of ['Hola, Duckie.', 'Hey Ducky', 'Ok, Tuki.', 'Duckie.', 'Wake up, Duckie!']) {
    expect(afterWake(text, 'Duckie')).toBe('')
  }
  expect(afterWake('Hola, Duckie, ¿qué es un mock?', 'Duckie')).toBe('¿qué es un mock?')
  expect(afterWake('Hola Don Pepe', 'Don Pepe')).toBe('')
  for (const text of ['Hola, Marta.', 'Hola', 'Duckie es un plugin', 'Ayer probé a Duckie', '']) {
    expect(afterWake(text, 'Duckie')).toBeUndefined()
  }
})

test('a permission takes a whole phrase to allow, and any plain no to deny', () => {
  for (const text of ['Sí, permitilo.', 'Si permitido.', 'Permítelo', 'Lo autorizo', 'Autorizalo', 'Yes, allow it', 'I approve it']) {
    expect(permissionIn(text)).toBe('allow')
  }
  for (const text of ['No', 'No, no.', 'No lo permitas', 'No permitido', 'No, no lo autorizo', 'Rechazalo', "Don't allow it", 'No lo hagas']) {
    expect(permissionIn(text)).toBe('deny')
  }
  for (const text of ['Sí', 'Dale, sí', 'Yes', 'Go ahead']) {
    expect(permissionIn(text)).toBe('unsure')
  }
  for (const text of ['¿Qué hace ese comando?', 'No sé qué es eso', 'Permitilo solo si no borra nada', 'Do not']) {
    expect(permissionIn(text)).toBeUndefined()
  }
  expect(isRepeat('Repetilo')).toBe(true)
  expect(isRepeat('Repetí la prueba del login')).toBe(false)
})

test('a question is answered by number, by name or in own words', () => {
  const asked = {
    question: '¿Qué base usamos?',
    options: [{ label: 'PostgreSQL (Recommended)' }, { label: 'SQLite' }, { label: 'Archivo plano' }],
  }
  expect(choiceIn('La dos', asked)).toBe('SQLite')
  expect(choiceIn('Opción número uno.', asked)).toBe('PostgreSQL (Recommended)')
  expect(choiceIn('the third', asked)).toBe('Archivo plano')
  expect(choiceIn('Quiero el archivo plano', asked)).toBe('Archivo plano')
  expect(choiceIn('Mi respuesta es Redis en memoria.', asked)).toBe('Redis en memoria')
  for (const text of ['¿Qué es SQLite?', 'No sé', 'La siete', 'La dos y la tres']) {
    expect(choiceIn(text, asked)).toBeUndefined()
  }
  expect(choiceIn('La uno y la tres', { ...asked, multiSelect: true })).toBe(
    'PostgreSQL (Recommended), Archivo plano',
  )
})

const lastSaid = (told: { type: string; text?: string }[]) =>
  told.findLast(one => one.type === 'say')?.text
const RM = { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'rm -r dist' } }

test('a permission is told and answered aloud, and a bare yes is not enough', { options: HANDS_FREE }, async ($, on) => {
  on('classic.PermissionRequest', () => ({}))
  const { seen, clock, say } = await talking($, on, 'x')
  await say('Trabajemos juntos')
  const answer = $.classic.PermissionRequest(RM as never)
  await clock.advance(1)
  await clock.settle()
  expect(lastSaid(seen.told)).toMatch(/permission to use Bash: rm -r dist\. Say "yes, allow it"/)
  await say('Sí')
  expect(lastSaid(seen.told)).toMatch(/^Say "yes, allow it"/)
  await say('La verdad no entendí')
  expect(lastSaid(seen.told)).toMatch(/rm -r dist/)
  await say('Sí, permitilo')
  expect((await answer).decision).toEqual({ behavior: 'allow' })
  expect(lastSaid(seen.told)).toBe('Allowed, this once.')

  const other = $.classic.PermissionRequest(RM as never)
  await clock.settle()
  await say('No')
  expect((await other).decision).toEqual({ behavior: 'deny' })
  await clock.advance(20_000)
  await clock.settle()
  expect(seen.task).toEqual([])
})

test('two permissions are told one after the other', { options: HANDS_FREE }, async ($, on) => {
  on('classic.PermissionRequest', () => ({}))
  const { seen, clock, say } = await talking($, on, 'x')
  const first = $.classic.PermissionRequest(RM as never)
  await clock.settle()
  const second = $.classic.PermissionRequest({ ...RM, tool_input: { command: 'npm test' } } as never)
  await clock.settle()
  expect(lastSaid(seen.told)).toMatch(/rm -r dist/)
  await say('No')
  expect((await first).decision).toEqual({ behavior: 'deny' })
  expect(lastSaid(seen.told)).toMatch(/npm test/)
  await say('Permitilo')
  expect((await second).decision).toEqual({ behavior: 'allow' })
})

test('a permission answered on screen stops waiting for the voice', { options: HANDS_FREE }, async ($, on) => {
  on('classic.PermissionRequest', () => ({}))
  on('classic.PostToolUse', () => ({}))
  const { clock, say, seen } = await talking($, on, 'Un comando.')
  const answer = $.classic.PermissionRequest(RM as never)
  await clock.settle()
  await $.classic.PostToolUse({ ...RM, hook_event_name: 'PostToolUse' } as never)
  await clock.settle()
  expect((await answer).decision).toBeUndefined()
  await say('¿Qué es rm?')
  expect(seen.forks.length).toBe(1)
})

test('with the microphone off, a permission is left to the screen', async ($, on) => {
  const { seen, clock } = engine(on, 'x', true)
  on('classic.PermissionRequest', () => ({}))
  await $.session.start(START)
  await clock.settle()
  expect((await $.classic.PermissionRequest(RM as never)).decision).toBeUndefined()
  expect(seen.told).toEqual([])
})

test('questions are answered aloud, one after another', { options: HANDS_FREE }, async ($, on) => {
  on('tool.call', { tool: 'AskUserQuestion' }, () => new Promise<never>(() => {}))
  const { seen, clock, say } = await talking($, on, 'x')
  const option = (label: string) => ({ label, description: '' })
  const questions = [
    { question: 'Which base?', header: 'Base', multiSelect: false, options: [option('Postgres'), option('SQLite')] },
    { question: 'Which tests?', header: 'Tests', multiSelect: true, options: [option('Unit'), option('Browser')] },
  ]
  const answer = $.tool.call({ tool: 'AskUserQuestion', questions } as never)
  await clock.advance(1)
  await clock.settle()
  expect(lastSaid(seen.told)).toMatch(/^Which base\? 1, Postgres\. 2, SQLite\. Say the number/)
  await say('La dos')
  expect(lastSaid(seen.told)).toMatch(/^Which tests\?/)
  await say('Unit y browser')
  const { result } = (await answer) as unknown as { result: { answers: object } }
  expect(result.answers).toEqual({ 'Which base?': 'SQLite', 'Which tests?': 'Unit, Browser' })
})


test('hands free, it rests until called and never closes', { options: HANDS_FREE }, async ($, on) => {
  const { seen, clock, hear } = engine(on, 'Un doble.', true)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start(START)
  await clock.advance(1000)
  await clock.settle()
  expect(seen.told).toEqual([{ type: 'standby' }])
  const ui = await $.ui.mount(PANE)
  const shows = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
  expect(await shows(/◐ RESTING · say "hello Duckie"/)).toBe(true)
  expect(await shows(/goes to: the current conversation/)).toBe(true)

  await hear({ type: 'woken', text: '¿Qué es un mock?' })
  await clock.settle()
  expect(await shows(/● ON/)).toBe(true)
  expect(seen.forks.length).toBe(1)

  await hear({ type: 'idle' })
  await clock.settle()
  expect(lastSaid(seen.told)).toMatch(/Say "hello Duckie" to call me/)
  expect(await shows(/RESTING/)).toBe(true)

  await hear({ type: 'woken', text: '' })
  expect(lastSaid(seen.told)).toBe('Hi! I am listening.')
  await hear({ type: 'heard', text: 'Chau Duckie' })
  await clock.settle()
  expect(await shows(/RESTING/)).toBe(true)
  expect(seen.told.some(one => one.type === 'listen' && one.on === false)).toBe(false)

  // Lost, it comes back; closed on screen, it stays closed.
  await hear({ type: 'error', message: 'no-microphone' })
  expect(await shows(/RESTING/)).toBe(false)
  await clock.advance(11_000)
  await clock.settle()
  expect(await shows(/RESTING/)).toBe(true)
  await ui.press({ key: 'stop' })
  await clock.advance(30_000)
  await clock.settle()
  expect(await shows(/○ OFF/)).toBe(true)
  await ui.unmount()
})

test('resting, it opens to ask for a permission and rests again', { options: HANDS_FREE }, async ($, on) => {
  const { seen, clock, hear } = engine(on, 'x', true)
  on('classic.PermissionRequest', () => ({}))
  await $.session.start(START)
  await clock.advance(1000)
  await clock.settle()
  const answer = $.classic.PermissionRequest(RM as never)
  await clock.settle()
  expect(seen.told.some(one => one.type === 'listen' && one.on === true)).toBe(true)
  await hear({ type: 'listening' })
  // Someone else in the room.
  await hear({ type: 'heard', text: '¿Vamos a comer?' })
  await clock.settle()
  expect(seen.forks).toEqual([])
  await hear({ type: 'heard', text: 'Sí, permitilo' })
  expect((await answer).decision).toEqual({ behavior: 'allow' })
  await clock.settle()
  expect(seen.told.filter(one => one.type === 'standby').length).toBe(2)
})

test('something asked in passing is answered aside, and work goes on', async ($, on) => {
  const { seen, clock, say } = await talking($, on, 'Un doble.')
  await say('Trabajemos juntos')
  await say('Agregá un test')
  await say('Por cierto, ¿qué es un mock?')
  expect(seen.forks.length).toBe(1)
  expect(seen.forks[0]).toMatch(/They now ask:\n¿qué es un mock\?$/)
  await clock.advance(4000)
  await clock.settle()
  expect(seen.task.length).toBe(1)
  expect(seen.task[0]).toMatch(/^Agregá un test\n/)
  // The next long reply is told as always.
  await $.turn.complete(finished(LONG))
  await clock.advance(1)
  await clock.settle()
  expect(lastSaid(seen.told)).toBe('Un doble.')

  await say('By the way, what is a stub?')
  await say('Mételo a la conversación')
  expect(seen.task.at(-1)).toMatch(/what is a stub\?/)
})

test('an aside is told by how it begins', () => {
  expect(asideIn('Espera, by the way, quiero saber esto')).toBe('quiero saber esto')
  expect(asideIn('Una pregunta aparte: ¿qué hora es?')).toBe('¿qué hora es?')
  for (const text of ['Por cierto', 'Agregá una nota aparte en el README', 'Tengo una duda con el login']) {
    expect(asideIn(text)).toBeUndefined()
  }
})

test('the talk is handed over in the words people use', () => {
  for (const text of ['Mételo a la conversación', 'Metelo en la conversación', 'Pasá la conversación', 'Pasale la conversación a Claude']) {
    expect(spokenOrder(text)).toBe('do')
  }
  expect(isHandover('Me gusta, entonces mételo a la conversación y seguimos')).toBe(true)
  expect(spokenOrder('Pasá la conversación a un archivo')).toBeUndefined()
})

// ---- Only the owner's voice ----

const FILTER = { voiceFilter: true }

/** Also records what is run to set up, and the settings changed. */
const filtering = async ($: TestEngine, on: On, stored: Record<string, unknown> = {}) => {
  const kit = engine(on, 'Un doble.', true, 'Un doble.', stored)
  const ran: string[][] = []
  const sets: [string, unknown][] = []
  on('ui.toast', () => ({ value: undefined }))
  on('classic.PermissionRequest', () => ({}))
  on('config.set', (_, e) => {
    sets.push([e.key, e.value])

    return { value: e.value }
  })
  on('process.spawn', async function* (_, e) {
    ran.push([...e.argv])
    yield { stream: 'stdout' as const, text: 'Ready: es_AR-x' }

    return { value: { code: 0, signal: null } }
  })
  await $.session.start(START)
  const settle = async (ms = 1) => {
    await kit.clock.advance(ms)
    await kit.clock.settle()
  }
  await settle()
  const open = async () => {
    await $.command.run({ ...COMMAND, args: '' })
    await settle()
    await kit.hear({ type: 'listening' })
  }
  const say = async (text: string, match?: string) => {
    await kit.hear({ type: 'heard', text, level: -20, ...(match && { match }) })
    await settle()
  }
  const told = (type: string) => kit.seen.told.filter(one => one.type === type)

  return { ...kit, ran, sets, open, say, told, settle }
}

test('the helper filters voices only when the setting is on', { options: FILTER }, async ($, on) => {
  const { seen, open } = await filtering($, on)
  await open()
  expect(seen.helpers[0]).toContain('--voice-filter')
})

test('by default the helper filters nothing', async ($, on) => {
  const { seen, open } = await filtering($, on)
  await open()
  expect(seen.helpers[0]).not.toContain('--voice-filter')
})

test('the orders about the voice are told apart', () => {
  for (const [order, texts] of [
    ['learn', ['Registrá mi voz', 'Aprendé mi voz', 'Volvé a registrar mi voz', 'Learn my voice', 'Relearn my voice']],
    ['forget-voice', ['Olvidá mi voz', 'Borrá mi voz', 'Forget my voice', 'Delete my voice']],
    ['filter-on', ['Activá el filtro de voz', 'Turn on the voice filter']],
    ['filter-off', ['Desactivá el filtro de voz', 'Apagá el filtro', 'Turn off the voice filter']],
  ] as const) {
    for (const text of texts) expect(spokenOrder(text)).toBe(order)
  }
  expect(spokenOrder('Borrá mi voz del video')).toBeUndefined()
  expect(spokenOrder('Apagá la voz')).toBe('mute')
  expect(spokenOrder('Olvidalo')).toBe('discard')
})

test('the duck asks for each phrase of a voice it learns', async ($, on) => {
  const { seen, open, say, told, hear, settle } = await filtering($, on)
  await open()
  await say('Trabajemos juntos')
  await say('Learn my voice')
  expect(told('enrol')).toEqual([{ type: 'enrol', on: true }])
  const ui = await $.ui.mount(PANE)

  await hear({ type: 'enrol', step: 1, total: 6, style: 'normal' })
  await settle()
  expect(lastSaid(seen.told)).toMatch(/In your everyday voice, say: /)
  await hear({ type: 'enrol', step: 3, total: 6, style: 'loud' })
  expect(lastSaid(seen.told)).toMatch(/Loudly, say: /)
  await hear({ type: 'enrol', step: 5, total: 6, style: 'soft', retry: 'short' })
  expect(lastSaid(seen.told)).toMatch(/too short.*Softly, say: /)
  expect(await ui.find({ type: 'Text', text: /Learning your voice · 5 of 6 · soft/ })).toBeDefined()

  await hear({ type: 'enrol-off' })
  expect(lastSaid(seen.told)).toMatch(/I kept nothing/)
  expect(await ui.find({ type: 'Text', text: /Learning your voice/ })).toBeUndefined()
  expect(seen.task).toEqual([])
  expect(seen.forks).toEqual([])
  await ui.unmount()
})

test('a learned voice turns the filter on, and the microphone comes back', async ($, on) => {
  const stored: Record<string, unknown> = {}
  const { open, hear, sets, settle, seen } = await filtering($, on, stored)
  await open()
  await hear({ type: 'enrolled' })
  await settle()
  expect(lastSaid(seen.told)).toMatch(/I know your voice/)
  expect(sets).toEqual([])
  const id = (seen.told.filter(one => one.type === 'say').at(-1) as { id?: number }).id
  await hear({ type: 'spoken', id })
  await settle()
  expect(sets).toEqual([['duckie.voiceFilter', true]])
})

test('after a setting reloads it, the microphone opens again', async ($, on) => {
  const { seen, settle } = await filtering($, on, { reopen: { id: 's1', at: 0, isResting: false } })
  await settle()
  expect(seen.told.filter(one => one.type === 'listen')).toEqual([{ type: 'listen', on: true }])
})

const PERMIT = { type: 'heard', text: 'Sí, permitilo', level: -20 }

test('with the filter, only a sure match allows, and any one denies', { options: { ...FILTER, ...HANDS_FREE } }, async ($, on) => {
  const { seen, open, hear, settle } = await filtering($, on)
  await open()
  const first = $.classic.PermissionRequest(RM as never)
  await settle()
  for (const match of ['maybe', 'low']) {
    await hear({ ...PERMIT, match })
    await settle()
    expect(lastSaid(seen.told)).toMatch(/not sure it is you/)
  }
  await hear({ ...PERMIT, match: 'sure' })
  expect((await first).decision).toEqual({ behavior: 'allow' })

  const second = $.classic.PermissionRequest(RM as never)
  await settle()
  await hear({ type: 'heard', text: 'No', level: -20, match: 'low' })
  expect((await second).decision).toEqual({ behavior: 'deny' })
})

test('only the owner\'s own voice forgets it or lifts the filter', { options: FILTER }, async ($, on) => {
  const { seen, open, say, told, hear, sets, settle } = await filtering($, on)
  await open()
  for (const text of ['Forget my voice', 'Learn my voice', 'Turn off the voice filter']) {
    await say(text, 'low')
    expect(lastSaid(seen.told)).toMatch(/only when I am sure it is you/)
  }
  expect(told('forget')).toEqual([])
  expect(told('enrol')).toEqual([])
  await say('Forget my voice', 'sure')
  expect(told('forget')).toEqual([{ type: 'forget' }])
  expect(sets).toEqual([])
  await say('Turn off the voice filter', 'sure')
  const id = (seen.told.filter(one => one.type === 'say').at(-1) as { id?: number }).id
  await hear({ type: 'spoken', id })
  await settle()
  expect(sets).toEqual([['duckie.voiceFilter', false]])
})

test('the pane tells of voices it ignores, and of the way back', { options: FILTER }, async ($, on) => {
  const { seen, open, hear, settle } = await filtering($, on)
  await open()
  const ui = await $.ui.mount(PANE)
  const shows = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
  await hear({ type: 'voiceprint', state: 'none' })
  expect(await shows(/no voice is learned/)).toBe(true)
  await hear({ type: 'voiceprint', state: 'learned' })
  expect(await shows(/no voice is learned/)).toBe(false)

  await hear({ type: 'hearing' })
  await hear({ type: 'stranger', level: -20, inARow: 1 })
  await settle()
  expect(await shows(/ignored, not your voice/)).toBe(true)
  expect(await shows(/I hear you/)).toBe(false)
  expect(await shows(/it's me, Duckie, let me in/)).toBe(false)
  await hear({ type: 'stranger', level: -20, inARow: 3 })
  expect(await shows(/it's me, Duckie, let me in/)).toBe(true)
  expect(seen.forks).toEqual([])

  await hear({ type: 'lifted' })
  await settle()
  expect(lastSaid(seen.told)).toMatch(/every voice through/)
  expect(await shows(/Every voice gets through/)).toBe(true)
  await ui.unmount()
})

test('asked to filter again, a lifted filter is put back', { options: FILTER }, async ($, on) => {
  const { open, say, told, hear, sets } = await filtering($, on)
  await open()
  await hear({ type: 'lifted' })
  await say('Turn on the voice filter', 'low')
  expect(told('filter')).toEqual([{ type: 'filter' }])
  expect(sets).toEqual([])
})

test('the voice is learned and forgotten by command too', async ($, on) => {
  const { told, hear, settle, seen } = await filtering($, on)
  await $.command.run({ ...COMMAND, args: 'learn' })
  await settle()
  expect(told('listen').length).toBe(1)
  expect(told('enrol')).toEqual([{ type: 'enrol', on: true }])
  await $.command.run({ ...COMMAND, args: 'forget' })
  expect(told('forget')).toEqual([{ type: 'forget' }])
  await hear({ type: 'forgotten' })
  await settle()
  expect(lastSaid(seen.told)).toMatch(/forgot your voice/)
  expect(seen.forks).toEqual([])
})

test('learning with no model downloads it first, then goes on', async ($, on) => {
  const { open, say, hear, ran, told, settle } = await filtering($, on)
  await open()
  await say('Learn my voice')
  await hear({ type: 'enrol-missing' })
  await settle()
  expect(ran[0]?.at(-1)).toBe('filter')
  expect(told('enrol').length).toBe(2)
})

test('setup downloads the voice model when the filter is on', { options: FILTER }, async ($, on) => {
  const { ran, settle } = await filtering($, on)
  await $.command.run({ ...COMMAND, args: 'setup' })
  await settle()
  expect(ran[0]?.slice(-2)).toEqual(['en', 'filter'])
})

test('a permission asked while learning stops the learning', { options: HANDS_FREE }, async ($, on) => {
  const { open, hear, told, settle } = await filtering($, on)
  await open()
  await hear({ type: 'enrol', step: 1, total: 6, style: 'normal' })
  void $.classic.PermissionRequest(RM as never)
  await settle()
  expect(told('enrol')).toEqual([{ type: 'enrol', on: false }])
})

test('without hands free, permissions and questions are only for the screen', async ($, on) => {
  on('classic.PermissionRequest', () => ({}))
  const onScreen = { questions: [], answers: { 'Which base?': 'Postgres' } }
  on('tool.call', { tool: 'AskUserQuestion' }, () => ({ result: onScreen }) as never)
  const { seen, clock, say } = await talking($, on, 'x')
  await say('Trabajemos juntos')
  const answer = await $.classic.PermissionRequest(RM as never)
  await clock.advance(1)
  await clock.settle()
  expect(answer.decision).toBeUndefined()
  expect(lastSaid(seen.told)).toBe('I need your permission on screen to use Bash.')
  await $.tool.call({
    tool: 'AskUserQuestion',
    questions: [
      {
        question: 'Which base?',
        header: 'Base',
        multiSelect: false,
        options: [{ label: 'Postgres', description: '' }, { label: 'SQLite', description: '' }],
      },
    ],
  } as never)
  await clock.advance(1)
  await clock.settle()
  expect(lastSaid(seen.told)).toBe('I need you to choose on screen. Which base? Postgres, or SQLite.')
})

test('the side talk is handed over however it is asked for', async ($, on) => {
  for (const text of [
    'Ah claro, llévala la conversación',
    'Llévalo a conversación',
    'Me interesa, llevá lo último a la conversación',
    'Llevá un resumen a la conversación',
    'Llevá esto a la conversación',
    'Quiero que lleves esto a la conversación',
    'Necesito que lo pongas en la conversación actual',
    'Me gustaría pasar el resumen a la conversación',
    'Pasá todo lo que hablamos a la conversación',
    'Pasá la conversación',
  ]) {
    expect([text, isHandover(text)]).toEqual([text, true])
  }
  for (const text of [
    'No la lleves a la conversación',
    'No quiero que lo pongas en la conversación',
    '¿Qué pasa si lo llevás a la conversación?',
    '¿Cómo hago para llevarlo a la conversación?',
    'Pasá la conversación a un archivo',
    'El botón lleva el texto a la conversación',
    'Poné el botón en la conversación',
  ]) {
    expect([text, isHandover(text)]).toEqual([text, false])
  }
  expect(spokenOrder('Trabajamos juntos')).toBe('pair')
  expect(spokenOrder('Trabajamos en la tarea')).toBeUndefined()

  const { seen, clock, say } = await talking($, on, 'Un doble.')
  await say('Trabajemos juntos')
  await say('Por cierto, ¿qué es un mock?')
  await clock.settle()
  await say('Pasá la conversación')
  await clock.settle()
  expect(seen.task).toHaveLength(1)
  expect(seen.task[0]).toMatch(/qué es un mock[\s\S]*Un doble\./)
})

// ---- One turn at a time ----

const mics = (told: { type: string; on?: boolean }[]) =>
  told.filter(one => one.type === 'listen').map(one => one.on)

test(
  'with press to talk, the microphone closes once the words go',
  { options: { pressToTalk: true } },
  async ($, on) => {
    const { seen, clock, hear, say } = await talking($, on, 'Un doble.')
    await say('Trabajemos juntos')
    await say('Revisá el login.')
    await say('Y el logout.')
    expect(mics(seen.told)).toEqual([true])
    await clock.advance(4000)
    await clock.settle()
    expect(seen.task[0]).toMatch(/Revisá el login\. Y el logout\./)
    expect(mics(seen.told)).toEqual([true, false])

    // Pressed again, it is still the same talk.
    const ui = await $.ui.mount(PANE)
    await ui.press({ key: 'listen' })
    await hear({ type: 'listening' })
    await say('Ahora los tests.')
    await clock.advance(4000)
    await clock.settle()
    expect(seen.task[1]).toMatch(/Ahora los tests\./)
    expect(mics(seen.told)).toEqual([true, false, true, false])
    await ui.unmount()
  },
)

test('with press to talk, a side question closes it too', { options: { pressToTalk: true } }, async ($, on) => {
  const { seen, say } = await talking($, on, 'Un doble.')
  await say('¿Qué es un mock?')
  expect(mics(seen.told)).toEqual([true, false])
  expect(lastSaid(seen.told)).toBe('Un doble.')
})

test('without press to talk, or hands free, it stays open', async ($, on) => {
  const { seen, say } = await talking($, on, 'Un doble.')
  await say('¿Qué es un mock?')
  expect(mics(seen.told)).toEqual([true])
})

test(
  'hands free wins over press to talk',
  { options: { pressToTalk: true, ...HANDS_FREE } },
  async ($, on) => {
    const { seen, say } = await talking($, on, 'Un doble.')
    await say('¿Qué es un mock?')
    expect(mics(seen.told)).not.toContain(false)
  },
)

test('right after a resume, the duck reads the saved conversation', async ($, on) => {
  const { seen, clock } = engine(on, 'Falta la revisión.')
  on('session.messages', () => ({
    value: [
      { role: 'user', text: '¿Qué falta de la 0.26.2?', toolUses: [] },
      { role: 'assistant', text: 'Falta la revisión de seguridad.', toolUses: [] },
    ],
  }) as never)
  seen.isResumed = true
  await $.session.start(START)
  await $.command.run({ ...COMMAND, args: '¿Qué quedó pendiente?' })
  await clock.advance(1)
  await clock.settle()
  expect(seen.forks.at(-1)).toMatch(/Claude: Falta la revisión de seguridad\./)
})

// ---- Tapping the space bar ----

test('two quick taps are told from other ways of pressing a key', () => {
  /** What pressing at those times comes to. */
  const pressing = (...times: number[]) => {
    const told: string[] = []
    let ending: { at: number; then: () => void } | undefined
    const taps = createTaps()
    for (const at of [...times, Infinity]) {
      if (ending && ending.at <= at) ending.then()
      if (at === Infinity) break
      taps.press(at, {
        after: (ms, then) => {
          const mine = { at: at + ms, then }
          ending = mine

          return { cancel: () => void (ending === mine && (ending = undefined)) }
        },
        twice: () => told.push('twice'),
        typed: n => told.push(`typed ${n}`),
      })
    }

    return told
  }
  const held = (from: number, wait: number, every: number) =>
    [from, ...Array.from({ length: 20 }, (_, i) => from + wait + i * every)]

  expect(pressing(1000)).toEqual(['typed 1'])
  expect(pressing(1000, 1150)).toEqual(['twice'])
  expect(pressing(1000, 1150, 5000, 5200)).toEqual(['twice', 'twice'])
  expect(pressing(1000, 1600)).toEqual(['typed 1', 'typed 1'])
  // Held, whatever the keyboard's pace.
  expect(pressing(...held(1000, 500, 30))).not.toContain('twice')
  expect(pressing(...held(1000, 250, 33))).not.toContain('twice')
  expect(pressing(...held(1000, 600, 100))).not.toContain('twice')
})

test('asked in the infinitive, the talk is handed over too', () => {
  expect(isHandover('llevarlo a la conversación.')).toBe(true)
  // What the transcription makes of "llevalo".
  expect(isHandover('Llevando a la conversación.')).toBe(true)
  expect(isHandover('Estoy llevando a la conversación a un amigo')).toBe(false)
  expect(isHandover('Llevarlo a la conversación sería un error')).toBe(false)
})
