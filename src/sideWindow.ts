export type SideWindowMode = 'floating' | 'right'

type Browser = Window & {
  documentPictureInPicture?: {
    requestWindow: (size: { width: number; height: number }) => Promise<Window>
  }
  CaptureController?: new () => { setFocusBehavior: (behavior: 'no-focus-change') => void }
}

// Choose this before showing the picker. By the next task Chrome may already
// have moved focus to the selected meeting tab and consumed the user gesture.
export function getDisplayMediaKeepingFocus(options: DisplayMediaStreamOptions) {
  const Controller = (window as Browser).CaptureController
  if (Controller) {
    try {
      const controller = new Controller()
      controller.setFocusBehavior('no-focus-change')
      options = { ...options, controller } as DisplayMediaStreamOptions
    } catch {
      // Some browsers implement other parts of CaptureController only.
    }
  }
  return navigator.mediaDevices.getDisplayMedia(options)
}

function placement() {
  // availLeft and availTop include the current monitor's offset from the primary.
  const screen = window.screen as Screen & { availLeft?: number; availTop?: number }
  const w = screen.availWidth || window.innerWidth
  const h = screen.availHeight || window.innerHeight
  const width = Math.max(1, Math.min(406, w - 32))
  const height = Math.max(1, Math.min(640, h - 88))
  const left = (screen.availLeft ?? 0) + Math.max(0, w - width - 16)
  const top = (screen.availTop ?? 0) + Math.max(0, Math.round((h - height - 56) / 2))
  return { width, height, left, top }
}

let active: { win: Window; mode: SideWindowMode } | undefined
let pending: Promise<Window> | undefined
let generation = 0

function copyStyles(doc: Document) {
  for (const tag of document.querySelectorAll('link[rel~="stylesheet"], link[rel~="icon"], style')) {
    // Reuse loaded Vite CSS immediately so the first rendered answer is styled
    // while Chrome initializes the new window's network context.
    if (tag instanceof HTMLLinkElement && tag.sheet && !tag.disabled) {
      try {
        const style = doc.createElement('style')
        style.media = tag.media
        style.textContent = Array.from(tag.sheet.cssRules, (rule) => rule.cssText).join('\n')
        doc.head.append(style)
        continue
      } catch {
        // Cross-origin sheets may only be reused as links.
      }
    }
    const copy = doc.importNode(tag, true)
    if (tag instanceof HTMLLinkElement) copy.setAttribute('href', tag.href)
    doc.head.append(copy)
  }
}

export function closeSideWindow() {
  generation++
  pending = undefined
  const previous = active
  active = undefined
  previous?.win.close()
  window.removeEventListener('pagehide', closeSideWindow)
}

async function createWindow(mode: SideWindowMode, id: number) {
  const { width, height, left, top } = placement()
  const pip = (window as Browser).documentPictureInPicture
  let win: Window | null = null
  // Sites cannot set PiP coordinates. Preserve the user's last dragged position
  // when supported, and use a conventional popup for explicit right placement.
  if (mode === 'floating' && pip) {
    try {
      win = await pip.requestWindow({ width, height })
    } catch {
      // Use the same popup path as browsers without the PiP API.
    }
  }
  if (generation !== id) {
    win?.close()
    throw new DOMException('Opening the assistant was cancelled.', 'AbortError')
  }
  if (!win) {
    const features = `popup,width=${width},height=${height},left=${left},top=${top}`
    win = window.open('', '_blank', features)
    if (!win || win.closed) throw new Error('Allow pop-ups for Thinkly and try again.')
    win.opener = null
  }
  const child = win
  try {
    const doc = child.document
    doc.title = 'Thinkly'
    doc.documentElement.lang = document.documentElement.lang
    doc.body.className = 'floating'
    copyStyles(doc)
    child.addEventListener(
      'pagehide',
      () => {
        if (active?.win !== child) return
        active = undefined
        window.removeEventListener('pagehide', closeSideWindow)
      },
      { once: true },
    )
    active = { win: child, mode }
    return child
  } catch (error) {
    child.close()
    throw error
  }
}

/** Invoke directly in a click or keyboard handler while user activation is live. */
export async function openSideWindow(mode: SideWindowMode = 'floating'): Promise<Window> {
  if (pending) return pending
  if (active && active.mode === mode && !active.win.closed) {
    active.win.focus()
    return active.win
  }
  closeSideWindow()
  window.addEventListener('pagehide', closeSideWindow, { once: true })
  const id = generation
  pending = createWindow(mode, id)
  try {
    return await pending
  } finally {
    if (id === generation) {
      pending = undefined
      if (!active) window.removeEventListener('pagehide', closeSideWindow)
    }
  }
}
