#!/usr/bin/env node
/**
 * readalong-check.mjs: regression check for the read-along word map.
 *
 * Runs the ACTUAL inline script from src/components/ReadAlong.astro inside a
 * minimal DOM model (no dependencies) and asserts the one property that matters:
 * on any sidecar mismatch the page text is preserved byte-for-byte, and on a
 * match every word is wrapped and the text is still byte-equal.
 *
 * Cases: matching sidecar; mismatching sidecar; sidecar exhausted before the
 * page ends (Sources block); a blockquote with and without stray ">" tokens;
 * then every built page under dist/ that has a public/<slug>.timing.json.
 * Finally, for each such slug with a markdown source, the narration extractor's
 * token stream is compared with the sidecar (the sidecar-to-source contract).
 *
 *   npm run build && node scripts/readalong-check.mjs
 *
 * Exit code 1 on any failure. Added 2026-09-06 after 072's quoted verdict lost
 * its first paragraph on the live page (a ">" token in the sidecar).
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const astroSrc = readFileSync(path.join(ROOT, 'src/components/ReadAlong.astro'), 'utf8')
const m = astroSrc.match(/<script is:inline>([\s\S]*?)<\/script>/)
if (!m) throw new Error('ReadAlong.astro: inline script not found')
const SCRIPT = m[1]

// ---------- minimal DOM ----------
class DNode { constructor() { this.parentNode = null } }
class DText extends DNode {
  constructor(t) { super(); this.nodeType = 3; this.textContent = t }
}
class DFragment extends DNode {
  constructor() { super(); this.nodeType = 11; this.childNodes = [] }
  appendChild(n) { n.parentNode = this; this.childNodes.push(n); return n }
}
class DElement extends DNode {
  constructor(tag) {
    super(); this.nodeType = 1; this.tagName = tag.toUpperCase(); this.childNodes = []
    this.className = ''; this._cls = new Set()
    const self = this
    this.classList = {
      add: (c) => self._cls.add(c),
      remove: (c) => self._cls.delete(c),
      contains: (c) => self.hasClass(c),
    }
  }
  hasClass(c) { return this._cls.has(c) || String(this.className).split(/\s+/).includes(c) }
  appendChild(n) {
    if (n instanceof DFragment) { for (const c of n.childNodes) { c.parentNode = this; this.childNodes.push(c) } n.childNodes = []; return n }
    n.parentNode = this; this.childNodes.push(n); return n
  }
  replaceChild(newNode, oldNode) {
    const i = this.childNodes.indexOf(oldNode)
    if (i < 0) throw new Error('replaceChild: not a child')
    const ins = newNode instanceof DFragment ? newNode.childNodes : [newNode]
    for (const c of ins) c.parentNode = this
    this.childNodes.splice(i, 1, ...ins)
    oldNode.parentNode = null
    return oldNode
  }
  get textContent() { return this.childNodes.map((c) => c.textContent).join('') }
  set textContent(t) { const tn = new DText(t); tn.parentNode = this; this.childNodes = [tn] }
  // Selector support is what ReadAlong uses: ".class", "tag", and comma lists of either.
  matches(sel) {
    return sel.split(',').map((s) => s.trim()).some((s) => (s[0] === '.' ? this.hasClass(s.slice(1)) : this.tagName === s.toUpperCase()))
  }
  closest(sel) {
    let e = this
    while (e && e instanceof DElement) { if (e.matches(sel)) return e; e = e.parentNode }
    return null
  }
  querySelectorAll(sel) {
    const out = []
    ;(function walk(e) { for (const c of e.childNodes) { if (c instanceof DElement) { if (c.matches(sel)) out.push(c); walk(c) } } })(this)
    return out
  }
  getBoundingClientRect() { return { top: 100, bottom: 120 } }
  scrollIntoView() {}
  addEventListener() {}
}

function makeDocument(contentEl, audioEl) {
  return {
    getElementById: (id) => (id === 'listen-audio' ? audioEl : null),
    querySelector: (sel) => (sel === '.content' ? contentEl : null),
    createTreeWalker: (root) => {
      const list = []
      ;(function walk(e) { for (const c of e.childNodes) { if (c instanceof DText) list.push(c); else if (c instanceof DElement) walk(c) } })(root)
      let i = -1
      return { nextNode() { i++; return i < list.length ? list[i] : null } }
    },
    createDocumentFragment: () => new DFragment(),
    createElement: (t) => new DElement(t),
    createTextNode: (t) => new DText(t),
  }
}

// ---------- tiny HTML parser for the .content subtree of a built page ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ldquo: '\u201c', rdquo: '\u201d', lsquo: '\u2018', rsquo: '\u2019', hellip: '\u2026', mdash: '\u2014', ndash: '\u2013', middot: '\u00b7', larr: '\u2190', rarr: '\u2192' }
function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
    return Object.prototype.hasOwnProperty.call(ENT, e) ? ENT[e] : all
  })
}
const VOID = new Set(['br', 'img', 'hr', 'source', 'input', 'meta', 'link', 'path', 'wbr'])
function parseHtml(html) {
  const root = new DElement('div'); root.className = 'root'
  const stack = [root]
  const re = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)([^>]*)>|([^<]+)/g
  let t
  while ((t = re.exec(html))) {
    if (t[0].startsWith('<!--')) {
      const note = new DElement('comment')
      note.nodeType = 8
      Object.defineProperty(note, 'textContent', {value: t[0].slice(4, -3)})
      stack[stack.length - 1].appendChild(note)
      continue
    }
    if (t[1]) { // close tag
      const name = t[1].toUpperCase()
      for (let i = stack.length - 1; i > 0; i--) { if (stack[i].tagName === name) { stack.length = i; break } }
      continue
    }
    if (t[2]) { // open tag
      const name = t[2].toLowerCase()
      if (name === 'script' || name === 'style') { // raw text: skip to the closing tag
        const close = html.indexOf('</' + name, re.lastIndex)
        re.lastIndex = close < 0 ? html.length : close
        continue
      }
      const el = new DElement(name)
      const attrs = t[3] || ''
      el.hasAttribute = attr => new RegExp('(?:^|\\s)' + attr + '(?=\\s|=|$)').test(attrs)
      for (const attr of ['start', 'value']) {
        const match = new RegExp('(?:^|\\s)' + attr + '\\s*=\\s*["\']?(-?\\d+)').exec(attrs)
        if (match) el[attr] = Number(match[1])
      }
      const cm = /class\s*=\s*"([^"]*)"/.exec(t[3] || '')
      if (cm) el.className = cm[1]
      stack[stack.length - 1].appendChild(el)
      if (!VOID.has(name) && !/\/\s*$/.test(t[3] || '')) stack.push(el)
      continue
    }
    if (t[4]) stack[stack.length - 1].appendChild(new DText(decode(t[4])))
  }
  return root
}
function contentFromBuiltPage(html) {
  const open = /<div class="content[^"]*"[^>]*>/.exec(html)   // Astro appends data-astro-cid-* to the tag
  const start = open ? open.index : -1
  if (start < 0) throw new Error('no .content div in page')
  // walk forward to the matching </div>
  let depth = 0, i = start
  const re = /<div\b|<\/div>/g
  re.lastIndex = start
  let t
  while ((t = re.exec(html))) {
    if (t[0] === '<div') depth++
    else { depth--; if (depth === 0) { i = re.lastIndex; break } }
  }
  const root = parseHtml(html.slice(start, i))
  return root.childNodes.find((c) => c instanceof DElement)
}

// ---------- run one case ----------
async function runCase(label, contentEl, sidecarWords, expectAccept, metadata = {}, route = label) {
  const ps = contentEl.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li').filter((p) => !p.closest('.listen-player'))
  const before = ps.map((p) => p.textContent)
  const audio = { paused: true, currentTime: 0, addEventListener() {} }
  const document = makeDocument(contentEl, audio)
  const warnings = []
  const fakeConsole = { warn: (...a) => warnings.push(a.join(' ')), log() {}, error() {} }
  const windowStub = { addEventListener() {}, matchMedia: () => ({ matches: false }), innerHeight: 800 }
  const fetchStub = () => Promise.resolve({ ok: true, json: () => Promise.resolve({ version: 1, ...metadata, words: sidecarWords }) })
  const fn = new Function('document', 'window', 'location', 'fetch', 'NodeFilter', 'requestAnimationFrame', 'console', SCRIPT)
  fn(document, windowStub, { pathname: '/transmissions/' + route + '/' }, fetchStub, { SHOW_TEXT: 4 }, () => {}, fakeConsole)
  for (let k = 0; k < 5; k++) await new Promise((r) => setImmediate(r))
  const after = ps.map((p) => p.textContent)
  const preserved = before.every((b, i) => b === after[i])
  const wrapped = contentEl.querySelectorAll('span').filter((s) => s.hasClass('ra-w')).length
  const accepted = warnings.length === 0 && wrapped > 0
  // expectAccept === null: acceptance is not asserted (untracked, undeployed sidecar); preservation still is
  const okCase = preserved && (accepted || wrapped === 0) && (expectAccept === null || accepted === expectAccept)
  const tag = okCase ? (expectAccept === null && !accepted ? 'WARN' : 'OK  ') : 'FAIL'
  console.log(`${tag} ${label}: preserved=${preserved} accepted=${accepted} (expected ${expectAccept === null ? 'any' : expectAccept}) wrapped=${wrapped}${warnings.length ? ' warn=' + warnings[0] : ''}`)
  if (!preserved) {
    before.forEach((b, i) => { if (b !== after[i]) console.log(`      p[${i}] before: ${JSON.stringify(b.slice(0, 80))}\n      p[${i}] after:  ${JSON.stringify(after[i].slice(0, 80))}`) })
  }
  return okCase
}
const toWords = (s) => s.split(/\s+/).filter(Boolean).map((w, i) => ({ w, s: i, e: i + 0.5 }))

let failures = 0
const check = async (...a) => { if (!(await runCase(...a))) failures++ }

// Run the same timing logic with a manual media clock. No Audio object,
// network, browser or live animation loop. Check both orders of play/fetch.
for (const started of [false, true]) {
  const content = parseHtml('<div class="content"><p>The <em>last</em> word.</p></div>').childNodes[0]
  const handlers = {}, frames = []
  const audio = {
    paused: !started, currentTime: 0, src: started ? '/clock.mp3?v=3' : '/clock.mp3',
    addEventListener(key, fn) { handlers[key] = fn }
  }
  const words = [{ w: 'The', s: 1, e: 1.5 }, { w: 'last', s: 2, e: 2.5 }, { w: 'word.', s: 3, e: 4 }]
  const execute = new Function('document', 'window', 'location', 'fetch', 'requestAnimationFrame', SCRIPT)
  execute(makeDocument(content, audio),
    { addEventListener() {}, matchMedia: () => ({ matches: true }) },
    { pathname: '/clock/' }, async url => {
      assert.equal(url, '/transmissions/clock.timing.json' + (started ? '?v=3' : ''))
      return { ok: true, json: async () => ({ words }) }
    },
    fn => frames.push(fn))
  await new Promise(r => setImmediate(r))
  assert.equal(frames.length, Number(started))
  const spans = content.querySelectorAll('span')
  assert.equal(spans.length, 3)
  const active = () => spans.filter(el => el.hasClass('ra-active')).map(el => el.textContent).join('')
  function at(time, word, done) {
    audio.currentTime = time
    assert.equal(frames.length, 1)
    frames.shift()()
    assert.equal(active(), word)
    assert.equal(spans.filter(el => el.hasClass('ra-done')).length, done)
  }
  audio.paused = false
  handlers.play()
  handlers.playing()
  at(0, '', 0)
  assert.ok(!content.hasClass('ra-dim'))
  at(1, 'The', 0)
  at(1.5, '', 1)
  at(3.9, 'word.', 2)
  handlers.seeked()
  at(2.2, 'last', 1)
  assert.ok(content.hasClass('ra-dim'))
  audio.paused = true
  handlers.pause()
  at(2.2, '', 1)
  assert.ok(!content.hasClass('ra-dim'))
  handlers.seeked()
  assert.equal(frames.length, 0)
  audio.paused = false
  handlers.play()
  at(3, 'word.', 2)
  at(4, '', 3)
  assert.ok(!content.hasClass('ra-dim'))
  at(0, '', 0)
  audio.ended = true
  handlers.ended()
  at(0, '', 0)
  assert.equal(frames.length, 0)
  console.log('OK   clock: intro, gaps, seek, pause, end and replay, started before fetch=' + started)
}

// synthetic cases
await check('silent decoration', parseHtml('<div class="content"><p>Egger <span class="narration-silent">🦞</span> filed.</p></div>').childNodes[0], toWords('Egger filed.'), true)
await check('matching', parseHtml('<div class="content"><p>Keep every word.</p></div>').childNodes[0], toWords('Keep every word.'), true)
await check('mismatching', parseHtml('<div class="content"><p>Keep every word.</p></div>').childNodes[0], toWords('Keep different word.'), false)
await check('inline-link-punctuation', parseHtml('<div class="content"><p>See <a href="/x">Rocket</a>. Then <em>more</em> text.</p></div>').childNodes[0], toWords('See Rocket. Then more text.'), true)
await check('exhausted-tail', parseHtml('<div class="content"><p>First paragraph here.</p><p><strong>Sources</strong> not narrated.</p></div>').childNodes[0], toWords('First paragraph here.'), true)
const bq = '<div class="content"><p>Verdict, inside baseball and all:</p><blockquote><p>Round 2 banked to canon.</p><p>The bonus is the finding.</p></blockquote><p>After the quote.</p></div>'
await check('blockquote-with-stray-markers', parseHtml(bq).childNodes[0], toWords('Verdict, inside baseball and all: > Round 2 banked to canon. > > The bonus is the finding. After the quote.'), false)
await check('blockquote-clean', parseHtml(bq).childNodes[0], toWords('Verdict, inside baseball and all: Round 2 banked to canon. The bonus is the finding. After the quote.'), true)
// headings, ordered lists and inline code (057 and 059, 2026-12-18)
const hl = '<div class="content"><p>Intro line.</p><h2 id="x">The Taxonomy</h2><ol>\n<li><strong>Data Exposure</strong>: public URLs</li>\n<li><p>Loose item</p></li>\n</ol><p>After.</p></div>'
await check('heading-and-spoken-list-numbers', parseHtml(hl).childNodes[0], toWords('Intro line. The Taxonomy 1. Data Exposure: public URLs 2. Loose item After.'), true)
await check('list-numbers-not-spoken', parseHtml(hl).childNodes[0], toWords('Intro line. The Taxonomy Data Exposure: public URLs Loose item After.'), true)
await check('heading-missing-from-narration', parseHtml(hl).childNodes[0], toWords('Intro line. 1. Data Exposure: public URLs 2. Loose item After.'), false)
const cd = '<div class="content"><p>Caught a <code>&#x3C;system-reminder></code> block in <code>memory/log.md</code> today.</p></div>'
await check('code-span-not-spoken', parseHtml(cd).childNodes[0], toWords('Caught a block in memory/log.md today.'), true)
await check('code-span-spoken', parseHtml(cd).childNodes[0], toWords('Caught a system-reminder block in memory/log.md today.'), false)
await check('code-inside-a-word-is-not-skipped', parseHtml('<div class="content"><p>Run pre<code>flight</code> now.</p></div>').childNodes[0], toWords('Run pre now.'), false)

const strictCases = [

["stop before heading","<p>Keep.</p><!-- narration:stop --><h2>Out.</h2>","Keep.",true],
["stop before heading overrun","<p>Keep.</p><!-- narration:stop --><h2>Out.</h2>","Keep. Out.",false],
["stop before list","<p>Keep.</p><!--narration:stop--><ol><li>Out.</li></ol>","Keep.",true],
["stop before list overrun","<p>Keep.</p><!--narration:stop--><ol><li>Out.</li></ol>","Keep. 1. Out.",false],
["stop before rule","<p>Keep.</p><!-- narration:stop --><hr><p>Out.</p>","Keep.",true],
["stop before rule overrun","<p>Keep.</p><!-- narration:stop --><hr><p>Out.</p>","Keep. Out.",false],
["stop before wrapper","<p>Keep.</p><!-- narration:stop --><section><blockquote><p>Out.</p></blockquote></section>","Keep.",true],
["stop before wrapper overrun","<p>Keep.</p><!-- narration:stop --><section><p>Out.</p></section>","Keep. Out.",false],
["other comment is not stop","<p>Keep.</p><!-- note about narration:stop --><p>Out.</p>","Keep.",false],
["stop within paragraph","<p>Keep. <!-- narration:stop -->Out.</p>","Keep.",true],
["stop within paragraph overrun","<p>Keep. <!-- narration:stop -->Out.</p>","Keep. Out.",false],
["sources with colon","<p>Keep.</p><p><strong>Sources</strong>: books.</p>","Keep.",true],
["sources with colon overrun","<p>Keep.</p><p><strong>Sources</strong>: books.</p>","Keep. Sources: books.",false],
["sources in mid sentence","<p>Keep.</p><p>Sources for <strong>Sources</strong> today.</p>","Keep. Sources for Sources today.",true],
["mid sentence hides tail","<p>Keep.</p><p>Sources for <strong>Sources</strong> today.</p>","Keep.",false],
["not sources","<p>Keep.</p><p><strong>Sources of light</strong></p>","Keep. Sources of light",true],
["not sources short","<p>Keep.</p><p><strong>Sources of light</strong></p>","Keep.",false],
["split code","<p>Run <code>pre</code>view today.</p>","Run pre view today.",false],
["split link","<p>Run <a href='/x'>pre</a>view today.</p>","Run pre view today.",false],
["split emphasis","<p>A <em>un</em>ion.</p>","A un ion.",false],
["joined code","<p>Run <code>pre</code>view today.</p>","Run preview today.",true],
["separate link comma","<p>A <a href='/x'>thing</a>, once.</p>","A thing , once.",false],
["joined at break","<p>A<br>word.</p>","Aword.",false],
["separate at break","<p>A<br>word.</p>","A word.",true],
["joined loose list","<ol><li><p>One</p><p>two.</p></li></ol>","1. Onetwo.",false],
["joined nested list","<ol><li>One<ul><li>two.</li></ul></li></ol>","1. Onetwo.",false],
["nested list unsupported","<ul><li>One <ol><li>two.</li></ol></li></ul>","One two.",false],
["first level heading","<h1>Title</h1><p>Text</p>","Title Text",true],
["first level heading missing","<h1>Title</h1><p>Text</p>","Text",false],
["silent ordinary placeholder","<p>Keep <code>&lt;amount&gt;</code> dollars.</p>","Keep dollars.",false],
["spoken ordinary placeholder","<p>Keep <code>&lt;amount&gt;</code> dollars.</p>","Keep <amount> dollars.",true],
["unspoken comparison","<p>Stay <code>&lt; 2 &gt;</code> away.</p>","Stay away.",false],
["two adjacent tags","<p>Place <code>&lt;x&gt;&lt;y&gt;</code> here.</p>","Place here.",false],
["marker after stop ignored","<p>Text</p><!-- narration:stop --><ol><li><ul><li>Item</li></ul></li></ol>","Text",true],
  ['list repeats an ordinal in the sentence', '<ol><li>1. Item</li></ol>', '1. 1. Item', true],
  ['list starts with year', '<ol><li>2025. Item</li></ol>', '1. 2025. Item', true],
  ['reversed list counts down', '<ol reversed><li>Two</li><li>One</li></ol>', '2. Two 1. One', true],
  ['reversed list wrong', '<ol reversed><li>Two</li><li>One</li></ol>', '1. Two 2. One', false],
  ['tag omitted before word', '<p>Try <code>&lt;system-reminder&gt;</code> here.</p>', 'Try here.', true],
  ['another omission', '<p>Try <code>&lt;other&gt;</code> here.</p>', 'Try here.', false],
  ['ordinary code before word', '<p>Run <code>log</code> report.</p>', 'Run log report.', true],
  ['explicit stop overrun', '<p>First.</p><!-- narration:stop --><p>Next.</p>', 'First. Next.', false],
  ['wrong list ordinal', '<ol><li>First</li></ol>', '7. First', false],
  ['start attribute', '<ol start="3"><li>Third</li></ol>', '3. Third', true],
  ['wrong start', '<ol start="3"><li>Third</li></ol>', '1. Third', false],
  ['number in prose', '<ol><li>2026. Stay.</li></ol>', '2026. Stay.', true],
  ['value reset', '<ol><li value="5">Five</li><li>Six</li></ol>', '5. Five 6. Six', true],
  ['wrong reset', '<ol><li value="5">Five</li><li>Six</li></ol>', '5. Five 2. Six', false],
  ['omitted path', '<p>See <code>memory/log.md</code> here.</p>', 'See here.', false],
  ['code prefix', '<p>Try <code>pre</code>view here.</p>', 'Try view here.', false],
  ['tag prefix', '<p>Try <code>&lt;system-reminder&gt;</code>view here.</p>', 'Try view here.', false],
  ['spoken exact tag', '<p>Try <code>&lt;system-reminder&gt;</code> here.</p>', 'Try <system-reminder> here.', true],
  ['truncated word list', '<p>Every last word.</p>', 'Every last', false],
  ['truncated paragraph list', '<p>All.</p><p>Missing.</p>', 'All.', false],
  ['explicit stop', '<p>All.</p><!-- narration:stop --><p>Unspoken.</p>', 'All.', true],
  ['joined words', '<p>End less.</p>', 'Endless.', false],
]
for (const [name, html, spoken, ok] of strictCases) {
  await check(name, parseHtml('<div class="content">' + html + '</div>').childNodes[0], toWords(spoken), ok)
}

const clocks = '<div class="content"><p>First second last.</p></div>'
for (const [label, mutate] of [
  ['missing-end', words => { delete words[1].e }],
  ['missing-start', words => { delete words[0].s }],
  ['string-start', words => { words[0].s = "0" }],
  ['null-end', words => { words[0].e = null }],
  ['negative-start', words => { words[0].s = -1 }],
  ['zero-duration', words => { words[0].e = words[0].s }],
  ['reversed-interval', words => { words[1].e = 0.5 }],
  ['duplicate-start', words => { words[1].s = words[0].s }],
  ['out-of-order', words => { words[1].s = 3 }],
  ['overlap', words => { words[1].s = 0.49 }],
  ['non-finite', words => { words[2].e = Infinity }],
  ['invalid-last', words => { words[2].s = NaN }],
]) {
  const words = toWords('First second last.')
  mutate(words)
  await check('timing:' + label, parseHtml(clocks).childNodes[0], words, false)
}
const contiguous = toWords('First second last.')
contiguous[0].e = contiguous[1].s
await check('timing:touching-intervals', parseHtml(clocks).childNodes[0], contiguous, true)

// Identical words can belong to an unreviewed trial or a different edition.
for (const [label, meta, lights] of [
  ['legacy', {}, true],
  ['correct-page', { slug: 'page' }, true],
  ['wrong-page', { slug: 'other' }, false],
  ['review', { review_required: true }, false],
  ['invalid-review', { review_required: 'false' }, false],
  ['null-review', { review_required: null }, false],
  ['private-marker', { method: 'private local alignment trial' }, false],
  ['cleared', { review_required: false }, true],
]) {
  await check('status:' + label, parseHtml(clocks).childNodes[0], contiguous, lights, meta, 'page')
}

// Check in both directions. The intersection alone hides an orphan sidecar.
const dist = path.join(ROOT, 'dist')
const pub = path.join(ROOT, 'public')
// Release stages dist/. Inspect the actual copies before checking the word mapping.
function timingNames(folder, prefix = '') {
  if (!existsSync(folder)) return []
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix + entry.name
    if (entry.isDirectory()) return timingNames(path.join(folder, entry.name), relative + '/')
    return entry.name.endsWith('.timing.json') ? [relative] : []
  })
}
function pendingReview(d) {
  return d.review_required !== false &&
    (d.review_required !== undefined || d.method === 'private local alignment trial')
}
const input = new Set(timingNames(pub))
const output = new Set(timingNames(dist))
for (const name of new Set([...input, ...output])) {
  if (name.includes('/') || !input.has(name) || !output.has(name)) {
    failures++
    console.log('FAIL inventory:' + name + ': expected a top-level timing file in both public and dist')
    continue
  }
  const built = readFileSync(path.join(dist, name))
  if (!built.equals(readFileSync(path.join(pub, name)))) {
    failures++
    console.log('FAIL bytes:' + name + ': built timing differs from public')
  }
  const d = JSON.parse(built)
  if (pendingReview(d)) {
    failures++
    console.log('FAIL review:' + name + ': timing still awaits review')
  }
}
const slugs = existsSync(dist) ? readdirSync(dist).filter((d) => existsSync(path.join(dist, d, 'index.html')) && existsSync(path.join(pub, d + '.timing.json'))) : []
for (const name of readdirSync(pub).filter((f) => f.endsWith('.timing.json'))) {
  const slug = name.slice(0, -'.timing.json'.length)
  if (!slugs.includes(slug)) {
    failures++
    console.log('FAIL route:' + slug + ': public timing file has no built page')
  }
}
if (!slugs.length) console.log('(no dist/<slug>/index.html + public/<slug>.timing.json pairs found; run npm run build)')
// Every sidecar under public/ ships with a working-tree deploy (git tracking is
// not a deployment boundary: the untracked 049 experiment went live 2026-09-06),
// so every sidecar MUST map. The only exemption is an explicit, documented one:
// a slug listed in scripts/readalong-unsupported.txt is checked for text
// preservation only.
const unsupportedFile = path.join(ROOT, 'scripts/readalong-unsupported.txt')
const unsupported = new Set(existsSync(unsupportedFile)
  ? readFileSync(unsupportedFile, 'utf8').split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean)
  : [])
if (!slugs.length) { failures++; console.log('FAIL no dist/<slug>/index.html + public/<slug>.timing.json pairs: run npm run build first') }
for (const slug of slugs) {
  const html = readFileSync(path.join(dist, slug, 'index.html'), 'utf8')
  const sidecar = JSON.parse(readFileSync(path.join(pub, slug + '.timing.json'), 'utf8'))
  // The synthetic DOM provides a fake player. Verify what the builder actually put
  // on this page, including the exact version of the inline highlighting script.
  const scripts = Array.from(html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g), m => m[1].trim())
  const markup = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, '')
  const players = (markup.match(/<audio\b[^>]*>/g) || []).filter(tag => /\sid="listen-audio"/.test(tag))
  const src = players[0]?.match(/\ssrc="([^"]+)"/)?.[1]
  if (scripts.filter(s => s === SCRIPT.trim()).length !== 1) {
    failures++
    console.log('FAIL script:' + slug + ': expected the current read-along script exactly once')
  }
  if (players.length !== 1 || !src || new URL(src, 'https://travisbreaks.org').pathname !== '/transmissions/' + slug + '.mp3') {
    failures++
    console.log('FAIL recording:' + slug + ': check the player and recording address')
  }
  const exempt = unsupported.has(slug)
  const wrongPage = sidecar.slug !== undefined && sidecar.slug !== slug
  const expected = pendingReview(sidecar) || wrongPage ? false : exempt ? null : true
  await check('live:' + slug + (exempt ? ' (documented unsupported experiment: preservation only)' : ''), contentFromBuiltPage(html), sidecar.words, expected, sidecar, slug)
  if (wrongPage) { failures++; console.log(`FAIL identity:${slug}: sidecar declares slug ${JSON.stringify(sidecar.slug)}`) }
}

// extractor parity: sidecar tokens vs the narration extractor's token stream
const extractor = path.join(ROOT, 'scripts/narrate-with-timing.py')
for (const slug of slugs) {
  const md = path.join(ROOT, 'src/content/transmissions', slug + '.md')
  if (!existsSync(md)) continue
  const sidecar = JSON.parse(readFileSync(path.join(pub, slug + '.timing.json'), 'utf8'))
  const py = `
import importlib.util, json, sys, hashlib
from pathlib import Path
spec = importlib.util.spec_from_file_location('nwt', ${JSON.stringify(extractor)})
mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
secs = mod.extract_sections(Path(${JSON.stringify(md)}), stop_at_sources=True)
paras = [p for s in secs for p in s]
print(json.dumps({"tokens": " ".join(paras).split(), "sha": hashlib.sha256("\\n\\n".join(paras).encode()).hexdigest()}))
`
  let out
  try { out = JSON.parse(execFileSync('python3', ['-c', py], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } })) } catch (e) { failures++; console.log(`FAIL parity:${slug}: extractor did not run: ${String(e.message).split('\n')[0]}`); continue }
  const got = sidecar.words.map((w) => w.w)
  const exp = out.tokens
  let i = 0
  while (i < got.length && i < exp.length && got[i] === exp[i]) i++
  const equal = i === got.length && i === exp.length
  const hashOk = sidecar.source_sha256 ? sidecar.source_sha256 === out.sha : null
  const hashNote = hashOk === null ? 'hash=absent(pre-2026-09-06 sidecar)' : (hashOk ? 'hash=match' : 'hash=MISMATCH')
  // A declared source hash is a contract: a mismatch fails, whatever the tokens say.
  // Token parity is a hard contract for sidecars that declare their source;
  // older sidecars report DIFF as information (their pipeline predates the
  // extractor, e.g. 1002's figure captions).
  const bad = hashOk === false || (!equal && sidecar.source_sha256)
  console.log(`${bad ? 'FAIL' : (equal ? 'OK  ' : 'DIFF')} parity:${slug}: sidecar ${got.length} tokens vs extractor ${exp.length}; ${hashNote}${equal ? '' : `; first divergence at ${i}: sidecar ${JSON.stringify(got.slice(i, i + 3))} extractor ${JSON.stringify(exp.slice(i, i + 3))}`}`)
  if (bad) failures++
}

// extractor fixtures: the HTML furniture-removal regression cases (Riker, 2026-09-08)
try {
  const fx = execFileSync('python3', [path.join(ROOT, 'scripts/test-narration-extract.py')], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } })
  process.stdout.write(fx)
} catch (e) { failures++; process.stdout.write(e.stdout || ''); console.log(`FAIL extractor fixtures: ${String(e.message).split('\n')[0]}`) }

console.log(failures ? `\n${failures} failure(s)` : '\nall read-along checks passed')
process.exit(failures ? 1 : 0)
