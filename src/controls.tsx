import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  X,
  ChevronDown,
  BrainCircuit,
  BriefcaseBusiness,
  Users,
  Code2,
  Presentation,
} from 'lucide-react'
import type { Mode, Provider } from './data'

export function Pop({
  label,
  title,
  children,
  align = 'right',
  className = '',
  up = false,
}: {
  label: ReactNode
  title: string
  children: ReactNode
  align?: 'left' | 'right'
  className?: string
  up?: boolean
}) {
  const [open, set] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!open) return
    const menu = box.current?.querySelector<HTMLElement>('.menu')
    if (!menu) return
    const owner = menu.ownerDocument
    const bounds = box.current!.getBoundingClientRect()
    const above = bounds.top - 12
    const below = owner.documentElement.clientHeight - bounds.bottom - 12
    const opensUp = up
      ? above >= menu.offsetHeight || above > below
      : below < menu.offsetHeight && above > below
    menu.style.top = opensUp ? 'auto' : 'calc(100% + 7px)'
    menu.style.bottom = opensUp ? 'calc(100% + 7px)' : 'auto'
    menu.style.maxHeight = Math.max(80, opensUp ? above : below) + 'px'
    menu.style.overflowY = 'auto'
  }, [open, up])
  useEffect(() => {
    if (!open) return
    const owner = box.current?.ownerDocument ?? document
    const close = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) set(false)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') set(false)
    }
    owner.addEventListener('pointerdown', close)
    owner.addEventListener('keydown', esc)
    return () => {
      owner.removeEventListener('pointerdown', close)
      owner.removeEventListener('keydown', esc)
    }
  }, [open])
  return (
    <div className="pop" ref={box}>
      <button
        className={className}
        aria-expanded={open}
        aria-label={title}
        title={title}
        onClick={() => set(!open)}
      >
        {label}
      </button>
      {open && (
        <div className={'menu ' + align + (up ? ' up' : '')} onClick={() => set(false)}>
          {children}
        </div>
      )}
    </div>
  )
}

export function Modal({
  title,
  close,
  children,
  wide = false,
  clickAway = true,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
  clickAway?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    // React's autoFocus runs before the dialog is open, so it has no effect here.
    el.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => el.close()
  }, [])
  return (
    <dialog
      className={wide ? 'wide' : ''}
      ref={ref}
      onCancel={(e) => {
        // Dismissing a file chooser inside the dialog also bubbles a cancel event.
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        close()
      }}
      aria-label={title}
      onClick={(e) => {
        if (clickAway && e.target === ref.current) close()
      }}
    >
      <div className="modalBody">
        <header>
          <h2>{title}</h2>
          <button className="icon" title="Close" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function Toggle({
  label,
  on,
  change,
}: {
  label: string
  on: boolean
  change: (v: boolean) => void
}) {
  return (
    <button type="button" role="switch" aria-checked={on} className="switch" onClick={() => change(!on)}>
      {label}
      <i />
    </button>
  )
}

const modes = { Interview: BriefcaseBusiness, Meeting: Users, Technical: Code2, Sales: Presentation }
export function ModePicker({ mode, change }: { mode: Mode; change: (mode: Mode) => void }) {
  const Icon = modes[mode]
  return (
    <Pop
      title="Change mode"
      label={
        <>
          <Icon />
          {mode}
          <ChevronDown size={15} />
        </>
      }
      className="secondary"
    >
      {Object.entries(modes).map(([key, Item]) => (
        <button key={key} onClick={() => change(key as Mode)}>
          <Item />
          {key}
          {mode === key && <Check className="tick" />}
        </button>
      ))}
    </Pop>
  )
}

export function EngineIcon({ id }: { id: string }) {
  if (id === 'local') return <BrainCircuit size={17} />
  return (
    <svg
      width="18"
      height="18"
      viewBox="-12 -12 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinejoin="round"
      aria-hidden
    >
      {[0, 60, 120, 180, 240, 300].map((i) => (
        <path
          key={i}
          transform={'rotate(' + i + ')'}
          d="M-3.65 2.1V-5.15a5.6 5.6 0 0 1 10.7-2.3M-3.65-2.1 2.63-5.73"
        />
      ))}
    </svg>
  )
}

export function EnginePicker({
  provider,
  items,
  select,
  settings,
}: {
  provider: Provider
  items: Provider[]
  select: (id: string) => void
  settings: () => void
}) {
  return (
    <Pop
      title="Choose assistant"
      align="left"
      up
      label={
        <>
          <EngineIcon id={provider.id} />
          {provider.name}
          <ChevronDown size={14} />
        </>
      }
      className="engine"
    >
      {items
        .filter((p) => p.available)
        .map((p) => (
          <button key={p.id} onClick={() => select(p.id)}>
            <EngineIcon id={p.id} />
            {p.name}
            {p.id === provider.id && <Check className="tick" />}
          </button>
        ))}
      <button onClick={settings}>Manage connections</button>
    </Pop>
  )
}
