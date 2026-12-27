// Keep one signed-in Codex process warm for the whole call. `codex exec` only
// reports a finished message, so every answer used to pay for a cold start and
// stay blank until the last word. The app server streams text as it is written.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

/** The warm connection cannot accept the question. It is safe to try exec. */
export class Unavailable extends Error {}
class Refused extends Unavailable {}
export class TurnFailed extends Error {}
export class Limited extends Error {}

const limitCodes = ['usageLimitExceeded', 'rateLimitExceeded', 'rate_limit_exceeded', 'insufficient_quota']
const has429 = (field) =>
  [field?.httpStatusCode, field?.status, field?.code].some((code) => code === 429 || code === '429')

// Match provider status fields, never arbitrary numbers in transcripts or diagnostics.
export function rateLimited(error) {
  const info = error?.codexErrorInfo ?? error?.data?.codexErrorInfo
  if (limitCodes.some((code) => info === code || error?.code === code || Object.hasOwn(info ?? {}, code)))
    return true
  if ([error, error?.data, info].some(has429)) return true
  if (info && typeof info === 'object' && Object.values(info).some(has429)) return true
  // Older exec JSON has only a message. Never send its contents to the page.
  const message = typeof error === 'string' ? error : error?.message
  return (
    typeof message === 'string' &&
    /\b(?:(?:http|status(?: code)?)[: ]+429|429 too many requests|(?:usage|rate) limit (?:reached|exceeded)|hit your usage limit)\b/i.test(
      message,
    )
  )
}

let current
let retry
const handshake = 4000
const retryDelay = 30_000
const stalled = 8000
const retryGrace = 6000

function backOff(bin) {
  const delay = retry?.bin === bin ? Math.min(retry.delay * 4, 900_000) : retryDelay
  retry = { bin, delay, at: Date.now() + delay }
}

function open(bin, env, disabled) {
  const cwd = mkdtempSync(join(tmpdir(), 'meeting-'))
  const settings = [
    'mcp_servers={}',
    'project_doc_max_bytes=0',
    'skills.bundled.enabled=false',
    'features.skip_host_skill_discovery=true',
    'memories.use_memories=false',
    'memories.generate_memories=false',
    'web_search="disabled"',
    'model_verbosity="low"',
  ]
  const child = spawn(
    bin,
    [
      'app-server',
      ...disabled.flatMap((name) => ['--disable', name]),
      ...settings.flatMap((value) => ['-c', value]),
    ],
    { cwd, env, stdio: ['pipe', 'pipe', 'ignore'] },
  )
  const replies = new Map()
  const turns = new Map()
  let next = 0
  const link = { bin, cwd, turns, closed: false, call, request, close }
  process.once('exit', close)

  function close() {
    if (link.closed) return
    link.closed = true
    if (current?.link === link) current = undefined
    process.removeListener('exit', close)
    for (const { reject } of replies.values()) reject(new Unavailable('closed'))
    // A turn may already have reached the model before the first text arrives.
    for (const turn of turns.values()) turn.reject(new TurnFailed('closed'))
    replies.clear()
    turns.clear()
    child.stdin.end()
    child.kill('SIGKILL')
    try {
      rmSync(cwd, { recursive: true, force: true })
    } catch {
      // A busy directory must not bring down the server during child teardown.
    }
  }
  const write = (message) => {
    if (!link.closed) child.stdin.write(JSON.stringify(message) + '\n')
  }
  function request(method, params, resolve, reject) {
    if (link.closed) return reject(new Unavailable('closed'))
    const id = ++next
    replies.set(id, { resolve, reject })
    write({ id, method, params })
  }
  function call(method, params) {
    return new Promise((resolve, reject) => request(method, params, resolve, reject))
  }
  // Do not retain callbacks for cleanup operations whose replies are discarded.
  link.send = (method, params) => write({ id: ++next, method, params })
  link.notify = (method) => write({ method })

  child.on('error', close).on('exit', close)
  child.stdin.on('error', close)
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
  lines.on('error', close).on('line', (line) => {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    if (link.closed || !message || typeof message !== 'object' || Array.isArray(message)) return
    const { id, method, params, result, error } = message
    if (id !== undefined && typeof id !== 'number' && typeof id !== 'string') return
    if (method && id !== undefined) {
      // Approvals and tool requests are never granted. Reply so a turn cannot hang.
      write({ id, error: { code: -32601, message: 'Unsupported' } })
    } else if (method) turns.get(params?.threadId)?.receive(method, params)
    else if (replies.has(id)) {
      const reply = replies.get(id)
      replies.delete(id)
      if (error) reply.reject(rateLimited(error) ? new Limited() : new Refused('rejected'))
      else reply.resolve(result)
    }
  })
  return link
}

// Unlike exec, the app server reads the user's own configuration. Refuse to use
// it if that would add tools, instructions or commands to a private meeting.
const personal = (config) =>
  !config ||
  typeof config !== 'object' ||
  Array.isArray(config) ||
  (config.model_provider && config.model_provider !== 'openai') ||
  config.model_providers?.openai ||
  (config.openai_base_url && !/^https:\/\/api\.openai\.com\/v1\/?$/.test(config.openai_base_url)) ||
  (config.chatgpt_base_url && !/^https:\/\/chatgpt\.com\/backend-api\/?$/.test(config.chatgpt_base_url)) ||
  Object.keys(config.mcp_servers ?? {}).length > 0 ||
  ['notify', 'instructions', 'developer_instructions', 'model_instructions_file'].some((k) => config[k])

async function connect(bin, env, disabled) {
  if (current?.link.bin === bin && !current.link.closed) return current.ready
  if (retry?.bin === bin && Date.now() < retry.at) throw new Unavailable('waiting')
  current?.link.close()
  let link
  try {
    link = open(bin, env, disabled)
  } catch {
    backOff(bin)
    throw new Unavailable('spawn')
  }
  const timer = setTimeout(() => link.close(), handshake)
  const ready = (async () => {
    try {
      await link.call('initialize', { clientInfo: { name: 'thinkly', title: 'Thinkly', version: '1.0.0' } })
      link.notify('initialized')
      const { config } = await link.call('config/read', { includeLayers: false, cwd: link.cwd })
      if (personal(config)) throw new Unavailable('personal configuration')
      retry = undefined
      return link
    } catch (error) {
      if (!link.disconnected) backOff(bin)
      link.close()
      if (error instanceof Limited) throw error
      throw new Unavailable('handshake')
    } finally {
      clearTimeout(timer)
    }
  })()
  current = { link, ready }
  return ready
}

/** True while a connection is up, so a request can skip the sign-in probe. */
export const connected = () => (current && !current.link.closed ? current.link.bin : undefined)
export const warm = (bin, env, disabled) =>
  connect(bin, env, disabled).then(
    () => true,
    () => false,
  )
export function disconnect() {
  if (current) current.link.disconnected = true
  current?.link.close()
  retry = undefined
}

export async function streamTurn({
  bin,
  env,
  disabled,
  settings,
  text,
  image,
  instructions,
  signal,
  emit,
}) {
  const link = await connect(bin, env, disabled)
  signal?.throwIfAborted()
  // Opening a thread is local and quick. If it hangs, let exec answer instead.
  const timer = setTimeout(link.close, handshake)
  const opened = await link
    .call('thread/start', {
      model: settings.model || undefined,
      // Never inherit a paid tier or a slow effort from the personal defaults.
      serviceTier: settings.tier || 'default',
      cwd: link.cwd,
      approvalPolicy: 'never',
      sandbox: 'read-only',
      baseInstructions: instructions,
      ephemeral: true,
    })
    .finally(() => clearTimeout(timer))
  const threadId = opened?.thread?.id
  if (typeof threadId !== 'string' || !threadId || link.turns.has(threadId))
    throw new Unavailable('invalid thread')
  const hidden = new Set()
  const started = Date.now()
  let turnId
  let shown = false
  let interrupt
  let grace
  let cancelled = false
  let completed = false
  const stop = () => {
    cancelled = true
    if (turnId && !completed && !link.closed) link.send('turn/interrupt', { threadId, turnId })
  }
  try {
    signal?.throwIfAborted()
    await new Promise((resolve, reject) => {
      // readline can dispatch several notifications before promise callbacks run.
      // Retire the route synchronously so late deltas cannot escape after failure.
      const finish = (error) => {
        if (link.turns.get(threadId)?.reject !== finish) return
        link.turns.delete(threadId)
        if (grace && (error instanceof TurnFailed || error instanceof Unavailable)) reject(new Limited())
        else if (error) reject(error)
        else resolve()
      }
      const receive = (method, params) => {
        const { item, itemId, delta, turn } = params
        const id = params.turnId ?? turn?.id
        if (id && turnId && id !== turnId) return
        if (method === 'item/started' && item?.type === 'agentMessage' && item.phase === 'commentary')
          hidden.add(item.id)
        else if (method === 'item/agentMessage/delta' && !hidden.has(itemId)) {
          if (typeof delta !== 'string' || !delta) return
          clearTimeout(grace)
          grace = undefined
          shown = true
          try {
            emit(delta)
          } catch (error) {
            finish(error)
          }
        } else if (method === 'error' && rateLimited(params.error)) {
          // Let a short in-flight retry recover. Never enqueue a second request.
          if (params.willRetry !== true) finish(new Limited())
          else grace ??= setTimeout(() => finish(new Limited()), retryGrace)
        } else if (method === 'turn/completed') {
          completed = true
          if (turn?.status === 'completed' && shown) finish()
          else if (rateLimited(turn?.error)) finish(new Limited())
          else finish(new TurnFailed('incomplete'))
        }
      }
      link.turns.set(threadId, { receive, reject: finish })
      interrupt = () => finish(signal.reason)
      signal?.addEventListener('abort', interrupt, { once: true })
      const input = [{ type: 'text', text, text_elements: [] }]
      if (image) input.push({ type: 'image', url: image })
      // The start reply and a delta can share one stdout chunk. Record the ID
      // before processing the next line, including when an old turn is finishing.
      const accepted = (reply) => {
        turnId = reply?.turn?.id
        if (cancelled) stop()
      }
      link.request('turn/start', { threadId, effort: settings.effort, input }, accepted, finish)
    })
  } catch (error) {
    // Do not reuse a connection that went quiet or lost its sign-in.
    if (
      !link.turns.size &&
      !(error instanceof Limited) &&
      (error instanceof TurnFailed || (!shown && Date.now() - started > stalled))
    )
      link.close()
    else stop()
    if (error instanceof Unavailable && (shown || !(error instanceof Refused)))
      throw new TurnFailed('closed')
    throw error
  } finally {
    clearTimeout(grace)
    signal?.removeEventListener('abort', interrupt)
    if (!link.closed) link.send('thread/unsubscribe', { threadId })
  }
}
