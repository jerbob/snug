import { type ReactNode, useEffect, useRef } from "react";

/** A modal window (the native <dialog>). Escape, "Done" or a click outside it closes it. */
export function Dialog({
  title,
  onClose,
  children,
  footer,
  className = "",
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  // The dialog has no padding, so a click on the dialog element itself is a click on the backdrop.
  // Both press and release must be outside: a text selection that ends outside must not close it.
  const downOutside = useRef(false);
  return (
    <dialog
      ref={ref}
      className={`dialog ${className}`}
      onClose={onClose}
      onPointerDown={(e) => {
        downOutside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (downOutside.current && e.target === e.currentTarget)
          ref.current?.close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button onClick={() => ref.current?.close()} aria-label="Close">
          ×
        </button>
      </header>
      <div className="body">{children}</div>
      <footer>
        {footer}
        <button className="primary" onClick={() => ref.current?.close()}>
          Done
        </button>
      </footer>
    </dialog>
  );
}

/** A number input in cm that keeps the last valid value while you type. */
export function Num({
  value,
  onChange,
  min = 0,
  step = 0.1,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  step?: number;
  label: string;
}) {
  return (
    <input
      type="number"
      aria-label={label}
      title={label}
      min={min}
      step={step}
      value={Math.round(value * 10) / 10}
      onChange={(e) => {
        const v = e.target.valueAsNumber;
        if (Number.isFinite(v) && v >= min) onChange(v);
      }}
    />
  );
}
