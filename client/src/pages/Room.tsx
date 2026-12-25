import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { sfx } from '../lib/sfx';
import { RoomClient, type HudView, type UiPlayer, type UiState } from '../game/roomClient';
import { CharacterAvatar, GameIcon, Logo, Modal, Spinner, useToast } from '../components/ui';
import { QrCanvas } from '../components/Qr';
import { GAMES, getGame } from '../../../shared/games';
import { TEAM_COLORS, ST_BOOST, ST_RAPID, ST_SHIELD, ST_SUPER } from '../../../shared/types';
import type { ClientQuestion, CustomGame, GameMeta, Quiz, RoomMeta } from '../../../shared/types';
import { cx, fmtTime, playerKeyFor, recallPlayer, copyText } from '../lib/utils';
import { SKIN_MAP } from '../../../shared/characters';

const TEAMS = TEAM_COLORS;
const NO_TARGET = new Set(['royale', 'lava', 'fuse', 'sprint']);

function teamName(team: number, t: (k: string) => string): string {
  return team === 0 ? t('hud.teamA') : t('hud.teamB');
}

function roundScore(v: any): string {
  const n = Number(v) || 0;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function objectiveText(meta: RoomMeta, t: (k: string, v?: any) => string, lang: string): string {
  if (meta.game.custom) return t('mode.custom.obj');
  const id = meta.gameId;
  const key = `mode.${id}.obj`;
  const n = id === 'sprint' ? 3 : meta.settings.target;
  const s = t(key, { n });
  return s === key ? t('mode.custom.obj') : s;
}

// ─── tiny inline icons ──────────────────────────────────────────────────────

function Ico({ name, size = 20 }: { name: string; size?: number }) {
  const p: Record<string, React.ReactNode> = {
    sound: (
      <>
        <path d="M4 9v6h4l5 4V5L8 9z" />
        <path d="M16 9c1.6 1.8 1.6 4.2 0 6M19 6c3 3.2 3 8.8 0 12" />
      </>
    ),
    mute: (
      <>
        <path d="M4 9v6h4l5 4V5L8 9z" />
        <path d="M17 9l4 6M21 9l-4 6" />
      </>
    ),
    menu: (
      <>
        <path d="M4 7h16M4 12h16M4 17h16" />
      </>
    ),
    copy: (
      <>
        <rect x="9" y="9" width="11" height="11" rx="2.5" />
        <path d="M5 15V6a2 2 0 0 1 2-2h9" />
      </>
    ),
    check: <path d="M4 12l5 5L20 6" />,
    eye: (
      <>
        <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
    left: <path d="M15 5l-7 7 7 7" />,
    right: <path d="M9 5l7 7-7 7" />,
    up: <path d="M12 19V6M6 12l6-6 6 6" />,
    bolt: <path d="M13 2L5 13h6l-1 9 9-12h-6l0-8z" />,
    star: <path d="M12 3l2.7 5.8 6.3.8-4.6 4.3 1.2 6.3L12 17l-5.6 3.2 1.2-6.3L3 9.6l6.3-.8z" />,
    attack: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.8 2.8M16.2 16.2L19 19M19 5l-2.8 2.8M7.8 16.2L5 19" />
      </>
    ),
    dash: <path d="M4 7l6 5-6 5M12 7l6 5-6 5" />,
    bot: (
      <>
        <rect x="5" y="8" width="14" height="11" rx="3" />
        <path d="M12 4v4M9 13h.01M15 13h.01M9 16h6" />
      </>
    ),
    users: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2 20c0-4.5 3-7 7-7s7 2.5 7 7" />
        <circle cx="17.5" cy="9" r="2.5" />
        <path d="M17 14c3 0 5 2 5 5" />
      </>
    ),
    door: <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9" />,
    crown: <path d="M3 18l-1.5-11 6 4.5L12 4l4.5 7.5 6-4.5L21 18zM3 21h18" />,
    heart: <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" />,
  };
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {p[name] || p.menu}
    </svg>
  );
}

// ─── Joystick ──────────────────────────────────────────────────────────────

function Joystick({ rt }: { rt: RoomClient }) {
  const zoneRef = useRef<HTMLDivElement | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const active = useRef<{ id: number; cx: number; cy: number } | null>(null);
  const R = 46;

  const update = (e: RPointerEvent) => {
    const a = active.current;
    if (!a || a.id !== e.pointerId) return;
    let dx = e.clientX - a.cx;
    let dy = e.clientY - a.cy;
    const len = Math.hypot(dx, dy);
    if (len > R) {
      dx = (dx / len) * R;
      dy = (dy / len) * R;
    }
    setKnob({ x: dx, y: dy });
    rt.setJoystick(dx / R, -dy / R);
  };
  return (
    <div
      className="joy-zone"
      ref={zoneRef}
      onPointerDown={(e) => {
        if (active.current) return;
        const el = zoneRef.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        active.current = { id: e.pointerId, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        update(e);
      }}
      onPointerMove={update}
      onPointerUp={(e) => {
        if (active.current?.id !== e.pointerId) return;
        active.current = null;
        setKnob({ x: 0, y: 0 });
        rt.setJoystick(0, 0);
      }}
      onPointerCancel={(e) => {
        if (active.current?.id !== e.pointerId) return;
        active.current = null;
        setKnob({ x: 0, y: 0 });
        rt.setJoystick(0, 0);
      }}
      aria-label="movement joystick"
    >
      <div className="joy-base">
        <div className="joy-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
      </div>
    </div>
  );
}

// ─── Action buttons ────────────────────────────────────────────────────────

function ActionButton({
  label,
  icon,
  hint,
  onDown,
  onUp,
  variant = '',
  size = 'md',
  disabled = false,
  fill,
  ready = false,
  hidden = false,
}: {
  label: string;
  icon: string;
  hint?: string;
  onDown: () => void;
  onUp?: () => void;
  variant?: string;
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  fill?: number;
  ready?: boolean;
  hidden?: boolean;
}) {
  const [pressed, setPressed] = useState(false);
  const release = (e?: RPointerEvent) => {
    if (!pressed && !e) return;
    setPressed(false);
    onUp?.();
  };
  if (hidden) return null;
  return (
    <button
      type="button"
      className={cx('act-btn', `act-${size}`, variant && `act-${variant}`, pressed && 'pressed', ready && 'ready', disabled && 'disabled')}
      style={fill !== undefined ? ({ ['--fill' as any]: `${Math.max(0, Math.min(100, fill))}%` }) : undefined}
      disabled={disabled}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (disabled) return;
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        setPressed(true);
        sfx.unlock();
        onDown();
      }}
      onPointerUp={(e) => {
        e.preventDefault();
        release(e);
      }}
      onPointerCancel={() => release()}
      onLostPointerCapture={() => release()}
    >
      <span className="act-ico">
        <Ico name={icon} size={size === 'lg' ? 26 : size === 'sm' ? 18 : 21} />
      </span>
      <span className="act-label">{label}</span>
      {hint && <span className="act-hint">{hint}</span>}
    </button>
  );
}

// ─── Objective / scoreboard ────────────────────────────────────────────────

function Objective({ meta, hud, t, pick }: { meta: RoomMeta; hud: HudView; t: (k: string, v?: any) => string; pick: (en: string, ar: string) => string }) {
  const mode = hud.mode || {};
  const id = meta.gameId;
  const teamsOn = meta.settings.teams && meta.game.teams !== 'none';
  const target = meta.settings.target;
  const players = hud.players;
  const nameOf = (pid: string | null | undefined) => players.find((p) => p.id === pid)?.name || '—';
  const scores = Array.isArray(mode.scores) ? mode.scores : [0, 0];
  const timeLeft = typeof mode.timeLeft === 'number' ? mode.timeLeft : hud.timeLeft;
  const teamScore = (team: number) => roundScore(scores[team]);

  let main: React.ReactNode = null;
  let sub: React.ReactNode = null;
  const showTimer = typeof mode.timeLeft === 'number';
  const showTarget = !NO_TARGET.has(id) && !meta.game.custom;

  if (meta.game.custom) {
    const h = mode.hud || {};
    const hs = Array.isArray(h.scores) ? h.scores : null;
    main = <span className="obj-title">{h.title || pick(meta.game.nameEn, meta.game.nameAr)}</span>;
    sub = (
      <>
        {hs && hs.length === 2 && typeof hs[0] === 'number' ? (
          <div className="score-teams small">
            <span className="team-score t0"><i />{teamName(0, t)} <b>{roundScore(hs[0])}</b></span>
            <span className="vs">–</span>
            <span className="team-score t1"><b>{roundScore(hs[1])}</b> {teamName(1, t)}<i /></span>
          </div>
        ) : hs ? (
          <div className="obj-lines">{hs.slice(0, 2).map((x: any, i: number) => <span key={i}>{String(x)}</span>)}</div>
        ) : null}
        {Array.isArray(h.lines) && h.lines.length > 0 && <div className="obj-note">{h.lines.slice(0, 2).join(' · ')}</div>}
      </>
    );
  } else if (id === 'royale') {
    const s = mode.storm || {};
    main = (
      <div className="obj-row">
        <span className="obj-chip alive"><Ico name="users" size={15} /> {t('hud.alive', { n: mode.alive ?? 0 })}</span>
      </div>
    );
    sub = <div className="obj-note pulse-soft">{s.phase === 'shrink' ? t('hud.stormClosing') : t('hud.stormWaiting', { n: Math.ceil(s.timer || 0) })}</div>;
  } else if (id === 'lava') {
    main = (
      <div className="obj-row">
        <span className="obj-chip alive"><Ico name="users" size={15} /> {t('hud.alive', { n: mode.alive ?? 0 })}</span>
      </div>
    );
    sub = <div className="obj-note pulse-soft">{mode.shrinkT > 0 ? t('hud.lavaShrink', { n: Math.ceil(mode.shrinkT) }) : t('hud.lavaMax')}</div>;
  } else if (id === 'fuse') {
    const b = mode.bomb || {};
    main = (
      <div className="obj-row">
        <span className="obj-chip alive"><Ico name="users" size={15} /> {t('hud.alive', { n: mode.alive ?? 0 })}</span>
        {b.state === 'held' && <span className="obj-chip bomb">💣 {t('hud.fuse')} {(b.fuse ?? 0).toFixed(1)}s</span>}
      </div>
    );
    sub = <div className="obj-note">{b.state === 'held' ? pick(`${nameOf(b.holder)} has the bomb!`, `${nameOf(b.holder)} يحمل القنبلة!`) : b.state === 'respawning' ? pick('New bomb incoming…', 'قنبلة جديدة قادمة…') : pick('Grab the bomb!', 'التقط القنبلة!')}</div>;
  } else if (id === 'sprint') {
    const racers = Array.isArray(mode.racers) ? [...mode.racers].sort((a: any, b: any) => b.prog - a.prog) : [];
    main = (
      <div className="obj-row">
        <span className="obj-chip"><Ico name="star" size={14} /> {pick(`Lap ${Math.min((meta as any).laps || 3, 3)} race`, 'سباق اللفات')}</span>
        {mode.finishT > 0 && <span className="obj-chip bomb">{Math.ceil(mode.finishT)}s</span>}
      </div>
    );
    sub = (
      <div className="obj-racers">
        {racers.slice(0, 3).map((r: any, i: number) => (
          <div key={r.id} className="racer-row">
            <span className="racer-pos">{i + 1}</span>
            <span className="racer-name">{nameOf(r.id)}</span>
            <span className="racer-lap">{r.finished ? '🏁' : t('hud.lap', { a: Math.min(mode.laps || 3, r.lap + 1), b: mode.laps || 3 })}</span>
          </div>
        ))}
      </div>
    );
  } else if (id === 'crown') {
    const c = mode.crown || {};
    if (teamsOn) {
      main = (
        <div className="score-teams">
          <span className="team-score t0"><i />{teamName(0, t)} <b>{teamScore(0)}</b></span>
          <span className="vs">–</span>
          <span className="team-score t1"><b>{teamScore(1)}</b> {teamName(1, t)}<i /></span>
        </div>
      );
    } else {
      main = (
        <div className="top3">
          {players.slice(0, 3).map((p, i) => (
            <span key={p.id} className={cx('top3-row', !p.alive && 'dead')}>
              <em>{i + 1}</em>
              {p.name} <b>{roundScore(p.score)}</b>
            </span>
          ))}
        </div>
      );
    }
    sub = (
      <div className="obj-note crown-note">
        <Ico name="crown" size={14} /> {c.state === 'held' ? t('hud.crownHeld', { name: nameOf(c.holder) }) : t('hud.crownFree')}
      </div>
    );
  } else if (id === 'skyball') {
    main = (
      <div className="score-teams">
        <span className="team-score t0"><i />{teamName(0, t)} <b>{teamScore(0)}</b></span>
        <span className="vs">–</span>
        <span className="team-score t1"><b>{teamScore(1)}</b> {teamName(1, t)}<i /></span>
      </div>
    );
    sub = (
      <div className="score-bars">
        <div className="sbar t0"><span style={{ width: `${Math.min(100, (Number(scores[0]) / Math.max(1, target)) * 100)}%` }} /></div>
        <div className="sbar t1"><span style={{ width: `${Math.min(100, (Number(scores[1]) / Math.max(1, target)) * 100)}%` }} /></div>
      </div>
    );
  } else if (id === 'heist') {
    main = (
      <div className="score-teams">
        <span className="team-score t0"><i />{teamName(0, t)} <b>{teamScore(0)}</b></span>
        <span className="vs">–</span>
        <span className="team-score t1"><b>{teamScore(1)}</b> {teamName(1, t)}<i /></span>
      </div>
    );
    sub = (
      <div className="score-bars">
        <div className="sbar t0"><span style={{ width: `${Math.min(100, (Number(scores[0]) / Math.max(1, target)) * 100)}%` }} /></div>
        <div className="sbar t1"><span style={{ width: `${Math.min(100, (Number(scores[1]) / Math.max(1, target)) * 100)}%` }} /></div>
      </div>
    );
  } else if (teamsOn) {
    main = (
      <div className="score-teams">
        <span className="team-score t0"><i />{teamName(0, t)} <b>{teamScore(0)}</b></span>
        <span className="vs">–</span>
        <span className="team-score t1"><b>{teamScore(1)}</b> {teamName(1, t)}<i /></span>
      </div>
    );
    if (id === 'tag' && Array.isArray(mode.zones)) {
      sub = (
        <div className="zone-pips">
          {mode.zones.map((z: any, i: number) => (
            <span key={z.id || i} className={cx('zpip', z.owner === 0 && 't0', z.owner === 1 && 't1', z.contested && 'contested')}>
              {z.owner === 0 || z.owner === 1 ? (z.owner === 0 ? 'A' : 'B') : '•'}
            </span>
          ))}
        </div>
      );
    }
  } else {
    // FFA score modes: snowbrawl, knockback, fuse
    main = (
      <div className="top3">
        {players.slice(0, 3).map((p, i) => (
          <span key={p.id} className={cx('top3-row', !p.alive && 'dead')}>
            <em>{i + 1}</em>
            {p.name} <b>{roundScore(p.score)}</b>
          </span>
        ))}
      </div>
    );
  }

  if (id === 'knockback' && mode.island) {
    const isl = mode.island;
    sub = (
      <div className={cx('obj-note', isl.phase === 'shrink' && 'pulse-soft')}>
        {isl.phase === 'shrink' ? t('hud.islandShrink') : t('hud.islandShrinkIn', { n: Math.ceil(isl.timer || 0) })}
      </div>
    );
  }

  return (
    <div className="objective glass">
      {main}
      {sub}
      <div className="obj-foot">
        {showTimer && <span className="obj-timer">{fmtTime(timeLeft)}</span>}
        {showTarget && <span className="obj-target">{t('hud.target', { n: target })}</span>}
      </div>
    </div>
  );
}

// ─── Focus player card ─────────────────────────────────────────────────────

function FocusCard({ hud, meta, t }: { hud: HudView; meta: RoomMeta; t: (k: string, v?: any) => string }) {
  if (!hud.focusId) return null;
  const infinite = !!meta.settings.infiniteEnergy;
  const skin = hud.focusSkin || 'omar';
  const teamColor = meta.settings.teams && meta.game.teams !== 'none' && (hud.focusTeam === 0 || hud.focusTeam === 1) ? TEAMS[hud.focusTeam] : null;
  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const sup = Math.max(0, Math.min(100, hud.sup));
  return (
    <div className={cx('focus-card glass', !hud.focusAlive && 'is-down')}>
      <div className="fc-avatar">
        <CharacterAvatar skin={skin} teamColor={teamColor} size={42} />
      </div>
      <div className="fc-main">
        <div className="fc-name">
          <span className="fc-dot" style={{ background: teamColor || '#F4F6FF' }} />
          <span className="fc-title">{hud.focusName}</span>
          {hud.focusIsLocal && <em className="fc-you">{t('common.you')}</em>}
          {hud.focusIsLocal && <span className="fc-score">{roundScore(hud.score)}</span>}
        </div>
        <div className="fc-bars">
          <div className="fc-bar hp" title={`HP ${Math.round(hud.hp)}`}>
            <span style={{ width: `${hpPct}%` }} />
          </div>
          <div className={cx('fc-bar sup', sup >= 100 && 'full')} title={`Super ${Math.round(sup)}`}>
            <span style={{ width: `${sup}%` }} />
          </div>
        </div>
        {hud.focusIsLocal && (
          <div className="fc-meta">
            {infinite && <span className="fc-chip super">∞ {t('hud.infiniteEnergy')}</span>}
            {!!(hud.st & ST_SHIELD) && <span className="fc-chip shield">{t('hud.shield')}</span>}
            {!!(hud.st & ST_RAPID) && <span className="fc-chip rapid">{t('hud.rapid')}</span>}
            {!!(hud.st & ST_BOOST) && <span className="fc-chip boost">{t('hud.boost')}</span>}
            {!infinite && sup >= 100 && <span className="fc-chip super">{t('hud.superReady')}</span>}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Host spectator bar ────────────────────────────────────────────────────

function HostBar({ rt, ui, t }: { rt: RoomClient; ui: UiState; t: (k: string, v?: any) => string }) {
  const meta = ui.meta!;
  const players = meta.players;
  const { overview, focusId } = ui.spectate;
  const scroller = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = scroller.current?.querySelector('.hb-chip.active') as HTMLElement | null;
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [focusId]);
  if (!players.length) return null;
  return (
    <div className="host-bar glass">
      <div className="hb-label">
        <Ico name="eye" size={16} />
        <span>{t('hud.hostBar')}</span>
      </div>
      <button className="hb-arrow" onClick={() => rt.cycleSpectate(-1)} aria-label={t('common.back')}>
        <span dir="ltr"><Ico name="left" size={16} /></span>
      </button>
      <div className="hb-scroll" ref={scroller}>
        <button className={cx('hb-chip overview', overview && 'active')} onClick={() => rt.setOverview(true)}>
          <span className="hb-av">◈</span>
          <span>{t('hud.overview')}</span>
        </button>
        {players.map((p) => {
          const live = ui.hud?.players.find((x) => x.id === p.id);
          const alive = live ? live.alive : true;
          return (
            <button key={p.id} className={cx('hb-chip', !overview && focusId === p.id && 'active', !alive && 'dead')} onClick={() => rt.setSpectate(p.id)}>
              <span className="hb-av">
                <CharacterAvatar skin={p.skin} teamColor={meta.settings.teams && (p.team === 0 || p.team === 1) ? TEAMS[p.team] : null} size={26} />
              </span>
              <span className="hb-name">{p.name}</span>
              {p.id === ui.pid && <em>{t('common.you')}</em>}
              {!alive && <span className="hb-dead">✕</span>}
            </button>
          );
        })}
      </div>
      <button className="hb-arrow" onClick={() => rt.cycleSpectate(1)} aria-label={t('common.start')}>
        <span dir="ltr"><Ico name="right" size={16} /></span>
      </button>
    </div>
  );
}

// ─── Game picker / quiz picker modals ──────────────────────────────────────

function GamePickerModal({ open, onClose, currentId, onPick, t, pick }: { open: boolean; onClose: () => void; currentId: string; onPick: (id: string) => void; t: (k: string, v?: any) => string; pick: (en: string, ar: string) => string }) {
  const [customs, setCustoms] = useState<{ id: string; name: string; description: string; engine: '2d' | '3d'; gameMeta: GameMeta | null }[]>([]);
  useEffect(() => {
    if (!open) return;
    api<{ games: any[] }>('/custom-games')
      .then((r) => setCustoms(r.games.map((g) => ({ id: 'custom:' + g.id, name: g.name, description: g.description || '', engine: g.engine, gameMeta: g.gameMeta }))))
      .catch(() => setCustoms([]));
  }, [open]);
  const all: GameMeta[] = [
    ...GAMES,
    ...customs.map(
      (c): GameMeta => ({
        id: c.id,
        engine: c.engine,
        teams: c.engine ? (c.gameMeta?.teams || 'none') : 'none',
        unique: true,
        custom: true,
        nameEn: c.gameMeta?.nameEn || c.name,
        nameAr: c.gameMeta?.nameAr || c.name,
        descEn: c.description || 'Custom mode',
        descAr: c.description || 'طور مخصص',
        tagEn: '',
        tagAr: '',
        accent: c.gameMeta?.accent || '#2BE3A4',
        accent2: '#FFC857',
        icon: 'code',
        theme: 'neon',
        speed: c.engine === '3d' ? 7 : 4.4,
        targetDefault: 30,
        durationDefault: 240,
        order: 100,
      }),
    ),
  ];
  return (
    <Modal open={open} onClose={onClose} title={t('lobby.gameMode')} wide>
      <div className="picker-grid">
        {all.map((g) => (
          <button
            key={g.id}
            className={cx('picker-card', currentId === g.id && 'selected')}
            style={{ ['--accent' as any]: g.accent }}
            onClick={() => onPick(g.id)}
          >
            <GameIcon icon={g.icon} accent={g.accent} size={42} />
            <span className="pc-main">
              <strong>{pick(g.nameEn, g.nameAr)}</strong>
              <span className="muted small">{pick(g.descEn, g.descAr)}</span>
              <span className="pc-tags">
                <span className={`pill pill-engine ${g.engine === '3d' ? 'e3d' : 'e2d'}`}>{g.engine === '3d' ? '3D' : '2D'}</span>
                {g.unique && <span className="pill pill-unique">{t('landing.unique')}</span>}
                {g.custom && <span className="pill pill-mint">{t('custom.previewBadge')}</span>}
              </span>
            </span>
            <span className="qp-check">{currentId === g.id ? '✓' : ''}</span>
          </button>
        ))}
      </div>
      <p className="muted small">{t('lobby.switchQuiz')}: {t('host.step2')}</p>
    </Modal>
  );
}

function QuizPickerModal({ open, onClose, currentId, onPick, t }: { open: boolean; onClose: () => void; currentId: string; onPick: (id: string) => void; t: (k: string, v?: any) => string }) {
  const [list, setList] = useState<Quiz[] | null>(null);
  useEffect(() => {
    if (!open) return;
    setList(null);
    api<{ quizzes: Quiz[] }>('/quizzes')
      .then((r) => setList(r.quizzes))
      .catch(() => setList([]));
  }, [open]);
  return (
    <Modal open={open} onClose={onClose} title={t('lobby.quiz')}>
      {list === null ? (
        <div className="panel-loader"><Spinner size={22} /></div>
      ) : list.length === 0 ? (
        <p className="muted">{t('quiz.empty')}</p>
      ) : (
        <div className="picker-list">
          {list.map((q) => (
            <button key={q.id} className={cx('picker-row', currentId === q.id && 'selected')} onClick={() => onPick(q.id)}>
              <span className={`pill ${q.language === 'ar' ? 'pill-mint' : 'pill-sky'}`}>{q.language === 'ar' ? 'AR' : 'EN'}</span>
              <span className="pc-main">
                <strong>{q.title}</strong>
                <span className="muted small">{t('quiz.count', { n: q.questions.length })}</span>
              </span>
              <span className="qp-check">{currentId === q.id ? '✓' : ''}</span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

// ─── Lobby host panel ──────────────────────────────────────────────────────

function LobbyHostPanel({ rt, ui, t, pick }: { rt: RoomClient; ui: UiState; t: (k: string, v?: any) => string; pick: (en: string, ar: string) => string }) {
  const meta = ui.meta!;
  const toast = useToast();
  const [gamePicker, setGamePicker] = useState(false);
  const [quizPicker, setQuizPicker] = useState(false);
  const [starting, setStarting] = useState(false);
  const [multi, setMulti] = useState(false);
  const teamsOn = meta.settings.teams && meta.game.teams !== 'none';
  const game = meta.game;
  const showTarget = !NO_TARGET.has(meta.gameId) || game.custom;
  const humanCount = meta.players.filter((p) => !p.isBot).length;
  const botCount = meta.players.filter((p) => p.isBot).length;
  const infiniteEnergy = !!meta.settings.infiniteEnergy;

  const setTarget = (v: number) => void rt.hostEmit('host:setSettings', { settings: { target: Math.max(1, Math.min(500, v)) } });
  const setMins = (v: number) => void rt.hostEmit('host:setSettings', { settings: { durationSec: Math.max(1, Math.min(15, v)) * 60 } });

  const addBot = async (level: number) => {
    sfx.unlock();
    sfx.play('ui');
    const res = await rt.hostEmit('host:addBot', { level });
    if (res && res.ok === false && res.error === 'full') toast.push(pick('Room is full', 'الغرفة ممتلئة'), 'err');
  };

  const start = async () => {
    if (starting) return;
    setStarting(true);
    sfx.unlock();
    const res = await rt.hostEmit('host:start', {});
    if (!res || res.ok === false) {
      toast.push(t('common.error'), 'err');
      setStarting(false);
    }
    setTimeout(() => setStarting(false), 2500);
  };

  return (
    <div className="lobby-panel glass">
      <div className="lp-head">
        <span className="lp-title">{pick(game.nameEn, game.nameAr)}</span>
        <button className="btn btn-ghost btn-xs" onClick={() => setGamePicker(true)}>
          {t('common.edit')}
        </button>
      </div>
      <div className="lp-game" style={{ ['--accent' as any]: game.accent }}>
        <GameIcon icon={game.icon} accent={game.accent} size={46} />
        <div className="lp-game-info">
          <p className="lp-desc">{pick(game.descEn, game.descAr)}</p>
          <div className="lp-tags">
            <span className={`pill pill-engine ${game.engine === '3d' ? 'e3d' : 'e2d'}`}>{game.engine === '3d' ? '3D' : '2D'}</span>
            {game.unique && <span className="pill pill-unique">{t('landing.unique')}</span>}
            <span className="pill">{teamsOn ? t('lobby.teams') : t('lobby.ffa')}</span>
          </div>
        </div>
      </div>

      <div className="lp-quiz">
        <div>
          <span className="lp-label">{t('lobby.quiz')}</span>
          <strong>{meta.quizTitle}</strong>
          <span className="muted small"> · {t('lobby.quizQuestions', { n: meta.totalQuestions })}</span>
        </div>
        <button className="btn btn-ghost btn-xs" onClick={() => setQuizPicker(true)}>
          {t('lobby.switchQuiz')}
        </button>
      </div>
      {meta.totalQuestions === 0 && !infiniteEnergy && <div className="form-warn">{t('lobby.noQuestions')}</div>}

      <div className="lp-settings">
        {game.teams === 'optional' && (
          <div className="lp-set-row">
            <span>{t('lobby.format')}</span>
            <div className="seg sm">
              <button className={teamsOn ? 'active' : ''} onClick={() => void rt.hostEmit('host:setSettings', { settings: { teams: true } })}>
                {t('lobby.teams')}
              </button>
              <button className={!teamsOn ? 'active' : ''} onClick={() => void rt.hostEmit('host:setSettings', { settings: { teams: false } })}>
                {t('lobby.ffa')}
              </button>
            </div>
          </div>
        )}
        <div className="lp-set-row">
          <span>{t('lobby.infiniteEnergy')}</span>
          <div className="seg sm">
            <button className={infiniteEnergy ? 'active' : ''} onClick={() => void rt.hostEmit('host:setSettings', { settings: { infiniteEnergy: true } })}>
              {t('common.on')}
            </button>
            <button className={!infiniteEnergy ? 'active' : ''} onClick={() => void rt.hostEmit('host:setSettings', { settings: { infiniteEnergy: false } })}>
              {t('common.off')}
            </button>
          </div>
        </div>
        {showTarget && (
          <div className="lp-set-row">
            <span>{t('lobby.target')}</span>
            <div className="num-step sm">
              <button onClick={() => setTarget(meta.settings.target - (meta.settings.target > 10 ? 5 : 1))}>−</button>
              <input type="number" value={meta.settings.target} min={1} max={500} onChange={(e) => setTarget(Number(e.target.value) || 1)} />
              <button onClick={() => setTarget(meta.settings.target + (meta.settings.target >= 10 ? 5 : 1))}>+</button>
            </div>
          </div>
        )}
        <div className="lp-set-row">
          <span>{t('lobby.duration')}</span>
          <div className="num-step sm">
            <button onClick={() => setMins(Math.round(meta.settings.durationSec / 60) - 1)}>−</button>
            <input type="number" value={Math.max(1, Math.round(meta.settings.durationSec / 60))} min={1} max={15} onChange={(e) => setMins(Number(e.target.value) || 1)} />
            <button onClick={() => setMins(Math.round(meta.settings.durationSec / 60) + 1)}>+</button>
          </div>
        </div>
      </div>

      <div className="lp-players-head">
        <span className="lp-label">{t('lobby.players', { n: meta.players.length })}</span>
        {teamsOn && (
          <button className="btn btn-ghost btn-xs" onClick={() => void rt.hostEmit('host:shuffleTeams', {})}>
            ⇄ {t('lobby.shuffle')}
          </button>
        )}
      </div>
      <div className="lp-players">
        {meta.players.length === 0 && <p className="muted small">{t('lobby.tapStart')}</p>}
        {meta.players.map((p) => {
          const tc = teamsOn && (p.team === 0 || p.team === 1) ? TEAMS[p.team] : null;
          return (
            <div key={p.id} className={cx('lp-player', !p.connected && 'offline')}>
              <span className="lp-av">
                <CharacterAvatar skin={p.skin} teamColor={tc} size={34} />
              </span>
              <span className="lp-pname">
                {p.name}
                {p.id === ui.pid && <em className="fc-you">{t('common.you')}</em>}
                {p.isBot && <span className="pill tiny">BOT</span>}
              </span>
              {teamsOn && (
                <button
                  className="team-pill"
                  style={{ borderColor: tc || undefined, color: tc || undefined }}
                  onClick={() => void rt.hostEmit('host:setTeam', { pid: p.id, team: p.team === 0 ? 1 : 0 })}
                  title={t('lobby.teams')}
                >
                  {teamName(p.team === 1 ? 1 : 0, t)}
                </button>
              )}
              <button className="icon-btn sm" title={t('lobby.spectate')} onClick={() => rt.setSpectate(p.id)}>
                <Ico name="eye" size={15} />
              </button>
              {!p.host && (
                <button className="icon-btn sm danger" title={t('lobby.kick')} onClick={() => void rt.hostEmit('host:kick', { pid: p.id })}>
                  ✕
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="lp-bots">
        <span className="lp-label">{t('lobby.addBot')}</span>
        <div className="bot-row">
          {[
            { lv: 0, label: t('lobby.botEasy') },
            { lv: 1, label: t('lobby.botNormal') },
            { lv: 2, label: t('lobby.botHard') },
          ].map((b) => (
            <button key={b.lv} className="bt" onClick={() => addBot(b.lv)}>
              <Ico name="bot" size={15} /> {b.label}
            </button>
          ))}
        </div>
        <span className="tiny muted">{botCount > 0 ? t('lobby.botCount', { n: botCount }) : t('lobby.addBot')} · {t('lobby.startHint')}</span>
      </div>

      {ui.pid ? (
        <>
          <div className="lp-as">{t('lobby.playingAs', { name: meta.players.find((p) => p.id === ui.pid)?.name || '' })}</div>
          <button className="btn btn-outline btn-block" onClick={() => void rt.hostEmit('host:leaveAsPlayer', {})}>
            <Ico name="eye" size={17} /> {t('lobby.leaveAsPlayer')}
          </button>
        </>
      ) : (
        <button className="btn btn-outline btn-block" onClick={() => void rt.hostEmit('host:joinAsPlayer', {})}>
          <Ico name="users" size={17} /> {t('lobby.joinAsPlayer')}
        </button>
      )}

      <button className="btn btn-primary btn-lg btn-block start-btn" onClick={start} disabled={starting}>
        {starting ? <Spinner size={18} /> : '▶'} {t('lobby.start')}
      </button>
      {humanCount === 0 && botCount === 0 && <p className="tiny muted center-text">{t('lobby.startHint')}</p>}

      <GamePickerModal
        open={gamePicker}
        onClose={() => setGamePicker(false)}
        currentId={meta.gameId}
        t={t}
        pick={pick}
        onPick={(id) => {
          setGamePicker(false);
          void rt.hostEmit('host:setGame', { gameId: id });
        }}
      />
      <QuizPickerModal
        open={quizPicker}
        onClose={() => setQuizPicker(false)}
        currentId={meta.quizId}
        t={t}
        onPick={(id) => {
          setQuizPicker(false);
          void rt.hostEmit('host:setQuiz', { quizId: id });
        }}
      />
    </div>
  );
}

// ─── main Room component ───────────────────────────────────────────────────

export default function Room() {
  const { code = '' } = useParams();
  const upper = code.toUpperCase();
  const { user, loading: authLoading } = useAuth();
  const { t, lang, pick } = useI18n();
  const nav = useNavigate();
  const loc = useLocation() as { state?: { name?: string; skin?: string } | null };
  const toast = useToast();

  const rtRef = useRef<RoomClient | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const host3dRef = useRef<HTMLDivElement | null>(null);
  const [ui, setUi] = useState<UiState | null>(null);
  const [ready, setReady] = useState(false);

  const [soundOn, setSoundOn] = useState(sfx.enabled);
  const [touchUI, setTouchUI] = useState<boolean>(() => {
    try {
      return window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    } catch {
      return false;
    }
  });
  const [pauseOpen, setPauseOpen] = useState(false);
  const [qOpen, setQOpen] = useState(false);
  const [q, setQ] = useState<ClientQuestion | null>(null);
  const [qState, setQState] = useState<'idle' | 'answering' | 'feedback'>('idle');
  const [selected, setSelected] = useState<string | null>(null);
  const [fb, setFb] = useState<{ correct: boolean; answerText?: string; error?: string } | null>(null);
  const [cdLeft, setCdLeft] = useState(0);
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [pulseAnswer, setPulseAnswer] = useState(0);

  // ── create runtime ──
  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    let current: RoomClient | null = null;
    let unsub: (() => void) | null = null;

    const bind = (client: RoomClient) => {
      current = client;
      rtRef.current = client;
      setUi(client.getUi());
      unsub = client.subscribe(() => setUi(client.getUi()));
      client.attach(stageRef.current, canvasRef.current, host3dRef.current);
    };

    const playerOpts = () => {
      const stored = recallPlayer(upper);
      const st = loc.state;
      const name = (st?.name || stored?.name || '').trim();
      if (!name) return null;
      const skin = st?.skin || stored?.skin || 'omar';
      return { name: name.slice(0, 16), skin, key: playerKeyFor(upper) };
    };

    const start = async () => {
      setReady(false);
      if (user) {
        const client = new RoomClient({ code: upper, role: 'host' });
        bind(client);
        const ok = await client.connect();
        if (cancelled) return;
        if (!ok) {
          const fatal = client.getUi().fatal;
          if (fatal === 'forbidden') {
            unsub?.();
            client.disconnect();
            const po = playerOpts();
            if (!po) {
              nav(`/join/${upper}`, { replace: true });
              return;
            }
            const c2 = new RoomClient({ code: upper, role: 'player', player: po });
            bind(c2);
            await c2.connect();
          }
        }
      } else {
        const po = playerOpts();
        if (!po) {
          nav(`/join/${upper}`, { replace: true });
          return;
        }
        const client = new RoomClient({ code: upper, role: 'player', player: po });
        bind(client);
        await client.connect();
      }
      if (!cancelled) setReady(true);
    };
    void start();
    return () => {
      cancelled = true;
      unsub?.();
      if (current) current.disconnect();
      rtRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user?.id, upper]);

  // detect touch usage later
  useEffect(() => {
    const onT = () => setTouchUI(true);
    window.addEventListener('touchstart', onT, { passive: true, once: true });
    return () => window.removeEventListener('touchstart', onT);
  }, []);

  const meta = ui?.meta || null;
  const phase = meta?.phase || 'lobby';
  const rt = rtRef.current;

  // pause inputs while any modal is open
  useEffect(() => {
    const c = rtRef.current;
    if (c) c.setInputDisabled(qOpen || pauseOpen);
  }, [qOpen, pauseOpen, ready]);

  // close question panel when round ends / leaves playing
  useEffect(() => {
    if (phase !== 'playing' && qOpen) {
      setQOpen(false);
      setQState('idle');
      setQ(null);
    }
    if (phase === 'ended') setPauseOpen(false);
  }, [phase, qOpen]);

  // cooldown ticker while the question panel is open
  useEffect(() => {
    if (!qOpen) return;
    const id = window.setInterval(() => {
      const c = rtRef.current;
      setCdLeft(c ? c.answerCooldownLeft() : 0);
    }, 120);
    return () => window.clearInterval(id);
  }, [qOpen]);

  // pulse the answer button when super is not full (no answer button with infinite energy)
  useEffect(() => {
    if (phase !== 'playing' || meta?.settings.infiniteEnergy) return;
    const id = window.setInterval(() => setPulseAnswer((v) => v + 1), 3800);
    return () => window.clearInterval(id);
  }, [phase, meta?.settings.infiniteEnergy]);

  const toggleSound = () => {
    sfx.unlock();
    const v = !soundOn;
    setSoundOn(v);
    sfx.setEnabled(v);
    if (v) sfx.play('ui');
  };

  const copyCode = async () => {
    const ok = await copyText(upper);
    if (ok) {
      setCopied(true);
      sfx.play('ui');
      setTimeout(() => setCopied(false), 1600);
    }
  };

  const joinUrl = typeof window !== 'undefined' ? `${window.location.origin}/join/${upper}` : '';
  const copyLink = async () => {
    if (await copyText(joinUrl)) {
      setLinkCopied(true);
      sfx.play('ui');
      setTimeout(() => setLinkCopied(false), 1700);
    }
  };

  const openQuestion = useCallback(() => {
    const c = rtRef.current;
    if (!c) return;
    const u = c.getUi();
    if (!u.meta || u.meta.phase !== 'playing') return;
    if (u.meta.settings.infiniteEnergy) return; // infinite energy: no questions needed
    if (qOpen) return;
    if (!u.questions.length) {
      toast.push(t('hud.noQuiz'), 'info');
      return;
    }
    const left = c.answerCooldownLeft();
    if (left > 0) return;
    const nq = c.pickQuestion();
    if (!nq) return;
    setQ(nq);
    setSelected(null);
    setFb(null);
    setQState('idle');
    setQOpen(true);
    setCdLeft(c.answerCooldownLeft());
    sfx.unlock();
    sfx.play('ui');
  }, [qOpen, toast, t, pulseAnswer]);

  const closeQuestion = useCallback(() => {
    setQOpen(false);
    setQ(null);
    setFb(null);
    setQState('idle');
    setSelected(null);
    sfx.play('uiBack');
  }, []);

  const nextQuestion = useCallback(() => {
    const c = rtRef.current;
    if (!c) return;
    if (c.answerCooldownLeft() > 0) return;
    const nq = c.pickQuestion();
    if (!nq) return;
    setQ(nq);
    setSelected(null);
    setFb(null);
    setQState('idle');
    sfx.play('ui');
  }, []);

  const submitAnswer = useCallback(
    async (opt: string) => {
      const c = rtRef.current;
      if (!c || !q || qState !== 'idle') return;
      setSelected(opt);
      setQState('answering');
      sfx.play('ui');
      const res = await c.answer(q.id, opt);
      if (res.ok) {
        setFb({ correct: !!res.correct, answerText: res.answerText });
        sfx.play(res.correct ? 'qok' : 'qbad');
        if (res.correct) {
          const u = c.getUi();
          if (u.hud && u.hud.localSup >= 100) sfx.play('superReady');
        }
      } else {
        setFb({ correct: false, error: res.error });
        sfx.play('qbad');
      }
      setQState('feedback');
    },
    [q, qState],
  );

  const toggleQKey = useCallback(() => {
    if (qOpen) closeQuestion();
    else if (pauseOpen) setPauseOpen(false);
    else openQuestion();
  }, [qOpen, pauseOpen, closeQuestion, openQuestion]);

  const escKey = useCallback(() => {
    if (qOpen) closeQuestion();
    else if (pauseOpen) setPauseOpen(false);
    else if (phase === 'playing' || phase === 'lobby' || phase === 'countdown') setPauseOpen(true);
  }, [qOpen, pauseOpen, closeQuestion, phase]);

  // wire runtime keyboard callbacks every render
  useEffect(() => {
    const c = rtRef.current;
    if (!c) return;
    c.onQuestionKey = toggleQKey;
    c.onEscapeKey = escKey;
  });

  const leaveRoom = () => {
    rtRef.current?.leave();
    nav(isHostView ? '/app' : '/');
  };

  const isHostView = !!ui?.isHost;
  const hud = ui?.hud || null;
  const engine = meta?.game.engine || '2d';
  const playing = phase === 'playing';
  const inGame = phase === 'playing' || phase === 'countdown';
  const focus = ui?.spectate.focusId || null;
  const controlled = (phase === 'lobby' || phase === 'playing') && !!ui?.pid && focus === ui.pid && !qOpen && !pauseOpen && ready;
  const showControls = controlled || (phase === 'lobby' && controlled);
  const infiniteEnergy = !!meta?.settings.infiniteEnergy;
  const eliminatedHint = playing && !!ui?.pid && hud && !hud.localAlive && focus === ui.pid;
  const eliminationGame = meta ? ['royale', 'lava', 'fuse'].includes(meta.gameId) || meta.game.custom : false;
  const is3d = engine === '3d';
  const countdownN = hud?.countdownT ?? 0;
  const kickoff = playing && meta?.gameId === 'skyball' && hud?.mode?.freezeT > 0.05;
  const spectator = isHostView && meta && inGame && focus && focus !== ui?.pid ? hud?.focusName || '' : '';
  const hintText = infiniteEnergy
    ? is3d
      ? pick('WASD / arrows move · J attack · K dash · Space jump · E super (∞ energy)', 'WASD / الأسهم للحركة · J هجوم · K اندفاع · مسافة قفز · E قدرة (طاقة ∞)')
      : pick('WASD / arrows move · J attack · K / Space dash · E super (∞ energy)', 'WASD / الأسهم للحركة · J هجوم · K / مسافة اندفاع · E قدرة (طاقة ∞)')
    : is3d
      ? pick('WASD / arrows move · J attack · K dash · Space jump · E super · Q answer', 'WASD / الأسهم للحركة · J هجوم · K اندفاع · مسافة قفز · E قدرة · Q سؤال')
      : pick('WASD / arrows move · J attack · K / Space dash · E super · Q answer', 'WASD / الأسهم للحركة · J هجوم · K / مسافة اندفاع · E قدرة · Q سؤال');

  const soundToggleBtn = (
    <button className="hud-round-btn" onClick={toggleSound} title={t('common.sound')} aria-label={t('common.sound')}>
      <Ico name={soundOn ? 'sound' : 'mute'} size={18} />
    </button>
  );

  return (
    <div className={cx('room', `room-${phase}`, `engine-${engine}`, touchUI && 'touch')} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {/* stage */}
      <div
        className="stage"
        ref={stageRef}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button === 0 && controlled) {
            rtRef.current?.setMouseAttack(true);
            sfx.unlock();
          }
        }}
        onPointerUp={(e) => {
          if (e.pointerType === 'mouse') rtRef.current?.setMouseAttack(false);
        }}
        onPointerLeave={() => rtRef.current?.setMouseAttack(false)}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={canvasRef} className="stage-2d" style={{ display: engine === '2d' ? 'block' : 'none' }} />
        <div ref={host3dRef} className="stage-3d" style={{ display: engine === '3d' ? 'block' : 'none' }} />
      </div>

      {/* loading / fatal */}
      {(!ui || !ready || (!meta && ui.connecting)) && !ui?.fatal && (
        <div className="room-center">
          <div className="glass room-msg">
            <Logo />
            <Spinner size={26} />
            <p className="muted">{t('app.loading')}</p>
          </div>
        </div>
      )}
      {ui?.fatal && (
        <div className="room-center">
          <div className="glass room-msg">
            <Logo />
            <h2>{fatalTitle(ui.fatal, t)}</h2>
            <p className="muted">{fatalMessage(ui.fatal, t)}</p>
            <div className="row gap-sm wrap center">
              {ui.fatal === 'notfound' && (
                <Link to={`/join/${upper}`} className="btn btn-primary">
                  {t('nav.join')}
                </Link>
              )}
              {ui.fatal === 'removed' && (
                <Link to={user ? '/app' : '/join'} className="btn btn-primary">
                  {user ? t('nav.dashboard') : t('nav.join')}
                </Link>
              )}
              <Link to="/" className="btn btn-outline">
                {t('nav.home')}
              </Link>
              <button className="btn btn-ghost" onClick={() => window.location.reload()}>
                {t('common.tryAgain')}
              </button>
            </div>
          </div>
        </div>
      )}

      {meta && ui && ready && !ui.fatal && (
        <>
          {/* ── LOBBY overlay ── */}
          {phase === 'lobby' && (
            <div className="lobby-layer">
              <div className="lobby-top">
                <div className="lobby-top-left">
                  {isHostView ? (
                    <div className="invite-chip glass">
                      <div className="inv-qr">
                        <QrCanvas text={joinUrl} size={104} />
                      </div>
                      <div className="inv-main">
                        <span className="inv-label">{t('lobby.scanJoin')}</span>
                        <button type="button" className="inv-code" onClick={copyCode} title={t('lobby.copyCode')}>
                          <strong dir="ltr">{upper}</strong>
                          <span className="cc-copy">{copied ? <Ico name="check" size={14} /> : <Ico name="copy" size={14} />}</span>
                        </button>
                        <span className="inv-url" dir="ltr">{joinUrl.replace(/^https?:\/\//, '')}</span>
                        <button type="button" className="btn btn-outline btn-xs inv-copy-btn" onClick={copyLink}>
                          {linkCopied ? t('lobby.linkCopied') : t('lobby.joinLink')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button className="code-chip glass" onClick={copyCode} title={t('lobby.copyCode')}>
                      <span className="cc-label">{t('lobby.roomCode')}</span>
                      <strong className="cc-code" dir="ltr">{upper}</strong>
                      <span className="cc-copy">{copied ? <Ico name="check" size={16} /> : <Ico name="copy" size={16} />}</span>
                    </button>
                  )}
                  {isHostView && (
                    <div className="lobby-hint glass">
                      <Ico name="eye" size={16} />
                      <span>{t('lobby.walkHintHost')}</span>
                    </div>
                  )}
                </div>
                <div className="lobby-top-right">
                  {isHostView && (
                    <div className="seg glass sm">
                      <button className={ui.spectate.overview ? 'active' : ''} onClick={() => rtRef.current?.setOverview(true)}>
                        {t('hud.overview')}
                      </button>
                      <button
                        className={!ui.spectate.overview ? 'active' : ''}
                        onClick={() => {
                          const c = rtRef.current;
                          if (!c) return;
                          c.setOverview(false);
                        }}
                      >
                        {pick('Play view', 'عرض اللاعب')}
                      </button>
                    </div>
                  )}
                  {soundToggleBtn}
                  <button className="hud-round-btn" onClick={() => setPauseOpen(true)} aria-label={t('hud.menu')}>
                    <Ico name="menu" size={18} />
                  </button>
                </div>
              </div>

              {isHostView ? (
                <LobbyHostPanel rt={rtRef.current!} ui={ui} t={t} pick={pick} />
              ) : (
                <div className="lobby-player-card glass">
                  <div className="lpc-hero">
                    <CharacterAvatar skin={meta.players.find((p) => p.id === ui.pid)?.skin || 'omar'} size={64} animated />
                  </div>
                  <div className="lpc-main">
                    <strong>{meta.players.find((p) => p.id === ui.pid)?.name || ''}</strong>
                    <span className="muted small">
                      {pick(meta.game.nameEn, meta.game.nameAr)} · {meta.quizTitle}
                    </span>
                    <span className="tiny muted">{t('lobby.controlsHint')}</span>
                  </div>
                  <div className="lpc-wait">
                    <Spinner size={16} />
                    <span>{t('lobby.tapStart')}</span>
                  </div>
                </div>
              )}

              {showControls && (
                <>
                  {touchUI && <Joystick rt={rtRef.current!} />}
                  {touchUI && <GameActions rt={rtRef.current!} meta={meta} hud={hud} touch />}
                  {!touchUI && <div className="key-hint glass">{hintText}</div>}
                </>
              )}
            </div>
          )}

          {/* ── IN-GAME HUD (countdown + playing) ── */}
          {inGame && hud && (
            <>
              <div className="hud-top-left">
                <Objective meta={meta} hud={hud} t={t} pick={pick} />
                <FocusCard hud={hud} meta={meta} t={t} />
              </div>

              <div className="hud-top-right">
                {playing && !infiniteEnergy && (
                  <button
                    key={pulseAnswer}
                    className={cx('answer-btn glass', qOpen && 'open', hud.localSup >= 100 && 'super-ready')}
                    onClick={() => (qOpen ? closeQuestion() : openQuestion())}
                    title={t('hud.answer')}
                  >
                    <span className="ans-q">?</span>
                    <span className="ans-label">{t('hud.answer')}</span>
                    {cdLeft > 0 && <span className="ans-cool" />}
                    {meta.totalQuestions === 0 && <span className="ans-none">0</span>}
                  </button>
                )}
                {playing && infiniteEnergy && (
                  <div className="energy-chip glass" title={t('host.infiniteEnergyHint')}>
                    <span className="ec-inf">∞</span>
                    <span className="ans-label">{t('hud.infiniteEnergy')}</span>
                  </div>
                )}
                {soundToggleBtn}
                <button className="hud-round-btn" onClick={() => setPauseOpen(true)} aria-label={t('hud.menu')}>
                  <Ico name="menu" size={18} />
                </button>
              </div>

              {isHostView && <HostBar rt={rtRef.current!} ui={ui} t={t} />}

              {playing && controlled && (
                <>
                  {touchUI && <Joystick rt={rtRef.current!} />}
                  <GameActions rt={rtRef.current!} meta={meta} hud={hud} touch={touchUI} />
                  {!touchUI && <div className="key-hint glass">{hintText}</div>}
                </>
              )}

              {playing && spectator && isHostView && (
                <div className="watch-tag glass">
                  <Ico name="eye" size={15} /> {t('hud.spectating', { name: spectator })}
                </div>
              )}

              {eliminatedHint && focus === ui.pid && (
                <div className="down-banner glass">
                  <strong>{eliminationGame ? t('hud.eliminated') : t('hud.respawning')}</strong>
                </div>
              )}

              {phase === 'countdown' && (
                <div className="countdown-layer">
                  <div className="cd-card glass">
                    <span className="eyebrow">{t('countdown.ready')}</span>
                    <div className="cd-num">{countdownN > 3 ? 3 : Math.max(1, Math.ceil(countdownN))}</div>
                    <h2>{pick(meta.game.nameEn, meta.game.nameAr)}</h2>
                    <p className="cd-obj">{objectiveText(meta, t, lang)}</p>
                    <p className="muted small">{touchUI ? t('lobby.controlsHint') : t('hud.controlsHintDesktop')}</p>
                  </div>
                </div>
              )}

              {kickoff && (
                <div className="kickoff-tag glass">
                  {t('hud.kickoff', { n: Math.ceil(hud.mode.freezeT) })}
                </div>
              )}
            </>
          )}

          {/* ── ENDED overlay (results) ── */}
          {phase === 'ended' && <ResultsOverlay rt={rtRef.current!} ui={ui} t={t} pick={pick} isHostView={isHostView} />}

          {/* ── QUESTION modal ── */}
          {qOpen && q && (
            <div className="q-layer" role="dialog" aria-modal="true">
              <div className="q-card glass">
                <div className="q-head">
                  <span className="q-badge">{t('hud.question')}</span>
                  <button className="icon-btn" onClick={closeQuestion} aria-label={t('hud.skip')}>
                    ✕
                  </button>
                </div>
                <p className="q-prompt" dir="auto">{q.prompt}</p>
                <div className="q-options">
                  {q.options.map((opt, i) => {
                    const isSel = selected === opt;
                    const isRight = qState === 'feedback' && fb && fb.answerText === opt;
                    const isWrongSel = qState === 'feedback' && fb && isSel && !fb.correct;
                    return (
                      <button
                        key={i}
                        className={cx('q-opt', isSel && qState === 'answering' && 'chosen', isRight && 'right', isWrongSel && 'wrong')}
                        disabled={qState !== 'idle'}
                        onClick={() => void submitAnswer(opt)}
                        dir="auto"
                      >
                        <span className="q-key">{['A', 'B', 'C', 'D'][i] || i + 1}</span>
                        <span className="q-opt-text">{opt}</span>
                        {isRight && <span className="q-mark">✓</span>}
                        {isWrongSel && <span className="q-mark">✕</span>}
                      </button>
                    );
                  })}
                </div>
                {qState === 'feedback' && fb && (
                  <div className={cx('q-feedback', fb.correct ? 'ok' : 'bad')}>
                    {fb.error ? (
                      <span>{fb.error === 'eliminated' ? t('hud.eliminated') : fb.error === 'cooldown' ? pick('Slow down — try again in a moment.', 'تمهل قليلاً — حاول بعد لحظات.') : t('common.error')}</span>
                    ) : fb.correct ? (
                      <strong>{t('hud.correct')}</strong>
                    ) : (
                      <>
                        <strong>{t('hud.wrong')}</strong>
                        {fb.answerText && <span className="q-correct-ans">{t('hud.correctAnswer', { a: fb.answerText })}</span>}
                      </>
                    )}
                  </div>
                )}
                <div className="q-foot">
                  <button className="btn btn-ghost" onClick={closeQuestion}>
                    {t('hud.skip')}
                  </button>
                  {qState === 'feedback' && (
                    <button className="btn btn-primary" onClick={nextQuestion} disabled={cdLeft > 0 || fb?.error === 'eliminated'}>
                      {t('hud.next')} {cdLeft > 0 ? `(${Math.ceil(cdLeft / 1000)}s)` : '→'}
                    </button>
                  )}
                </div>
                <p className="tiny muted center-text">{pick('The game keeps running — you are standing still while answering.', 'اللعبة مستمرة — شخصيتك ثابتة أثناء الإجابة.')}</p>
              </div>
            </div>
          )}

          {/* ── PAUSE / menu modal ── */}
          {pauseOpen && (
            <div className="q-layer" role="dialog" aria-modal="true">
              <div className="pause-card glass">
                <div className="q-head">
                  <h3>{t('hud.menu')}</h3>
                  <button className="icon-btn" onClick={() => setPauseOpen(false)} aria-label={t('common.close')}>
                    ✕
                  </button>
                </div>
                <div className="pause-info">
                  <strong>{pick(meta.game.nameEn, meta.game.nameAr)}</strong>
                  <span className="muted small">{meta.quizTitle}</span>
                  {phase === 'playing' && <p className="pause-obj">{objectiveText(meta, t, lang)}</p>}
                </div>
                <div className="pause-controls">
                  <h4>{t('hud.controlsTitle')}</h4>
                  <ul>
                    <li><kbd>{pick('Drag', 'اسحب')}</kbd> {t('hud.controlsMove')}</li>
                    <li><kbd>J</kbd> / {pick('tap Attack', 'زر الهجوم')} — {t('hud.controlsAtk')}</li>
                    <li><kbd>K</kbd> / <kbd>Shift</kbd> — {t('hud.controlsDash')}</li>
                    {is3d && <li><kbd>Space</kbd> — {t('hud.controlsJump')}</li>}
                    <li><kbd>E</kbd> — {t('hud.controlsSuper')}</li>
                    <li><kbd>Q</kbd> — {t('hud.controlsAnswer')}</li>
                  </ul>
                  <p className="tiny muted">{touchUI ? t('hud.controlsHintTouch') : t('hud.controlsHintDesktop')}</p>
                </div>
                {isHostView && (
                  <div className="pause-host">
                    <div className="pause-bots">
                      <span className="tiny muted">{t('lobby.addBot')}</span>
                      <div className="bot-row">
                        {[
                          { lv: 0, label: t('lobby.botEasy') },
                          { lv: 1, label: t('lobby.botNormal') },
                          { lv: 2, label: t('lobby.botHard') },
                        ].map((b) => (
                          <button key={b.lv} className="bt" onClick={() => void rtRef.current?.hostEmit('host:addBot', { level: b.lv })}>
                            <Ico name="bot" size={14} /> {b.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <button
                      className="btn btn-outline btn-block"
                      onClick={async () => {
                        if (!window.confirm(t('hud.endConfirm'))) return;
                        await rtRef.current?.hostEmit('host:end', {});
                        setPauseOpen(false);
                      }}
                    >
                      {t('hud.endGame')}
                    </button>
                    <button
                      className="btn btn-outline btn-block"
                      onClick={() => {
                        const c = rtRef.current;
                        if (!c) return;
                        setPauseOpen(false);
                        c.setOverview(true);
                        if (phase !== 'lobby') {
                          toast.push(t('hud.overview'), 'info');
                        }
                      }}
                    >
                      {t('hud.overview')}
                    </button>
                  </div>
                )}
                <div className="pause-actions">
                  <button className="btn btn-ghost" onClick={toggleSound}>
                    <Ico name={soundOn ? 'sound' : 'mute'} size={16} /> {t('common.sound')}: {soundOn ? t('common.on') : t('common.off')}
                  </button>
                  <button className="btn btn-danger-ghost" onClick={leaveRoom}>
                    <Ico name="door" size={16} /> {isHostView ? t('lobby.leave') : t('lobby.leave')}
                  </button>
                </div>
                <button className="btn btn-primary btn-block" onClick={() => setPauseOpen(false)}>
                  {pick('Resume', 'متابعة')}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ─── action cluster (attack / dash / jump / super) ─────────────────────────

function GameActions({ rt, meta, hud, touch }: { rt: RoomClient; meta: RoomMeta; hud: HudView | null; touch: boolean }) {
  const { t } = useI18n();
  const sup = hud?.focusIsLocal ? hud.localSup : 0;
  const is3d = meta.game.engine === '3d';
  const supReady = sup >= 100;
  return (
    <div className={cx('actions', touch ? 'actions-touch' : 'actions-desktop')}>
      <div className="act-side">
        <ActionButton
          label={t('hud.jump')}
          icon="up"
          size="sm"
          hint={is3d ? 'Space' : undefined}
          variant="jump"
          onDown={() => rt.pressJump()}
          disabled={false}
          hidden={!is3d}
        />
        <ActionButton label={t('hud.dash')} icon="dash" size="md" hint="K" variant="dash" onDown={() => rt.setButton('dash', true)} onUp={() => rt.setButton('dash', false)} />
      </div>
      <div className="act-main">
        <ActionButton label={t('hud.attack')} icon="attack" size="lg" hint="J" variant="attack" onDown={() => rt.setButton('atk', true)} onUp={() => rt.setButton('atk', false)} />
      </div>
      <div className="act-side">
        <ActionButton
          label={supReady ? t('hud.superReady') : t('hud.super')}
          icon="star"
          size="md"
          hint="E"
          variant="super"
          fill={sup}
          ready={supReady}
          onDown={() => rt.setButton('sup', true)}
          onUp={() => rt.setButton('sup', false)}
        />
      </div>
    </div>
  );
}

// ─── results overlay ───────────────────────────────────────────────────────

function ResultsOverlay({ rt, ui, t, pick, isHostView }: { rt: RoomClient; ui: UiState; t: (k: string, v?: any) => string; pick: (en: string, ar: string) => string; isHostView: boolean }) {
  const meta = ui.meta!;
  const res = meta.results;
  const nav = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  if (!res) return null;
  const rows = res.standings;
  const top3 = rows.slice(0, 3);
  const teamsOn = res.teams !== null;
  const winnerRow = rows.find((r) => r.winner);
  const teamTotals = res.teams;
  const mvp = rows.find((r) => r.id === res.mvpId);
  const mine = ui.pid ? rows.find((r) => r.id === ui.pid) : null;
  const reasonKey = `results.reason_${res.reason || 'done'}`;
  const reasonText = t(reasonKey) === reasonKey ? t('results.reason_done') : t(reasonKey);

  const act = async (ev: string) => {
    setBusy(ev);
    const r = await rt.hostEmit(ev, {});
    if (!r || r.ok === false) setBusy(null);
  };

  const leave = () => {
    rt.leave();
    nav(isHostView ? '/app' : '/');
  };

  let banner: React.ReactNode;
  if (teamsOn && res.winnerTeam !== null && res.winnerTeam !== undefined && teamTotals) {
    const wt = res.winnerTeam;
    banner = (
      <div className={cx('res-winner', `t${wt}`)}>
        <div className="rw-crown"><Ico name="crown" size={28} /></div>
        <h2>{t('results.teamWins', { team: teamName(wt, t) })}</h2>
        <div className="rw-score">
          <span className="t0">{teamName(0, t)} <b>{roundScore(teamTotals[0])}</b></span>
          <em>–</em>
          <span className="t1"><b>{roundScore(teamTotals[1])}</b> {teamName(1, t)}</span>
        </div>
        <p className="muted small">{reasonText}</p>
      </div>
    );
  } else if (winnerRow) {
    banner = (
      <div className={cx('res-winner', `t${winnerRow.team === 1 ? 1 : 0}`)}>
        <div className="rw-crown"><Ico name="crown" size={28} /></div>
        <div className="rw-hero">
          <CharacterAvatar skin={winnerRow.skin} size={84} animated />
        </div>
        <h2>{winnerRow.name}</h2>
        <p className="muted small">
          {reasonText} · {roundScore(winnerRow.score)} {pick('pts', 'نقطة')}
        </p>
      </div>
    );
  } else {
    banner = (
      <div className="res-winner draw">
        <h2>{t('results.draw')}</h2>
        <p className="muted small">{reasonText}</p>
      </div>
    );
  }

  return (
    <div className="results-layer">
      <div className="results-card glass">
        <div className="res-head">
          <div>
            <span className="eyebrow">{pick(meta.game.nameEn, meta.game.nameAr)} · {meta.quizTitle}</span>
            <h1>{t('results.title')}</h1>
          </div>
          <div className="res-champs">
            {mvp && (
              <span className="champ-pill">
                <Ico name="star" size={15} /> {t('results.mvp')}: <strong>{mvp.name}</strong>
              </span>
            )}
          </div>
        </div>

        {banner}

        <div className="podium">
          {[1, 0, 2].map((slot) => {
            const row = top3[slot];
            if (!row) return <div key={slot} className="pod pod-empty" />;
            return (
              <div key={row.id} className={cx('pod', `pod-${row.rank}`, row.winner && 'winner')}>
                <span className="pod-rank">{row.rank}</span>
                <div className="pod-av">
                  <CharacterAvatar skin={row.skin} size={row.rank === 1 ? 72 : 58} animated={row.rank === 1} />
                </div>
                <strong className="pod-name">{row.name}</strong>
                <span className="pod-score">{roundScore(row.score)}</span>
                {teamsOn && <span className="pod-sub">{teamName(row.team === 1 ? 1 : 0, t)}</span>}
                <div className="pod-base" />
              </div>
            );
          })}
        </div>

        <div className="res-table-wrap">
          <table className="table res-table">
            <thead>
              <tr>
                <th>#</th>
                <th>{t('results.player')}</th>
                <th>{t('results.score')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                return (
                  <tr key={r.id} className={cx(r.winner && 'row-winner', r.id === ui.pid && 'row-me')}>
                    <td>{r.rank}</td>
                    <td>
                      <span className="rt-av"><CharacterAvatar skin={r.skin} size={26} /></span>
                      {r.name}
                      {r.isBot && <span className="pill tiny">BOT</span>}
                      {r.id === ui.pid && <em className="fc-you">{t('common.you')}</em>}
                      {teamsOn && <span className={cx('rt-team', `t${r.team === 1 ? 1 : 0}`)}>{teamName(r.team === 1 ? 1 : 0, t)}</span>}
                    </td>
                    <td><strong>{roundScore(r.score)}</strong></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="res-actions">
          {isHostView ? (
            <>
              <button className="btn btn-primary btn-lg" onClick={() => act('host:rematch')} disabled={!!busy}>
                {busy === 'host:rematch' ? <Spinner size={18} /> : '↻'} {t('results.playAgain')}
              </button>
              <button className="btn btn-outline btn-lg" onClick={() => act('host:backToLobby')} disabled={!!busy}>
                {t('results.backToLobby')}
              </button>
              <button className="btn btn-ghost" onClick={leave}>
                {t('results.leave')}
              </button>
            </>
          ) : (
            <>
              <span className="muted">{t('results.waitHost')}</span>
              <button className="btn btn-outline" onClick={leave}>
                {t('results.leave')}
              </button>
            </>
          )}
        </div>
        {mine && !isHostView && (
          <p className="tiny muted center-text">
            {mine.winner ? pick('You won this round! 🎉', 'لقد فزت بهذه الجولة! 🎉') : pick('Nice try — jump back in for the next round!', 'محاولة جيدة — عد للجولة القادمة!')}
          </p>
        )}
      </div>
    </div>
  );
}

// ─── error text helpers ────────────────────────────────────────────────────

function fatalTitle(code: string, t: (k: string) => string): string {
  switch (code) {
    case 'notfound':
      return t('common.error');
    case 'forbidden':
      return t('room.invalid');
    case 'removed':
      return t('room.removed');
    case 'closed':
      return t('room.closed');
    case 'replaced':
      return t('room.replaced');
    case 'full':
      return t('join.errFull');
    case 'ended':
      return t('join.errEnded');
    case 'network':
      return t('svc.unavailable');
    default:
      return t('common.error');
  }
}

function fatalMessage(code: string, t: (k: string) => string): string {
  switch (code) {
    case 'notfound':
      return t('join.errNotFound');
    case 'forbidden':
      return t('join.tip');
    case 'full':
      return t('join.errFull');
    case 'ended':
      return t('join.errEnded');
    default:
      return t('common.tryAgain');
  }
}
