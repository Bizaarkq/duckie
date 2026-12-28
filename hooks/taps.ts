type Timer = { cancel: () => void }

// Between the two taps of one gesture. A held key repeats faster than anyone
// taps twice, and starts to repeat later than the second tap would come.
const MIN_GAP_MS = 60
const MAX_GAP_MS = 350
// Quiet before the first tap: the repeats of a held key come with none.
const QUIET_MS = 700
// A third press this soon after the second is a held key, on a quick keyboard.
const SURE_MS = 120

type On = {
  after: (ms: number, then: () => void) => Timer
  twice: () => void
  /** What was pressed was no gesture, but as many spaces. */
  typed: (times: number) => void
}

/** Tells two quick taps of a key from any other way of pressing it. */
export const createTaps = () => {
  let waiting = 0
  let last = -Infinity
  let isFirst = false
  let ending: Timer | undefined

  const press = (at: number, on: On) => {
    const gap = at - last
    const isTwice = isFirst && gap >= MIN_GAP_MS && gap <= MAX_GAP_MS
    ending?.cancel()
    last = at
    isFirst = !isTwice && gap >= QUIET_MS

    waiting += 1
    ending = on.after(isTwice ? SURE_MS : MAX_GAP_MS, () => {
      const times = waiting
      waiting = 0

      if (isTwice) {
        on.twice()
      } else {
        on.typed(times)
      }
    })
  }

  return { press, isWaiting: () => waiting > 0 }
}
