// Run after the site build. No browser, audio device, network or real timers.
// The real terminal runtime runs against an inert media clock.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { runInNewContext, Script } from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = file => readFileSync(root + file, 'utf8')
const runtime = read('src/lib/terminal-playback.js').trim()
const scenes = new Map()
for (const name of readdirSync(root + 'src/content/transmissions')) {
  if (!name.endsWith('.md')) continue
  const source = read('src/content/transmissions/' + name)
  const slug = name.slice(0, -3)
  if (!source.includes('const TRANSCRIPT = [') || !existsSync(root + 'dist/' + slug + '/index.html')) continue
  const html = read('dist/' + slug + '/index.html')
  const scripts = Array.from(html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g), m => m[1].trim())
  const player = scripts.findIndex(s => s.includes('const TRANSCRIPT = ['))
  assert.ok(player > 0 && scripts.indexOf(runtime) >= 0 && scripts.indexOf(runtime) < player, slug)
  const scene = scripts[player]
  new Script(scene, { filename: name })
  const extract = s => s.match(/const TRANSCRIPT = (\[[\s\S]*?\n  \]);/)[1]
  assert.equal(extract(scene), extract(source), slug + ': built transcript')
  const rows = runInNewContext(extract(scene)).filter(m => m.speaker !== 'system')
  assert.ok(rows.every(m => m.audioFile && m.audioDuration > 0))
  await checkLineStart(scene, rows, slug)
  scenes.set(slug.split('-')[0], rows)
}
for (const id of ['999', '1001', '1003']) assert.ok(scenes.has(id), 'missing terminal ' + id)
assert.ok(!read('dist/055-pain-as-signal/index.html').includes(runtime))

// Exercise the actual scene function before its media runtime takes over.
// A request during the dots belongs to the line about to print. A request
// made after printing begins belongs to the following line.
async function checkLineStart(scene, rows, slug) {
  const source = scene.match(/async function typeMessage\([\s\S]*?\n  \}/)?.[0]
  assert.ok(source, slug + ': typeMessage missing')
  const node = () => ({ appendChild() {}, removeChild() {} })
  for (const mode of ['wait', 'cancel', 'late']) {
    const state = {
      audioEnabled: false, audioPending: false, prevSpeaker: '',
      document: { createElement: node }, body: node(), SPEAKER_META: {},
      fmtTime: () => '', escHtml: s => s, scrollToBottom() {},
      setAudioState(on, pending) {
        state.audioEnabled = on
        state.audioPending = pending
      },
    }
    let calls = 0
    state.playback = {
      async ready() {},
      async wait() {
        if (mode === 'late') return
        state.setAudioState(true, true)
        if (mode === 'cancel') state.setAudioState(false, false)
      },
      async print(row) {
        assert.equal(row, rows[calls])
        const enabled = state.audioEnabled && !state.audioPending
        const expected = mode === 'wait' || (mode === 'late' && calls > 0)
        assert.equal(enabled, expected, slug + ': ' + mode + ' at ' + row.audioFile)
        if (mode === 'late' && calls === 0) state.setAudioState(true, true)
        if (mode === 'wait') state.setAudioState(false, false)
        calls++
      },
    }
    const print = runInNewContext('(' + source + ')', state)
    for (const row of rows) await print(row.speaker, row.text, row.delay || 800, row)
    assert.equal(calls, rows.length)
  }
  console.log(slug + ': pending, cancelled and mid-line requests passed on ' + rows.length + ' lines')
}

function simulate() {
  const state = { ms: 0, steps: 0, audio: true, fast: false, log: [], warnings: [], hook: () => {} }
  const intervals = new Set()
  class MediaClock {
    volume = 1
    paused = true
    currentTime = 0
    played = 0
    limit = Infinity
    load() {
      this.currentTime = 0
      this.ended = false
      this.error = null
      this.paused = true
      state.log.push([this.src, state.ms])
    }
    play() { this.played++; this.paused = false; return Promise.resolve() }
    pause() { this.paused = true }
    advance(ms) {
      if (this.paused || this.ended) return
      this.currentTime = Math.min(this.limit, this.duration, this.currentTime + ms / 1000)
      if (this.currentTime >= this.duration) this.ended = this.paused = true
    }
  }
  const main = new MediaClock(), aside = new MediaClock()
  function tick(callback, ms) {
    assert.ok(++state.steps < 200000 && Number.isFinite(ms) && ms >= 0, 'unbounded wait')
    ms = Math.ceil(ms)
    state.ms += ms
    main.advance(ms)
    aside.advance(ms)
    for (const timer of intervals) {
      timer.left -= ms
      while (intervals.has(timer) && timer.left <= 0) { timer.left += timer.ms; timer.callback() }
    }
    state.hook()
    callback()
  }
  const factory = runInNewContext(runtime + '\ncreateTransmissionPlayback', {
    performance: { now: () => state.ms },
    setTimeout: tick,
    setInterval(callback, ms) {
      const t = { callback, ms, left: ms }
      intervals.add(t)
      return t
    },
    clearInterval: t => intervals.delete(t),
    console: { warn: (...args) => state.warnings.push(args) },
    document: {
      createElement: tag => ({ tag, remove() {} }),
      createTextNode: initial => {
        let value = initial
        return {
          get textContent() { return value },
          set textContent(v) { value = v; state.letters.push([v.slice(-1), main.currentTime]) }
        }
      }
    }
  })
  const control = factory({
    main, aside, clipUrl: file => file,
    enabled: () => state.audio, fast: () => state.fast, scroll() {}
  })
  async function print(msg) {
    state.letters = []
    const nodes = []
    const line = { insertBefore(node) { nodes.push(node) }, appendChild() {} }
    let removed = false
    main.duration = msg.audioDuration + (msg.ct ? 0.4 : 0)
    aside.duration = msg.asideDuration
    await control.print(msg, line, { remove() { removed = true } })
    assert.ok(removed)
    assert.equal(nodes.map(n => n.tag === 'br' ? '\n' : n.textContent).join(''), msg.text)
  }
  return Object.assign(state, { main, aside, control, print })
}

for (const [id, rows] of scenes) {
  const expected = { '999': 26, '1001': 19, '1003': 74 }[id]
  if (expected) assert.equal(rows.length, expected)
  let count = 0
  for (const row of rows) {
    const timed = id === '1003' || !!row.ct
    if (timed) {
      assert.equal(row.ct.length, row.text.length)
      assert.ok(row.ct.every((n, i) => Number.isFinite(n) && n >= (row.ct[i - 1] ?? 0)))
    }
    const s = simulate()
    await s.print(row)
    assert.equal(s.warnings.length, 0)
    assert.ok(s.main.ended && s.ms >= s.main.duration * 1000 + (row.holdAfter || 0) + 399)
    if (timed) {
      const marks = row.ct.filter((_, i) => row.text[i] !== '\n')
      assert.equal(marks.length, s.letters.length)
      s.letters.forEach(([, time], i) => {
        const skew = time * 1000 - marks[i]
        assert.ok(skew >= -0.001 && skew <= 16.001, row.audioFile + ': early or late character ' + i)
      })
    }
    if (row.asideAudio) {
      assert.ok(s.aside.ended)
      assert.deepEqual(s.log.map(c => c[0]), [row.asideAudio, row.audioFile])
      assert.ok(s.log[1][1] >= row.asideDuration * 1000 + 1199)
    }
    count += s.log.length
    const reader = simulate()
    reader.audio = false
    await reader.print(row)
    assert.equal(reader.log.length, 0)
    if (timed) {
      const cadence = row.text.split('').reduce((n, c) => n + (c === '\n' ? 200 : 32), 0)
      const holds = (row.holds || []).reduce((n, pair) => n + pair[1], 0)
      assert.equal(reader.ms, cadence + holds + (row.holdAfter || 0) + 400)
    }
  }
  assert.equal(count, rows.length + rows.filter(r => r.asideAudio).length)
  console.log(id + ': ' + count + ' simulated clips, all lines complete in both modes')
}

const cue = { text: 'AB\nCD', audioFile: 'clock', audioDuration: 1, ct: [130, 250, 340, 510, 710], holdAfter: 600 }
for (const position of [0, 0.45, 1.34]) {
  const s = simulate()
  s.main.limit = position
  await s.print(cue)
  assert.ok(s.main.paused && !s.main.ended && s.ms >= 6000 && s.ms < 8000)
  assert.equal(s.warnings.length, 1)
  s.main.limit = Infinity
  await s.print(cue)
  assert.ok(s.main.ended)
}
for (const position of [0.2, 1.25]) {
  const s = simulate()
  let pause
  s.hook = () => {
    if (!pause && s.main.currentTime >= position) {
      pause = [s.ms, s.main.currentTime]
      s.control.setPaused(true)
    } else if (s.main.paused && pause && s.ms - pause[0] >= 8100) {
      assert.equal(s.main.currentTime, pause[1])
      s.control.setPaused(false)
      s.hook = () => {}
    }
  }
  await s.print(cue)
  assert.ok(s.ms >= 10500 && s.main.ended)
  assert.equal(s.main.played, 2)
  assert.equal(s.warnings.length, 0)
}
for (const mode of ['error', 'denied', 'resume-denied', 'mute', 'skip', 'late-rejection']) {
  const s = simulate()
  let rejectAttempt
  if (mode === 'denied') s.main.play = () => Promise.reject(Error('blocked'))
  if (mode === 'late-rejection') {
    s.main.play = () => {
      s.main.paused = false
      delete s.main.play
      return new Promise((resolve, reject) => { rejectAttempt = reject })
    }
  }
  s.hook = () => {
    if (s.main.currentTime < 0.2) return
    s.hook = () => {}
    if (mode === 'mute') { s.audio = false; s.control.stop() }
    if (mode === 'error') s.main.error = true
    if (mode === 'skip') { s.fast = true; s.control.stop(true) }
    if (mode === 'resume-denied' || mode === 'late-rejection') {
      s.control.setPaused(true)
      if (mode === 'resume-denied') s.main.play = () => Promise.reject(Error('blocked'))
      s.control.setPaused(false)
      if (rejectAttempt) rejectAttempt(Error('old play request interrupted'))
    }
  }
  await s.print(cue)
  if (mode === 'skip') {
    s.control.stop()
    s.fast = false
    await s.print(cue)
    assert.equal(s.main.volume, 1)
    assert.ok(s.main.ended)
  }
  if (mode === 'late-rejection') assert.ok(s.main.ended)
  assert.ok(s.main.paused && s.ms < 5000)
  assert.equal(s.warnings.length, Number(['error', 'denied', 'resume-denied'].includes(mode)))
}
const split = simulate()
split.aside.limit = 0.5
await split.print(scenes.get('1001').find(m => m.asideAudio))
assert.ok(split.aside.paused && split.main.ended && split.warnings.length === 1)
console.log('Terminal stall, pause, blocked start, resume, mute, skip, replay and aside tests passed.')
