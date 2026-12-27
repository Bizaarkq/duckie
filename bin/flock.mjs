// Keeps the ducks of several sessions apart: one speaks at a time, one listens at
// a time, and the one listening knows what the others are saying.
//
// The two turns are abstract sockets, which the system frees when a process ends,
// however it ends. What ducks tell each other goes through a socket file in a
// folder only this user can open.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'

const RETRY_MS = 100
const TAKE_TRIES = 30
// The room and the speaker's buffer hold a voice a moment after it ends.
const LINGER_MS = 400
const RECENT_MS = 30 * 60_000

const lock = address =>
  new Promise((resolve, reject) => {
    const server = createServer(socket => socket.destroy())
    server.once('error', error =>
      error.code === 'EADDRINUSE' ? resolve(undefined) : reject(error),
    )
    server.listen(address, () => {
      server.unref()
      resolve(server)
    })
  })

/** One message a line; anything else is dropped. */
const follow = (socket, take) => {
  socket.on('error', () => {})
  createInterface({ input: socket })
    .on('line', line => {
      try {
        take(JSON.parse(line))
      } catch {
        // Not one of ours.
      }
    })
    .on('error', () => {})
}

const send = (socket, message) => socket.write(`${JSON.stringify(message)}\n`)

export const createFlock = ({ home, id, name, onTaken, onHushed }) => {
  const run = join(home, 'run')
  mkdirSync(run, { recursive: true, mode: 0o700 })
  const file = join(run, 'ears.sock')
  const last = join(run, 'last-spoke')
  const address = turn => `\0duckie:${home}:${turn}`

  let floor
  let line
  let ears
  const others = new Map()
  let overheard = { text: '', at: 0 }

  const yieldFloor = () => {
    floor?.close()
    floor = undefined
    line?.destroy()
    line = undefined
  }

  /** Waits for its turn to speak; false once `isWanted` says it no longer matters. */
  const takeFloor = async isWanted => {
    while (floor === undefined) {
      if (!isWanted()) return false
      const mine = await lock(address('mouth'))

      if (mine === undefined) {
        await sleep(RETRY_MS)
      } else if (isWanted()) {
        floor = mine
      } else {
        mine.close()

        return false
      }
    }

    return isWanted()
  }

  /** Tells whoever listens, so it does not take this voice for the person's. */
  const announce = text => {
    if (ears !== undefined) return

    if (line === undefined || line.destroyed) {
      line = connect(file)
      follow(line, message => {
        if (message.type === 'hush') onHushed()
      })
    }

    send(line, { type: 'saying', text })
  }

  /** Whether another duck was the last to speak, not long ago. */
  const spokeLast = () => {
    let before

    try {
      before = JSON.parse(readFileSync(last, 'utf8'))
    } catch {
      // Nobody has spoken yet.
    }

    writeFileSync(last, JSON.stringify({ id, at: Date.now() }), { mode: 0o600 })

    return before !== undefined && before.id !== id && Date.now() - before.at < RECENT_MS
  }

  const dropEars = () => {
    if (ears === undefined) return
    const { channel, turn } = ears
    ears = undefined
    for (const socket of others.keys()) socket.destroy()
    others.clear()
    // The file goes first: once the turn is free, another duck makes its own.
    channel.close()
    turn.close()
  }

  const openChannel = () =>
    new Promise((resolve, reject) => {
      rmSync(file, { force: true })
      const channel = createServer(socket => {
        follow(socket, message => {
          if (message.type === 'saying') {
            others.set(socket, `${others.get(socket) ?? ''} ${message.text}`)
          } else if (message.type === 'take' && ears !== undefined) {
            dropEars()
            onTaken(String(message.name))
          }
        })
        socket.on('close', () => {
          if (others.has(socket)) {
            overheard = { text: others.get(socket), at: Date.now() }
            others.delete(socket)
          }
        })
      })
      channel.once('error', reject)
      channel.listen(file, () => {
        channel.unref()
        resolve(channel)
      })
    })

  /** Takes the microphone, from another duck if one has it. */
  const takeEars = async () => {
    for (let i = 0; i < TAKE_TRIES && ears === undefined; i += 1) {
      const turn = await lock(address('ears'))

      if (turn !== undefined) {
        ears = { turn, channel: await openChannel() }
      } else {
        const socket = connect(file)
        socket.on('error', () => {})
        send(socket, { type: 'take', name })
        await sleep(RETRY_MS)
        socket.destroy()
      }
    }

    return ears !== undefined
  }

  /** What other ducks are saying, or have only just said. */
  const heard = () =>
    others.size > 0
      ? [...others.values()].join(' ')
      : Date.now() - overheard.at < LINGER_MS
        ? overheard.text
        : null

  const hushOthers = () => {
    for (const socket of others.keys()) send(socket, { type: 'hush' })
  }

  return { takeFloor, yieldFloor, announce, spokeLast, takeEars, dropEars, heard, hushOthers }
}
