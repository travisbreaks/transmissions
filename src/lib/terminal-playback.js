// Loaded as a classic script before the terminal's inline transcript.
// One play attempt owns one element until it ends, fails, or is cancelled.
function createTransmissionPlayback({ main, aside, clipUrl, enabled, fast, scroll }) {
  const STALL_MS = 5000
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
  let active = null
  let pausedAt = null
  let pausedTime = 0
  let fade = null

  // Pause the watchdog and dramatic beats together, including scroll pauses.
  const now = () => (pausedAt ?? performance.now()) - pausedTime

  function start(cue) {
    const attempt = ++cue.attempt
    const failed = () => {
      // A delayed rejection can belong to a previous use of this element.
      if (active === cue && cue.attempt === attempt) cue.failed = true
    }
    try { cue.el.play().catch(failed) } catch { failed() }
  }

  function setPaused(paused) {
    if (paused === (pausedAt !== null)) return
    if (paused) {
      pausedAt = performance.now()
      if (active) {
        active.attempt++
        active.el.pause()
      }
    } else {
      pausedTime += performance.now() - pausedAt
      pausedAt = null
      if (active && enabled() && !fast() && !active.failed &&
          !active.el.error && !active.el.ended && active.el.paused) start(active)
    }
  }

  async function ready() {
    while (pausedAt !== null && !fast()) await delay(50)
  }

  async function wait(ms) {
    if (fast()) return delay(Math.min(30, ms))
    const end = now() + ms
    while (!fast()) {
      await ready()
      const left = end - now()
      if (left <= 0 || fast()) return
      await delay(Math.min(50, left))
    }
  }

  function stop(fadeOut = false) {
    if (fade) fade()
    const cue = active
    active = null
    if (!cue) return
    const el = cue.el
    if (!fadeOut || el.paused || el.ended) {
      el.pause()
      return
    }
    // Only a deliberate skip fades a playing clip. Cancel the timer before
    // reusing the element, even if replay is clicked during the fade.
    const volume = el.volume
    let step = 0
    const timer = setInterval(() => {
      el.volume = volume * (1 - ++step / 20)
      if (step === 20) fade()
    }, 25)
    fade = () => {
      clearInterval(timer)
      el.pause()
      el.volume = volume
      fade = null
    }
  }

  function begin(el, file) {
    if (!file || fast() || !enabled()) return null
    stop()
    el.src = clipUrl(file)
    el.load()
    active = { el, file, attempt: 0, failed: false, position: -1, movedAt: now() }
    if (pausedAt === null) start(active)
    return active
  }

  // Test the same clock before AND after printing the final character.
  // A hung request must be silenced before printing continues, or its audio
  // could start late over the next speaker.
  function advancing(cue) {
    if (!cue || cue !== active) return false
    const el = cue.el
    if (el.ended) {
      active = null
      return false
    }
    if (el.currentTime > cue.position) {
      cue.position = el.currentTime
      cue.movedAt = now()
    }
    if (cue.failed || el.error || now() - cue.movedAt >= STALL_MS) {
      console.warn('Terminal: continuing in text for this clip', cue.file)
      stop()
      return false
    }
    return true
  }

  // The first two productions predate character timestamps. Keep their
  // line-break spacing and pace their letters against actual media progress.
  function estimate(text, duration) {
    const breaks = text.split('\n').length - 1
    const ms = Math.max(8, Math.round((duration * 1000 - breaks * 200) / text.length))
    let t = 0
    return text.split('').map(ch => {
      const at = t
      t += ch === '\n' ? 200 : ms
      return at
    })
  }

  async function typePart(text, cue, times, holds, put, readingTimes) {
    let i = 0
    while (i < text.length && cue && !fast()) {
      await ready()
      if (!advancing(cue)) break
      const elapsed = cue.el.currentTime * 1000
      const before = i
      while (i < text.length && times[i] <= elapsed) put(text[i++])
      if (i !== before) scroll()
      await delay(16)
    }

    // Finish a failed or muted line once, from the first unprinted character.
    const flush = cue && cue.el.ended
    const pauses = new Map(holds || [])
    for (; i < text.length; i++) {
      await ready()
      if (!flush && !fast() && pauses.has(i)) await wait(pauses.get(i))
      put(text[i])
      scroll()
      const newline = text[i] === '\n'
      if (fast()) await delay(newline ? 8 : 2)
      else if (flush) await delay(4)
      else {
        const step = readingTimes && i + 1 < readingTimes.length
          ? readingTimes[i + 1] - readingTimes[i] : 32
        await wait(newline ? 200 : step)
      }
    }
  }

  async function finish(cue) {
    while (cue && !fast()) {
      await ready()
      if (!advancing(cue)) return
      await delay(40)
    }
  }

  async function print(msg, line, cursor) {
    let node = document.createTextNode('')
    line.insertBefore(node, cursor)
    function put(ch) {
      if (ch === '\n') {
        line.insertBefore(document.createElement('br'), cursor)
        node = document.createTextNode('')
        line.insertBefore(node, cursor)
      } else {
        node.textContent += ch
      }
    }

    let text = msg.text
    const split = msg.asideAudio && msg.asideSplit ? text.indexOf(msg.asideSplit) : -1
    if (split > 0) {
      const boot = text.slice(0, split)
      text = text.slice(split)
      const times = estimate(boot, msg.asideDuration || 16)
      const cue = begin(aside, msg.asideAudio)
      await typePart(boot, cue, times, null, put, times)
      if (cue && active === cue && !cue.el.ended) {
        const dots = document.createElement('div')
        dots.className = 'term-thinking'
        line.appendChild(dots)
        scroll()
        await finish(cue)
        dots.remove()
      }
      if (!fast()) await wait(1200)
    }

    await ready()
    const cue = begin(main, msg.audioFile)
    const times = msg.ct?.length === text.length ? msg.ct : estimate(text, msg.audioDuration || 0)
    await typePart(text, cue, times, msg.holds, put, split > 0 ? times : null)
    cursor.remove()
    await finish(cue)
    if (msg.holdAfter && !fast()) await wait(msg.holdAfter)
    await wait(400)
  }

  return { print, stop, setPaused, ready, wait }
}
