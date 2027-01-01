import { parseExpressionAt, type Expression } from 'acorn'

// Read the two existing data declarations without executing any player code.
// A change to their structure should stop the build, never erase a conversation.
function data(script: string, name: 'SPEAKER_META' | 'TRANSCRIPT') {
  const declarations = [...script.matchAll(new RegExp('^ +const ' + name + '\\s*=\\s*', 'gm'))]
  if (declarations.length !== 1) throw Error('Expected one declaration for ' + name)
  const first = declarations[0]
  const value = parseExpressionAt(script, first.index! + first[0].length, { ecmaVersion: 'latest' })
  if (!script.slice(value.end).trimStart().startsWith(';')) throw Error('Changed initializer for ' + name)
  return value
}

function fields(value: Expression | undefined) {
  if (value?.type !== 'ObjectExpression') throw Error('Expected a literal object in the scene')
  const out = new Map<string, Expression>()
  for (const p of value.properties) {
    if (p.type !== 'Property' || p.kind !== 'init' || p.method || p.computed || p.shorthand ||
        p.key.type !== 'Identifier' || out.has(p.key.name)) throw Error('Unexpected scene field')
    out.set(p.key.name, p.value as Expression)
  }
  return out
}

function string(value: Expression | undefined) {
  if (value?.type !== 'Literal' || typeof value.value !== 'string') throw Error('Expected printed scene text')
  return value.value
}

export function dialogue(script: string, escape: (s: string) => string) {
  const people = fields(data(script, 'SPEAKER_META'))
  const rows = data(script, 'TRANSCRIPT')
  if (rows.type !== 'ArrayExpression' || !rows.elements.length) throw Error('Missing scene')
  const group = script.includes('const isContinuation = ')
  let previous = ''
  return rows.elements.map(row => {
    if (!row || row.type !== 'ObjectExpression') throw Error('Expected a scene row')
    const values = fields(row)
    const who = string(values.get('speaker'))
    const continuation = group && who === previous
    previous = who
    let text = string(values.get('text'))
    if (who === 'system') return '<p><i>' + escape(text).replaceAll('\n', '<br>') + '</i></p>'
    const role = fields(people.get(who))
    const name = escape(string(role.get('display')))
    const model = escape(string(role.get('model')))
    const heading = continuation ? '' : '<strong>' + name + '</strong>' + (model ? ' <small>' + model + '</small>' : '') + '<br>'
    const card = values.has('card') ? '<em>' + escape(string(values.get('card'))) + '</em><br>' : ''
    let boot = ''
    if (values.has('asideSplit')) {
      // Keep the shape and spacing of Egger’s two printed boot sequences.
      const split = text.indexOf(string(values.get('asideSplit')))
      if (split <= 0) throw Error('Missing boot sequence boundary')
      boot = '<pre>' + escape(text.slice(0, split)) + '</pre>'
      text = text.slice(split)
    }
    const label = heading + card
    const before = boot ? '<p>' + label.replace(/<br>$/, '') + '</p>' + boot : ''
    return before + '<p>' + (boot ? '' : label) + escape(text).replaceAll('\n', '<br>') + '</p>'
  }).join('\n')
}

// Use the feed's static parser for the page too. Return only the literal
// on-screen strings. Astro escapes each field as ordinary text.
export function terminalLines(body: string) {
  const scripts = Array.from(body.matchAll(/<script>([\s\S]*?)<\/script>/g))
  if (scripts.length !== 1) throw Error('Check terminal script')
  const script = scripts[0][1]
  const people = fields(data(script, 'SPEAKER_META'))
  const rows = data(script, 'TRANSCRIPT')
  if (rows.type !== 'ArrayExpression' || !rows.elements.length) throw Error('Missing terminal dialogue')
  function label(v: Expression | undefined, allowEmpty = false) {
    const value = string(v)
    if ((!allowEmpty && !value.trim()) || value.includes('\0')) throw Error('Check terminal text')
    return value
  }
  return rows.elements.map(row => {
    if (row?.type !== 'ObjectExpression') throw Error('Check dialogue row')
    const values = fields(row)
    if (values.has('__proto__')) throw Error('Unexpected dialogue key')
    const speaker = label(values.get('speaker'))
    const role = speaker === 'system' ? null : fields(people.get(speaker))
    return {
      display: role ? label(role.get('display')) : '',
      model: role ? label(role.get('model'), true) : '',
      card: values.has('card') ? label(values.get('card')) : '',
      text: label(values.get('text')),
    }
  })
}
