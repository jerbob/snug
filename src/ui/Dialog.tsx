import { type ReactNode, useEffect, useRef } from 'react'

/** A modal window (the native <dialog>). Escape or "Done" closes it. */
export function Dialog({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} className="dialog" onClose={onClose}>
      <header><h2>{title}</h2><button onClick={() => ref.current?.close()} aria-label="Close">×</button></header>
      <div className="body">{children}</div>
      <footer>{footer}<button className="primary" onClick={() => ref.current?.close()}>Done</button></footer>
    </dialog>
  )
}

/** A number input in cm that keeps the last valid value while you type. */
export function Num({ value, onChange, min = 0, step = 0.1, label }: { value: number; onChange: (v: number) => void; min?: number; step?: number; label: string }) {
  return (
    <input
      type="number" aria-label={label} title={label} min={min} step={step}
      value={Math.round(value * 10) / 10}
      onChange={(e) => { const v = e.target.valueAsNumber; if (Number.isFinite(v) && v >= min) onChange(v) }}
    />
  )
}
