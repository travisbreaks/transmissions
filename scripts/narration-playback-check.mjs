// After the site build: node scripts/narration-playback-check.mjs
// Run both real player scripts in document order. The fake media element only
// records state and dispatches events. No browser, network, media or timers.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'

const dist = new URL('../dist/', import.meta.url)

// Only the controls' markup is needed. Keep the button handlers, labels,
// speed values, initial icon styles and inert state from the actual build.
function controls(html) {
  const nodes = []
  const stack = []
  for (const [tag] of html.matchAll(/<\/?(?:button|audio|div|span|svg)\b[^>]*>/g)) {
    if (tag.startsWith('</')) { stack.pop(); continue }
    const attrs = Object.fromEntries(Array.from(tag.matchAll(/([\w-]+)="([^"]*)"/g), m => [m[1], m[2]]))
    const classes = new Set((attrs.class || '').split(/\s+/))
    const listeners = new Map()
    const element = {
      id: attrs.id, dataset: { speed: attrs['data-speed'] },
      inert: /\sinert(?:\s|=|>)/.test(tag),
      style: { display: /display:\s*none/.test(attrs.style) ? 'none' : '' },
      ancestors: stack.slice(),
      classList: {
        add: name => classes.add(name),
        remove: name => classes.delete(name),
        contains: name => classes.has(name),
        toggle(name, on) { if (on) classes.add(name); else classes.delete(name) }
      },
      getAttribute: name => attrs[name] ?? null,
      setAttribute(name, value) { attrs[name] = String(value) },
      getBoundingClientRect: () => ({ left: 10, width: 200, bottom: 50 }),
      addEventListener(type, callback) {
        if (!listeners.has(type)) listeners.set(type, [])
        listeners.get(type).push(callback)
      },
      emit(type, props) {
        for (const callback of listeners.get(type) || []) callback.call(this, { type, target: this, ...props })
      },
      querySelectorAll(selector) {
        return document.querySelectorAll(selector).filter(n => n.ancestors.includes(this))
      },
      querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null }
    }
    nodes.push(element)
    stack.push(element)
  }
  const document = {
    getElementById: id => nodes.find(n => n.id === id) ?? null,
    querySelectorAll: selector => nodes.filter(n => n.classList.contains(selector.slice(1))),
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null }
  }
  return document
}

async function check(html, slug) {
  const inline = Array.from(html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g), m => m[1])
    .filter(script => script.includes('lpToggle'))
  assert.equal(inline.length, 2, 'expected in-page and floating player scripts')
  assert.equal((html.match(/<audio\b[^>]*id="listen-audio"/g) || []).length, 1)
  assert.doesNotMatch(html, /<audio\b[^>]*\bautoplay\b/i)
  const document = controls(html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, ''))
  const byId = document.getElementById
  const audio = byId('listen-audio')
  const page = byId('listen-btn')
  const fp = byId('fp')
  const floating = byId('fp-btn')
  const handler = page.getAttribute('onclick')
  assert.match(handler, /^\s*lpToggle\(\);?\s*$/)
  const label = slug.startsWith('060-')
    ? 'Play earlier narration, before the September 16 text correction' : 'Play narration'
  assert.equal(page.getAttribute('aria-label'), label)

  let plays = 0
  let nextPlay = () => Promise.resolve()
  Object.assign(audio, {
    paused: true, ended: false, error: null, playbackRate: 1, currentTime: 0, duration: NaN,
    play() {
      plays++
      this.ended = this.paused = false
      this.emit('play')
      return nextPlay()
    },
    pause() {
      if (this.paused) return
      this.paused = true
      this.emit('pause')
    }
  })
  let scroll
  class IntersectionObserver {
    constructor(callback) { this.callback = callback }
    observe(target) {
      assert.equal(target, document.querySelector('.listen-player'))
      scroll = (visible, bottom) => this.callback([{ isIntersecting: visible, boundingClientRect: { bottom } }])
    }
  }
  const context = createContext({ document, IntersectionObserver, addEventListener() {} })
  context.window = context
  for (const script of inline) runInContext(script, context, { filename: slug })
  const pageClick = () => runInContext(handler, context)
  const floatingClick = () => floating.emit('click')

  function state(playing) {
    assert.equal(audio.paused, !playing, 'media state')
    assert.equal(page.classList.contains('playing'), playing, 'inline playing class')
    const expected = playing ? label.replace(/^Play/, 'Pause') : label
    for (const [button, prefix] of [[page, '.icon-'], [floating, '.fp-']]) {
      assert.equal(button.getAttribute('aria-label'), expected, button.id)
      assert.equal(button.querySelector(prefix + 'play').style.display === 'none', playing)
      assert.equal(button.querySelector(prefix + 'pause').style.display === 'none', !playing)
    }
  }
  function visible(shown) {
    assert.equal(fp.inert, !shown, 'hidden floating controls must be inert')
    assert.equal(fp.getAttribute('aria-hidden'), String(!shown))
    assert.equal(fp.classList.contains('fp-on'), shown)
  }
  state(false)
  visible(false)
  scroll(false, 900) // the player is below the viewport
  visible(false)
  scroll(false, -10)
  visible(true)
  scroll(true, 250)
  visible(false)
  assert.equal(plays, 0, 'no autoplay on load or scroll')

  // A rejected request can follow an initial play event. Both views must reset.
  nextPlay = () => Promise.reject(new Error('denied'))
  pageClick()
  await Promise.resolve()
  state(false)
  scroll(false, -10)
  floatingClick()
  await Promise.resolve()
  state(false)
  assert.equal(plays, 2)

  // A stale rejection must not cancel a newer successful request.
  let rejectOld
  nextPlay = () => new Promise((_, reject) => { rejectOld = reject })
  floatingClick()
  state(true)
  floatingClick()
  state(false)
  nextPlay = () => Promise.resolve()
  scroll(true, 250)
  pageClick()
  rejectOld(new Error('interrupted'))
  await Promise.resolve()
  state(true)
  assert.ok(byId('lp-scrubber').classList.contains('active'))

  audio.duration = 120
  audio.emit('loadedmetadata')
  for (const [prefix, fraction, time] of [['lp', 0.25, '0:30'], ['fp', 0.75, '1:30']]) {
    if (prefix === 'fp') scroll(false, -10)
    byId(prefix + '-track').emit('click', { clientX: 10 + 200 * fraction })
    assert.equal(audio.currentTime, 120 * fraction)
    audio.emit('timeupdate')
    for (const panel of ['lp', 'fp']) {
      assert.equal(byId(panel + '-cur').textContent, time)
      assert.equal(byId(panel + '-tot').textContent, '2:00')
      assert.equal(byId(panel + '-fill').style.width, fraction * 100 + '%')
    }
    const target = prefix === 'lp' ? '1.25' : '1.5'
    const groups = ['.speed-btn', '.fp-speed'].map(document.querySelectorAll)
    groups[prefix === 'lp' ? 0 : 1].find(b => b.dataset.speed === target).emit('click')
    assert.equal(audio.playbackRate, Number(target))
    audio.emit('ratechange')
    for (const group of groups) {
      assert.deepEqual(group.filter(b => b.classList.contains('active')).map(b => b.dataset.speed), [target])
    }
  }
  floatingClick()
  state(false)
  floatingClick()
  state(true)
  audio.pause() // external pause, with no button click
  state(false)
  scroll(true, 250)
  pageClick()
  state(true)
  pageClick()
  state(false)
  pageClick()
  audio.paused = audio.ended = true
  audio.emit('ended')
  state(false)
  pageClick()
  state(true)
  audio.error = { code: 3 }
  audio.emit('error')
  state(false)
}

const tested = []
for (const dir of readdirSync(dist, { withFileTypes: true })) {
  if (!dir.isDirectory() || !/^\d+-/.test(dir.name)) continue
  const html = readFileSync(new URL(dir.name + '/index.html', dist), 'utf8')
  if (!/id="listen-(?:audio|btn)"/.test(html)) continue
  try { await check(html, dir.name) }
  catch (error) { console.error('Narration check failed:', dir.name); throw error }
  tested.push(dir.name.split('-')[0])
}
assert.ok(tested.length, 'no built narration pages found')
console.log('Narration controls passed on ' + tested.length + ' built pages: ' + tested.join(', '))
