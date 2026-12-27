import test from 'node:test'
import assert from 'node:assert/strict'
import { importContext } from '../src/importContext.ts'

const file = (name, contents) => new File([contents], name)
const exportFile = (chats) => file('conversations-001.json', JSON.stringify(chats))
function node(parent, role, parts, metadata = {}) {
  return { parent, message: { author: { role }, content: { parts }, metadata } }
}

test('plain text and Markdown retain line breaks and are never uploaded', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => {
    throw Error('unexpected network request')
  })
  for (const name of ['context.TXT', 'notes.md', 'bio.markdown']) {
    assert.deepEqual(await importContext(file(name, '\uFEFFRole\r\nDesign\n')), [
      { title: name, text: 'Role\nDesign' },
    ])
  }
  assert.equal(fetch.mock.callCount(), 0)
})

test('extracts only visible user text from the active ChatGPT branch, locally', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => {
    throw Error('unexpected network request')
  })
  const source = exportFile([
    {
      title: 'My project',
      current_node: 'answer',
      mapping: {
        answer: node('question', 'assistant', ['Generated resume content']),
        question: node('hidden', 'user', [
          { type: 'text', text: 'One more detail' },
          { content_type: 'image_asset_pointer', asset_pointer: 'hidden-image' },
        ]),
        edited: node('start', 'user', ['Edited out text']),
        hidden: node('start', 'user', ['Hidden prompt'], { is_visually_hidden_from_conversation: true }),
        start: node('root', 'user', ['First detail']),
        root: node(null, 'system', ['System prompt']),
      },
    },
    { title: 'Older format', mapping: { a: node(null, 'user', ['Another chat']) } },
    { title: 'No user text', mapping: { a: node(null, 'assistant', ['Only an answer']) } },
  ])
  assert.deepEqual(await importContext(source), [
    { title: 'My project', text: 'First detail\n\nOne more detail' },
    { title: 'Older format', text: 'Another chat' },
  ])
  assert.equal(fetch.mock.callCount(), 0)
})

test('rejects empty, oversized, mislabelled and malformed files', async () => {
  await assert.rejects(importContext(file('empty.md', '   ')), /empty/)
  await assert.rejects(importContext(file('export.zip', 'example')), /ZIP/)
  await assert.rejects(importContext(file('bad.txt', 'a\0b')), /UTF-8/)
  await assert.rejects(importContext(file('bad.pdf', 'not PDF')), /PDF/)
  await assert.rejects(importContext({ name: 'big.pdf', size: 8_000_001 }), /8 MB/)
  await assert.rejects(importContext(file('bad.json', '[{}')), /Invalid JSON/)
  await assert.rejects(importContext(exportFile([null, {}, 123])), /No user messages/)
  const cycle = { current_node: 'a', mapping: { a: node('a', 'user', ['Loop']) } }
  await assert.rejects(importContext(exportFile([cycle])), /No user messages/)
})

test('PDF import sends the binary file to the local parser and handles errors', async (t) => {
  const source = file('resume.pdf', '%PDF-1.4')
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/pdf')
    assert.equal(init.method, 'POST')
    assert.equal(init.headers['x-thinkly'], '1')
    assert.equal(init.body, source)
    return Response.json({ text: 'Test resume' })
  })
  assert.deepEqual(await importContext(source), [{ title: 'resume.pdf', text: 'Test resume' }])
  fetch.mock.mockImplementation(async () => Response.json({ error: 'PDF failed' }, { status: 422 }))
  await assert.rejects(importContext(source), /PDF failed/)
  fetch.mock.mockImplementation(async () => Response.json({ text: '  ' }))
  await assert.rejects(importContext(source), /No selectable text/)
})
