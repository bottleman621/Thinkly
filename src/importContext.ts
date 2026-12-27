type ContextEntry = { title: string; text: string }
type Fields = Record<string, unknown>

function fields(value: unknown): Fields {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {}
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replaceAll('\0', '').trim() : ''
}

// Read text blocks only. Ignore file/image pointers, tool results, and hidden context.
function blocks(value: unknown): string {
  if (!Array.isArray(value)) return ''
  return value
    .map((part) => {
      if (typeof part === 'string') return clean(part)
      const block = fields(part)
      return (block.type ?? block.content_type) === 'text' ? clean(block.text) : ''
    })
    .filter(Boolean)
    .join('\n')
}

function chatGPT(chat: Fields): string[] {
  const mapping = fields(chat.mapping)
  let nodes = Object.values(mapping).map(fields)
  // Edited ChatGPT messages create branches. Read just the visible path from
  // the current node to the root. Older flat exports have no parent links.
  if (nodes.some((node) => typeof node.parent === 'string')) {
    let key = clean(chat.current_node) || Object.keys(mapping).at(-1)
    const visited = new Set<string>()
    nodes = []
    while (key && Object.hasOwn(mapping, key)) {
      if (visited.has(key)) return []
      visited.add(key)
      const node = fields(mapping[key])
      nodes.push(node)
      key = clean(node.parent)
    }
    nodes.reverse()
  }
  return nodes
    .map((node) => {
      const message = fields(node.message)
      const meta = fields(message.metadata)
      if (
        fields(message.author).role !== 'user' ||
        meta.is_visually_hidden_from_conversation ||
        meta.is_user_system_message
      )
        return ''
      const content = fields(message.content)
      return blocks(content.parts)
    })
    .filter(Boolean)
}

function conversations(source: string): ContextEntry[] {
  let data: unknown
  try {
    data = JSON.parse(source)
  } catch {
    throw new Error('Invalid JSON. Choose conversations.json from your extracted ChatGPT export.')
  }
  const chats = Array.isArray(data) ? data : fields(data).conversations
  const entries: ContextEntry[] = []
  if (Array.isArray(chats)) {
    chats.forEach((value, index) => {
      const chat = fields(value)
      const messages = chatGPT(chat)
      if (!messages.length) return
      const title = clean(chat.title) || 'Untitled conversation ' + (index + 1)
      entries.push({ title, text: messages.join('\n\n') })
    })
  }
  if (!entries.length) throw new Error('No user messages found. Choose a ChatGPT conversations.json file.')
  return entries
}

async function pdfText(file: File) {
  if ((await file.slice(0, 4).text()) !== '%PDF') throw new Error('This file doesn’t look like a PDF.')
  const fallback = 'Couldn’t read this PDF. Paste the text or upload a text file instead.'
  let response: Response
  let result: Fields
  try {
    response = await fetch('/api/pdf', {
      method: 'POST',
      headers: { 'x-thinkly': '1', 'Content-Type': 'application/pdf' },
      body: file,
      signal: AbortSignal.timeout(12000),
    })
    result = fields(await response.json())
  } catch {
    throw new Error(fallback)
  }
  if (!response.ok || result.error) throw new Error(clean(result.error) || fallback)
  const text = clean(result.text)
  if (!text) throw new Error('No selectable text found in this PDF. Paste the text instead.')
  return text
}

/** Chat exports and plain text stay in the browser. PDFs use the local reader. */
export async function importContext(file: File): Promise<ContextEntry[]> {
  const extension = file.name.split('.').at(-1)?.toLowerCase() || ''
  if (!['txt', 'md', 'markdown', 'pdf', 'json'].includes(extension)) {
    throw new Error('Choose a PDF, TXT, Markdown or conversations.json file. Extract ZIP archives first.')
  }
  if (!file.size) throw new Error('The selected file is empty.')
  const limit = extension === 'json' ? 128 : 8
  if (file.size > limit * 1_000_000) throw new Error('Choose a file up to ' + limit + ' MB.')
  if (extension === 'pdf') return [{ title: file.name, text: await pdfText(file) }]

  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()).trim()
  } catch {
    throw new Error('Couldn’t read this file. Save it as UTF-8 text and try again.')
  }
  if (!text) throw new Error('The selected file is empty.')
  if (text.includes('\0')) throw new Error('Choose a UTF-8 text file.')
  if (extension === 'json') return conversations(text)
  return [{ title: file.name, text: clean(text) }]
}
