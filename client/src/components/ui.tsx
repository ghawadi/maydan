import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { paintAvatar } from '../game/character2d';
import { cx } from '../lib/utils';

// ─── Logo ───────────────────────────────────────────────────────────────────

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="logo">
      <svg className="logo-mark" viewBox="0 0 40 40" aria-hidden="true">
        <defs>
          <linearGradient id="mkm" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#2BE3A4" />
            <stop offset="1" stopColor="#4DC3FF" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="36" height="36" rx="11" fill="url(#mkm)" />
        <path d="M10 28V13.5l6.2 8 3.8-8 3.8 8 6.2-8V28" fill="none" stroke="#07131F" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="30.5" cy="10.5" r="2.6" fill="#07131F" />
      </svg>
      {!compact && (
        <span className="logo-word">
          maydan<span className="logo-dot">.</span>
        </span>
      )}
    </span>
  );
}

// ─── Game icons ─────────────────────────────────────────────────────────────

const ICON_PATHS: Record<string, ReactNode> = {
  snow: (
    <>
      <path d="M24 8v32M10.1 16l27.8 16M10.1 32l27.8-16" />
      <path d="M24 13l-3.5-3.5M24 13l3.5-3.5M24 35l-3.5 3.5M24 35l3.5 3.5M14.2 21.3l-4.7.6M19.7 35.3l-4.5 1.8M33.8 21.3l4.7.6M28.3 35.3l4.5 1.8M14.2 26.7l-4.7-.6M19.7 12.7l-4.5-1.8M33.8 26.7l4.7-.6M28.3 12.7l4.5-1.8" />
    </>
  ),
  knock: (
    <>
      <path d="M9 24h9M15 17l7 7-7 7" />
      <path d="M25 15c3 2.5 3 15.5 0 18M30.5 11c5.5 4.5 5.5 21.5 0 26" />
      <circle cx="39" cy="24" r="3" fill="currentColor" stroke="none" />
    </>
  ),
  tag: (
    <>
      <circle cx="24" cy="24" r="15" />
      <circle cx="24" cy="24" r="8.5" />
      <circle cx="24" cy="24" r="2.6" fill="currentColor" stroke="none" />
      <path d="M24 5v6M24 37v6M5 24h6M37 24h6" />
    </>
  ),
  flag: (
    <>
      <path d="M14 41V8" />
      <path d="M14 10c7-4 13 4 21 0v13c-8 4-14-4-21 0z" fill="currentColor" fillOpacity=".22" />
      <circle cx="14" cy="7" r="2.5" fill="currentColor" stroke="none" />
    </>
  ),
  storm: (
    <>
      <path d="M10 28a9 9 0 0 1 5-16 12 12 0 0 1 22 3 8 8 0 0 1-1 13" />
      <path d="M25 24l-5 8h7l-4 9 9-12h-7l4-5z" fill="currentColor" fillOpacity=".25" />
    </>
  ),
  lava: (
    <>
      <path d="M5 39l12-20 6 8 5-11 12 23z" />
      <path d="M15 26c2 2 4 2 6 0M26 23c2-3 5-3 7 0v5c0 3-7 3-7 0z" fill="currentColor" fillOpacity=".25" />
      <path d="M9 14c1.5-2.5 4-2.5 5.5 0M31 10c1.5-2.5 4-2.5 5.5 0" />
    </>
  ),
  vault: (
    <>
      <rect x="7" y="9" width="34" height="30" rx="6" />
      <circle cx="23" cy="24" r="9.5" />
      <path d="M23 17v14M16 24h14M18.5 19.5l9 9M27.5 19.5l-9 9" />
      <circle cx="35" cy="24" r="2" fill="currentColor" stroke="none" />
    </>
  ),
  fuse: (
    <>
      <circle cx="22" cy="28" r="10.5" fill="currentColor" fillOpacity=".2" />
      <path d="M18 17v-4h8v4" />
      <path d="M26 14c4-1 5-5 7-6" />
      <path d="M36 5l1.5 3.5L41 10l-3.5 1.5L36 15l-1.5-3.5L31 10l3.5-1.5z" fill="currentColor" stroke="none" />
    </>
  ),
  crown: (
    <>
      <path d="M7 33l-2-19 10 8 9-13 9 13 10-8-2 19z" fill="currentColor" fillOpacity=".2" />
      <path d="M7 39h34" />
      <circle cx="24" cy="27" r="2" fill="currentColor" stroke="none" />
    </>
  ),
  ball: (
    <>
      <circle cx="24" cy="24" r="16" />
      <path d="M24 16l7.6 5.5-2.9 9h-9.4l-2.9-9z" fill="currentColor" fillOpacity=".22" />
      <path d="M24 16V9M31.6 21.5l6.5-2.2M28.7 30.5l4 5.5M19.3 30.5l-4 5.5M16.4 21.5l-6.5-2.2" />
    </>
  ),
  sprint: (
    <>
      <path d="M8 36c8-16 20-24 32-26" />
      <path d="M6 41c9-17 21-25 33-27" opacity=".45" />
      <path d="M34 20V8M34 9h8v6h-8M34 15h7v5h-7" fill="currentColor" fillOpacity=".2" />
      <path d="M8 22h8M5 28h8" />
    </>
  ),
  code: (
    <>
      <path d="M16 13l-10 11 10 11M32 13l10 11-10 11" />
      <path d="M27 10l-6 28" />
    </>
  ),
};

export function GameIcon({ icon, accent = '#2BE3A4', size = 44 }: { icon: string; accent?: string; size?: number }) {
  const node = ICON_PATHS[icon] || ICON_PATHS.code;
  return (
    <span className="game-icon" style={{ width: size, height: size, color: accent, background: `${accent}1c`, borderColor: `${accent}44` }}>
      <svg viewBox="0 0 48 48" width={size * 0.62} height={size * 0.62} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {node}
      </svg>
    </span>
  );
}

// ─── Character avatar (same painter as the 2D game) ─────────────────────────

export function CharacterAvatar({
  skin,
  teamColor = null,
  size = 64,
  animated = false,
  className,
}: {
  skin: string;
  teamColor?: string | null;
  size?: number;
  animated?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let raf = 0;
    let start = performance.now();
    const draw = (now: number) => {
      paintAvatar(canvas, skin, teamColor, (now - start) / 1000, size);
      if (animated) raf = requestAnimationFrame(draw);
    };
    draw(performance.now());
    return () => cancelAnimationFrame(raf);
  }, [skin, teamColor, size, animated]);
  return <canvas ref={ref} className={cx('avatar-canvas', className)} style={{ width: size, height: size }} aria-hidden="true" />;
}

// ─── Modal ──────────────────────────────────────────────────────────────────

export function Modal({
  open,
  onClose,
  title,
  children,
  wide = false,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  wide?: boolean;
  footer?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-modal="true">
      <div className={cx('modal-card', wide && 'modal-wide')}>
        {title && (
          <div className="modal-head">
            <h3>{title}</h3>
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        )}
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

// ─── Spinner ────────────────────────────────────────────────────────────────

export function Spinner({ size = 22 }: { size?: number }) {
  return (
    <span className="spinner" style={{ width: size, height: size }} role="status" aria-label="loading">
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
        <path d="M12 3a9 9 0 1 0 9 9" />
      </svg>
    </span>
  );
}

export function FullPageLoader({ label }: { label?: string }) {
  return (
    <div className="full-loader">
      <Spinner size={30} />
      {label && <span>{label}</span>}
    </div>
  );
}

// ─── Toasts ─────────────────────────────────────────────────────────────────

interface ToastItem {
  id: number;
  text: string;
  kind: 'ok' | 'err' | 'info';
}

const ToastCtx = createContext<{ push: (text: string, kind?: ToastItem['kind']) => void }>({ push: () => {} });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(1);
  const push = useCallback((text: string, kind: ToastItem['kind'] = 'ok') => {
    const id = idRef.current++;
    setItems((prev) => [...prev.slice(-3), { id, text, kind }]);
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 3000);
  }, []);
  const value = useMemo(() => ({ push }), [push]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cx('toast', `toast-${t.kind}`)}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return useContext(ToastCtx);
}

// ─── Small helpers ──────────────────────────────────────────────────────────

export function Badge({ children, tone = 'default' }: { children: ReactNode; tone?: 'default' | 'mint' | 'amber' | 'coral' | 'violet' | 'sky' }) {
  return <span className={cx('badge', `badge-${tone}`)}>{children}</span>;
}

export function LangToggle() {
  return null;
}

export function TeamName({ team, t }: { team: number; t: (k: string) => string }) {
  return <>{team === 0 ? t('hud.teamA') : t('hud.teamB')}</>;
}
