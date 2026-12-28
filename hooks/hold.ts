// A terminal tells of a key pressed, never of one let go. Held, the keyboard
// repeats it many times a second: the repeats ending is the letting go.
type Timer = { cancel: () => void }

// The wait before the first repeat, which keyboards set anywhere up to a second.
const FIRST_GAP_MS = 1100
const GAP_MS = 400
// Two quick taps are no hold.
const REPEATS = 3

type On = {
  after: (ms: number, then: () => void) => Timer
  hold: () => void
  release: () => void
  /** Let go too soon to be a hold. */
  tap: (times: number) => void
}

/** Tells a key held from one tapped, given each time it arrives. */
export const createHold = () => {
  let times = 0
  let ending: Timer | undefined

  const press = (on: On) => {
    times += 1

    if (times === REPEATS) {
      on.hold()
    }

    ending?.cancel()
    ending = on.after(times < REPEATS ? FIRST_GAP_MS : GAP_MS, () => {
      const total = times
      times = 0

      if (total >= REPEATS) {
        on.release()
      } else {
        on.tap(total)
      }
    })
  }

  return { press, isDown: () => times > 0 }
}
