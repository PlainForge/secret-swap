import { useEffect } from 'react';

export function Screen({ title, onBack, right, children, className = '' }) {
  return (
    <div className={`screen ${className}`}>
      <header className="topbar">
        {onBack ? (
          <button className="icon-btn" onClick={onBack} data-sound="back" aria-label="Back">‹</button>
        ) : <span className="icon-btn ghost" />}
        <div className="topbar-title">{title}</div>
        {right || <span className="icon-btn ghost" />}
      </header>
      <div className="screen-body">{children}</div>
    </div>
  );
}

export function Sheet({ open, onClose, title, children }) {
  useEffect(() => {
    if (!open) return;
    const k = (e) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-label={title}>
        <div className="sheet-handle" />
        {title && <h2 className="sheet-title">{title}</h2>}
        {children}
      </div>
    </div>
  );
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
