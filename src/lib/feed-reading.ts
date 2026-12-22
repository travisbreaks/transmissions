import type { CollectionEntry } from 'astro:content'
import { parseFragment, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import { dialogue } from './feed-scene'
import { publicationDate } from './published'

type Entry = CollectionEntry<'transmissions'>
type Child = Tree.ChildNode
const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const attr = (e: Tree.Element, k: string) => e.attrs.find(a => a.name === k)?.value
const has = (e: Tree.Element, k: string) => attr(e, 'class')?.split(/\s+/).includes(k)
const link = (url: string, label: string) => '<a href="' + esc(url) + '">' + esc(label) + '</a>'
const text = (e: Child): string => 'value' in e ? e.value : 'childNodes' in e ? e.childNodes.map(text).join('') : ''

function* descendants(root: Tree.ParentNode): Generator<Tree.Element> {
  for (const node of root.childNodes) if ('tagName' in node) {
    yield node
    yield* descendants(node)
  }
}

const keep = new Set(['p', 'div', 'blockquote', 'pre', 'code', 'strong', 'em', 'b', 'i', 's', 'small', 'sup', 'sub',
  'figure', 'figcaption', 'ul', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tr', 'th', 'td'])

function citationDate(data: Entry['data']) {
  const options = { timeZone: 'UTC', dateStyle: 'long' } as const
  const published = publicationDate(data)
  if (published) return published.toLocaleDateString('en-US', options)
  if (data.date_precision === 'month') {
    return 'archive month ' + data.date.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' })
  }
  return 'archive date ' + data.date.toLocaleDateString('en-US', options)
}

export function readingForFeed(entry: Entry, article: URL) {
  const { data, rendered } = entry
  if (!rendered?.html || rendered.metadata?.imagePaths?.length) throw Error('Check rendered content for ' + entry.slug)
  const root = parseFragment(rendered.html)
  const nodes = [...descendants(root)]
  const sceneScripts = nodes.filter(n => n.tagName === 'script' && text(n).includes('const TRANSCRIPT = ['))
  const stages = nodes.filter(n => has(n, 'term-replay'))
  const expectsStage = /id=["']term-replay["']/.test(entry.body ?? '')
  if (sceneScripts.length !== stages.length || stages.length !== Number(expectsStage)) throw Error('Check the scene in ' + entry.slug)
  const headers = nodes.filter(n => has(n, 'term-header-line'))
  const classes = ['listen-player', 'term-overlay', 'term-email-capture', 'term-jump-top', 'term-jump']
  function write(node: Child): string {
    if ('value' in node) return esc(node.value)
    if (!('tagName' in node)) return ''
    const tag = node.tagName
    if (tag === 'script' || tag === 'style' || classes.some(k => has(node, k))) return ''
    if (has(node, 'term-replay')) {
      if (headers.length !== 1) throw Error('Check the opening of ' + entry.slug)
      return '<p>' + link(article.href, 'Open the interactive scene') + '</p>' +
        (nodes.some(n => attr(n, 'id') === 'recap') ? '<p>' + link(article.href + '#recap', 'Skip to the written recap') + '</p>' : '') +
        '<p><i>' + esc(text(headers[0]).trim()) + '</i></p>' + dialogue(text(sceneScripts[0]), esc)
    }
    if (tag === 'br' || tag === 'hr') return '<' + tag + '>'
    const body = node.childNodes.map(write).join('')
    if (tag === 'a' || tag === 'img') {
      const original = attr(node, tag === 'a' ? 'href' : 'src')
      if (!original) throw Error('Missing reading address in ' + entry.slug)
      const url = new URL(original, article)
      // The workstation in 005 is part of the sentence, not a public destination.
      if (tag === 'a' && data.id === 5 && url.href === 'http://localhost:5176/') return body
      if (url.protocol !== 'https:' || url.username || url.password || url.hostname === 'localhost') throw Error('Check reading address in ' + entry.slug)
      if (tag === 'a') return '<a href="' + esc(url.href) + '">' + body + '</a>'
      const alt = attr(node, 'alt')
      if (alt === undefined) throw Error('Missing image description in ' + entry.slug)
      return '<img src="' + esc(url.href) + '" alt="' + esc(alt) + '">'
    }
    if (tag === 'span') return body + (has(node, 'ep-title') || has(node, 'ep-meta') ? '<br>' : '')
    if (tag === 'ol') {
      const start = attr(node, 'start')
      return '<ol' + (start ? ' start="' + esc(start) + '"' : '') + '>' + body + '</ol>'
    }
    if (has(node, 'moltbook-embed')) return '<blockquote>' + body + '</blockquote>'
    if (has(node, 'moltbook-title-text')) return '<p><strong>' + body + '</strong></p>'
    if (tag === 'aside' && has(node, 'reading-note')) return '<p>' + body + '</p>'
    if (!keep.has(tag)) throw Error('Check new feed element ' + tag + ' in ' + entry.slug)
    return '<' + tag + '>' + body + '</' + tag + '>'
  }

  const blocks: string[] = []
  if (data.note || data.corrected || data.source_notes || data.external_references) {
    blocks.push('<p>See the ' + link(article.href, 'editorial notes in the current edition') + ' when citing this entry.</p>')
  }
  if (data.date_precision === 'month') blocks.push('<p>Archive month · ' + data.date.toISOString().slice(0, 7) + '</p>')
  else if (data.date_role === 'archive') blocks.push('<p>Archive date · ' + data.date.toISOString().slice(0, 10) + '</p>')
  if (data.form === 'seed') blocks.push('<p><strong>Seed</strong></p><blockquote>' + esc(data.key_quote) + '</blockquote>')
  if (data.note) blocks.push('<p><em>' + esc(data.note) + '</em></p>')
  blocks.push(root.childNodes.map(write).join('').trim())
  if (data.corrected) blocks.push('<p><em>' + esc(data.corrected) + '</em></p>')
  if (data.source_notes?.length) {
    blocks.push('<h2>Source notes</h2>')
    for (const {text,source} of data.source_notes) {
      blocks.push('<p>' + esc(text) + (source ? ' ' + link(source.url, source.label) : '') + '</p>')
    }
  }
  const refs = data.external_references ?? []
  const kinds = { citation: 'Cited in', discussion: 'Discussed in', quotation: 'Quoted in' }
  for (const [kind,title] of Object.entries(kinds)) {
    const matches = refs.filter(r => r.kind === kind)
    if (!matches.length) continue
    blocks.push('<h2>' + title + '</h2>')
    for (const r of matches) blocks.push('<p>' + esc(r.note) + ' ' + link(r.url, r.link_text) + '</p>')
  }
  if (refs.some(r => r.kind === 'citation')) {
    const cases = nodes.filter(n => n.tagName === 'h2' && /^Case \d+:/.test(text(n)))
    if (cases.length) {
      blocks.push('<h2>Cite this transmission</h2><p>Travis Bonnet. <cite>' + link(article.href, data.title) +
        '</cite>. Transmission ' + String(data.id).padStart(3, '0') + ', ' + esc(citationDate(data)) + '.</p>')
      blocks.push('<ul>' + cases.map(h => {
        const anchor = attr(h, 'id')
        if (!anchor) throw Error('Missing case address')
        return '<li>' + link(article.href + '#' + anchor, text(h)) + '</li>'
      }).join('') + '</ul>')
    }
  }
  return blocks.join('\n\n')
}
