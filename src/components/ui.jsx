import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export function Screen({ title, onBack, right, children, footer, className = '' }) {
  return (
    <div className={`screen ${className}`}>
      <header className="topbar">
        {onBack ? (
          <button className="icon-btn back-btn" onClick={onBack} data-sound="back" aria-label="Back">
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        ) : <span className="icon-btn ghost" />}
        <div className="topbar-title">{title}</div>
        {right || <span className="icon-btn ghost" />}
      </header>
      <div className="screen-body">{children}</div>
      {footer && <footer className="screen-footer">{footer}</footer>}
    </div>
  );
}

export function Sheet({ open, onClose, title, children, className = '' }) {
  const downOutside = useRef(false);
  useEffect(() => {
    if (!open) return;
    const k = (e) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  // Rendered straight into <body>: inside the app, an animated ancestor can become the sheet's
  // containing block and shrink it, leaving gaps at the sides or bottom on mobile browsers.
  return createPortal(
    // A tap outside closes the sheet and does nothing else. It closes on the click (not on pointer
    // down), so the backdrop is still there to receive that click instead of the button behind it,
    // and only when the press also started outside (dragging out of the sheet doesn't close it).
    <div className="sheet-backdrop"
      onPointerDown={(e) => { downOutside.current = e.target === e.currentTarget; }}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget && downOutside.current) onClose();
        downOutside.current = false;
      }}>
      <div className={`sheet ${className}`} role="dialog" aria-label={title}>
        <div className="sheet-handle" />
        {title && <h2 className="sheet-title">{title}</h2>}
        {children}
      </div>
    </div>,
    document.body,
  );
}

// − 3 + number picker: big tap targets instead of a tiny number field on phones.
export function Stepper({ label, hint, value, onChange, min = 0, max = 20 }) {
  return (
    <div className="stepper-row">
      <span className="field-label">{label}{hint && <em>{hint}</em>}</span>
      <div className="stepper">
        <button type="button" className="step-btn" disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} aria-label={`Fewer ${label}`}>−</button>
        <span className="step-val" aria-live="polite">{value}</span>
        <button type="button" className="step-btn" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} aria-label={`More ${label}`}>+</button>
      </div>
    </div>
  );
}

// Tab bar whose highlight slides to, and exactly covers, the selected tab, whatever its text
// (counts and badges included). Tabs share the width by their content, not in equal thirds.
export function Tabs({ tabs, value, onChange }) {
  const bar = useRef(null);
  const [thumb, setThumb] = useState(null);
  useLayoutEffect(() => {
    const measure = () => {
      const el = bar.current?.querySelector('[aria-selected="true"]');
      if (el) setThumb({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    if (ro && bar.current) { ro.observe(bar.current); bar.current.querySelectorAll('button').forEach((b) => ro.observe(b)); }
    document.fonts?.ready.then(measure); // emoji/fonts can change widths after first paint
    return () => ro?.disconnect();
  }, [value, tabs.length]);
  return (
    <div className="tabs" role="tablist" ref={bar}>
      {thumb && <span className="tabs-thumb" style={{ transform: `translateX(${thumb.left}px)`, width: thumb.width }} />}
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className={value === t.id ? 'on' : ''} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

// Toasts also go into <body> so they show above open sheets.
export function Toast({ text }) {
  return text ? createPortal(<div className="toast">{text}</div>, document.body) : null;
}

export function Spinner() {
  return <span className="spinner" aria-label="Loading" />;
}

export function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}{hint && <em>{hint}</em>}</span>
      {children}
    </label>
  );
}
