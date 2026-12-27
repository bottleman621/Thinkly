import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { providers, answer, version } from './answers.mjs'

// Quit, Control-C and a closed terminal must still run the exit cleanup.
for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(name, () => process.exit(0))

const run = promisify(execFile)
const port = Number(process.env.PORT || 5173)
const allowedHosts = new Set(['127.0.0.1:' + port, 'localhost:' + port])
const dev = process.argv.includes('--dev')
const assets = resolve('dist')
const reader = resolve('bin/reader')
const native = process.platform === 'darwin' && !!(await stat(reader).catch(() => false))
const vite = dev
  ? await (
      await import('vite')
    ).createServer({
      server: {
        middlewareMode: true,
        hmr: false,
        fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/server/**', '**/bin/**'] },
      },
    })
  : null
const json = (res, data, code = 200) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}
class Invalid extends Error {}
async function read(req, max) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    if ((size += chunk.length) > max) throw new Invalid('Input is too large.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
function prompt(body) {
  let v
  try {
    v = JSON.parse(body)
  } catch {
    throw new Invalid('Invalid JSON.')
  }
  if (!['codex', 'openai'].includes(v?.provider)) throw new Invalid('Choose a connected AI provider.')
  for (const [field, max] of Object.entries({
    question: 6000,
    transcript: 125000,
    mode: 100,
    history: 8000,
    profile: 42000,
  })) {
    if (typeof v[field] !== 'string' || v[field].length > max) throw new Invalid('Invalid ' + field + '.')
  }
  if (!v.question.trim()) throw new Invalid('Enter a question.')
  if (
    v.image !== undefined &&
    (typeof v.image !== 'string' ||
      v.image.length > 1_600_000 ||
      !v.image.startsWith('data:image/jpeg;base64,/9j/'))
  )
    throw new Invalid('Invalid JPEG.')
  // Anything else was typed by the user.
  if (v.automatic !== true && v.automatic !== 'check') delete v.automatic
  return v
}
let answering = 0,
  reading = 0
async function api(req, res, url) {
  // Accept calls only from our own page. Do not expose an authenticated AI proxy to other tabs.
  if (
    req.headers['x-thinkly'] !== '1' ||
    (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
  )
    return json(res, { error: 'Same origin required.' }, 403)
  if (req.method === 'GET' && url === '/api/status')
    return json(res, { version, providers: await providers(), native })
  if (req.method !== 'POST' || req.headers.origin !== 'http://' + req.headers.host)
    return json(res, { error: 'Invalid origin.' }, 403)
  const controller = new AbortController()
  res.on('close', () => controller.abort())
  if (url === '/api/answer') {
    const input = prompt(await read(req, 2_000_000))
    if (answering >= 3) return json(res, { error: 'Too many requests.' }, 429)
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(34000)])
    const send = (obj) => {
      if (!res.destroyed) res.write(JSON.stringify(obj) + '\n')
    }
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' })
    res.flushHeaders()
    answering++
    try {
      await answer(input, { signal, onDelta: (delta) => send({ delta }) })
      send({ done: true })
    } catch (e) {
      send({ error: signal.aborted ? 'Time limit reached.' : e.message })
    } finally {
      answering--
      res.end()
    }
    return
  }
  if (native && ['/api/pdf', '/api/captions'].includes(url)) {
    const pdf = url === '/api/pdf'
    const bytes = await read(req, pdf ? 8_000_000 : 1_200_000)
    if (pdf ? bytes.toString('hex', 0, 4) !== '25504446' : bytes.toString('hex', 0, 3) !== 'ffd8ff')
      throw new Invalid('Invalid file.')
    if (reading >= 2) return json(res, { error: 'Reader is busy.' }, 429)
    reading++
    try {
      const job = run(reader, [pdf ? 'pdf' : 'captions'], {
        signal: controller.signal,
        timeout: pdf ? 8000 : 3800,
        maxBuffer: 300000,
      })
      job.child.stdin.on('error', () => {}).end(bytes)
      const { stdout } = await job
      return json(res, { text: stdout.trim() })
    } catch {
      return json(
        res,
        { error: pdf ? 'Unable to read this PDF. Paste the text instead.' : 'Could not read screen text.' },
        422,
      )
    } finally {
      reading--
    }
  }
  json(res, { error: 'Unknown endpoint.' }, 404)
}
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('Referrer-Policy', 'no-referrer')
  try {
    if (!allowedHosts.has(req.headers.host)) return json(res, { error: 'Invalid host.' }, 403)
    const path = new URL(req.url, 'http://127.0.0.1').pathname
    if (path.startsWith('/api/')) return await api(req, res, path)
    if (vite) return vite.middlewares(req, res)
    const file = resolve(assets, '.' + (path === '/' ? '/index.html' : path))
    if (file.startsWith(assets + sep) && types[extname(file)]) {
      const bytes = await readFile(file).catch(() => null)
      if (bytes) {
        res.setHeader('Content-Type', types[extname(file)])
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
        return res.end(bytes)
      }
    }
    res.writeHead(404).end()
  } catch (e) {
    if (!res.headersSent)
      json(
        res,
        { error: e instanceof Invalid ? e.message : 'Request failed.' },
        e instanceof Invalid ? 400 : 500,
      )
    else res.end()
  }
})
server.listen(port, '127.0.0.1', () => console.log('Thinkly ready at http://127.0.0.1:' + port))
