import type { Lang } from '../../../shared/types';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export function fmtDate(ts: number, lang: Lang): string {
  try {
    return new Date(ts).toLocaleDateString(lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export function fmtDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  if (m <= 0) return `${s}s`;
  return `${m}m ${s.toString().padStart(2, '0')}s`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fallthrough */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function playerKeyFor(code: string): string {
  const k = `maydan_pk_${code.toUpperCase()}`;
  try {
    let v = localStorage.getItem(k);
    if (!v) {
      v = 'pk_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
      localStorage.setItem(k, v);
    }
    return v;
  } catch {
    return 'pk_' + Math.random().toString(36).slice(2, 10);
  }
}

export function rememberPlayer(code: string, data: { name: string; skin: string }): void {
  try {
    localStorage.setItem(`maydan_player_${code.toUpperCase()}`, JSON.stringify(data));
  } catch {
    /* ignore */
  }
}

export function recallPlayer(code: string): { name: string; skin: string } | null {
  try {
    const raw = localStorage.getItem(`maydan_player_${code.toUpperCase()}`);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (p && typeof p.name === 'string' && typeof p.skin === 'string') return p;
  } catch {
    /* ignore */
  }
  return null;
}

/** Round a number to a fixed number of decimals for display. */
export function fmtNum(n: number, digits = 0): string {
  if (!isFinite(n)) return '0';
  return n.toFixed(digits);
}
