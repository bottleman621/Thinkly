import { readLocal, repairSession, type Session } from './data'

// Only the owner writes to a live slot. A Web Lock goes away even on a renderer
// crash, so an idle or background tab doesn't need to win a heartbeat race.
export const slot = (id: string) => 'active.' + id
const lockName = (key: string) => 'thinkly.' + key
const channelName = 'thinkly-session-owners'
export function ownSession(id: string) {
  const name = lockName(slot(id))
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(channelName) : null
  if (channel)
    channel.onmessage = (e) => {
      if (e.data?.probe === name) channel.postMessage({ owner: name })
    }
  void navigator.locks?.request(name, () => held).catch(() => {})
  const done = () => {
    window.removeEventListener('pagehide', done)
    channel?.close()
    release()
  }
  window.addEventListener('pagehide', done)
  return done
}

async function probe(name: string) {
  if (typeof BroadcastChannel !== 'function') return false
  const channel = new BroadcastChannel(channelName)
  let busy = false
  channel.onmessage = (e) => {
    if (e.data?.owner === name) busy = true
  }
  channel.postMessage({ probe: name })
  await new Promise((resolve) => setTimeout(resolve, 300))
  channel.close()
  return busy
}

export function recoverSessions(recover: (session: Session, key: string) => void | Promise<void>) {
  let cancelled = false
  let names: string[]
  try {
    names = Object.keys(localStorage).filter(
      (name) => name === 'thinkly.active' || name.startsWith('thinkly.active.'),
    )
  } catch {
    return
  }
  for (const name of names) {
    const take = () => {
      if (cancelled) return
      const key = name.slice('thinkly.'.length)
      // Read only after acquiring ownership. The old owner may just have ended.
      const copy = repairSession(readLocal<unknown>(key, null))
      if (copy && (key === 'active' || key === slot(copy.id)) && (copy.lines.length || copy.replies.length))
        return recover(copy, key)
    }
    if (navigator.locks) {
      // Ignore calls with a live owner. If the renderer just crashed,
      // its lock may take longer than the renderer itself to disappear.
      void navigator.locks
        .request(name, { ifAvailable: true }, async (lock) => {
          if (lock) return take()
          if (!(await probe(name)) && !cancelled) return navigator.locks.request(name, take)
        })
        .catch(() => {})
    } else
      void probe(name).then((busy) => {
        if (!busy) take()
      })
  }
  return () => {
    cancelled = true
  }
}
