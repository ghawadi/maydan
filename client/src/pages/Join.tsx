import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { SKINS, getSkin } from '../../../shared/characters';
import type { Lang } from '../../../shared/types';
import { CharacterAvatar, GameIcon, Logo, Spinner, ThemeToggle } from '../components/ui';
import { QrScanner } from '../components/Qr';
import { cx, playerKeyFor, recallPlayer, rememberPlayer } from '../lib/utils';
import { sfx } from '../lib/sfx';

interface RoomInfo {
  code: string;
  hostName: string;
  phase: string;
  game: { id: string; nameEn: string; nameAr: string; engine: string; icon: string; accent: string; theme: string };
  quizTitle: string;
  questionCount: number;
  playerCount: number;
  teamsOn: boolean;
}

export default function Join() {
  const { code: codeParam } = useParams();
  const nav = useNavigate();
  const { t, lang, toggleLang, pick } = useI18n();
  const [code, setCode] = useState((codeParam || '').toUpperCase());
  const [name, setName] = useState('');
  const [skin, setSkin] = useState(SKINS[0].id);
  const [info, setInfo] = useState<RoomInfo | null>(null);
  const [infoLoading, setInfoLoading] = useState(false);
  const [infoErr, setInfoErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [touched, setTouched] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);

  const normCode = useMemo(() => code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5), [code]);

  useEffect(() => {
    if (codeParam) setCode(codeParam.toUpperCase());
  }, [codeParam]);

  // preload saved identity for this code
  useEffect(() => {
    if (normCode.length !== 5) return;
    const saved = recallPlayer(normCode);
    if (saved) {
      if (!touched) setName(saved.name);
      setSkin(saved.skin);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normCode]);

  useEffect(() => {
    if (normCode.length !== 5) {
      setInfo(null);
      setInfoErr('');
      return;
    }
    let alive = true;
    setInfoLoading(true);
    setInfoErr('');
    const timer = setTimeout(() => {
      api<{ room: RoomInfo }>(`/rooms/${normCode}`)
        .then((r) => {
          if (!alive) return;
          setInfo(r.room);
        })
        .catch(() => {
          if (!alive) return;
          setInfo(null);
          setInfoErr(t('join.errNotFound'));
        })
        .finally(() => {
          if (alive) setInfoLoading(false);
        });
    }, 180);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [normCode, t]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    sfx.unlock();
    setError('');
    if (normCode.length !== 5) {
      setError(t('join.errCode'));
      return;
    }
    const nm = name.trim().slice(0, 16);
    if (!nm) {
      setError(t('join.errName'));
      return;
    }
    if (infoErr || (info && !infoLoading && info.code !== normCode)) {
      setError(t('join.errNotFound'));
      return;
    }
    if (info && info.phase === 'ended') {
      setError(t('join.errEnded'));
      return;
    }
    rememberPlayer(normCode, { name: nm, skin });
    playerKeyFor(normCode);
    sfx.play('join');
    nav(`/room/${normCode}`, { state: { name: nm, skin } });
  };

  return (
    <div className="join-page">
      <div className="auth-bg" aria-hidden="true">
        <span className="blob b1" />
        <span className="blob b2" />
      </div>
      <header className="join-nav">
        <Link to="/" className="brand-link">
          <Logo />
        </Link>
        <div className="row gap-sm">
          <ThemeToggle />
          <button className="lang-btn" onClick={toggleLang}>
            {lang === 'en' ? 'العربية' : 'English'}
          </button>
          <Link to="/login" className="btn btn-ghost btn-sm">
            {t('common.login')}
          </Link>
        </div>
      </header>

      <main className="join-main">
        <div className="join-card">
          <h1>{t('join.title')}</h1>
          <p className="muted">{t('join.sub')}</p>

          <form onSubmit={submit} className="stack-lg">
            <div className="field">
              <div className="field-head">
                <span>{t('join.code')}</span>
                <button type="button" className="btn btn-outline btn-xs scan-btn" onClick={() => setScanOpen(true)}>
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M3 12h18" />
                  </svg>
                  {t('join.scanBtn')}
                </button>
              </div>
              <input
                className="code-input"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.toUpperCase().replace(/[^a-zA-Z0-9]/g, '').slice(0, 5));
                  setError('');
                }}
                placeholder={t('join.codePlaceholder')}
                maxLength={5}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                dir="ltr"
                onBlur={() => normCode.length === 5 && undefined}
              />
            </div>

            {normCode.length === 5 && (
              <div className="room-info-card">
                {infoLoading ? (
                  <span className="muted small row gap-sm">
                    <Spinner size={16} /> {t('app.loading')}
                  </span>
                ) : info && info.code === normCode ? (
                  <>
                    <GameIcon icon={info.game.icon} accent={info.game.accent} size={44} />
                    <div className="ri-main">
                      <strong>{pick(info.game.nameEn, info.game.nameAr)}</strong>
                      <span className="muted small">
                        {t('join.roomInfo', { host: info.hostName })} · {t('join.roomQuiz', { quiz: info.quizTitle })}
                      </span>
                      <span className="small ri-count">
                        <span className={`pill ${info.phase === 'lobby' ? 'pill-mint' : info.phase === 'ended' ? 'pill-coral' : 'pill-sky'}`}>
                          {info.phase === 'lobby' ? t('lobby.waiting') : info.phase === 'ended' ? t('room.endedTitle') : info.phase === 'playing' ? t('lobby.playingAs', { name: pick(info.game.nameEn, info.game.nameAr) }) : '…'}
                        </span>
                        {t('join.roomCount', { n: info.playerCount })}
                      </span>
                    </div>
                  </>
                ) : infoErr ? (
                  <span className="form-error inline-err">{infoErr}</span>
                ) : null}
              </div>
            )}

            <label className="field">
              <span>{t('join.name')}</span>
              <input
                value={name}
                onChange={(e) => {
                  setName(e.target.value.slice(0, 16));
                  setTouched(true);
                }}
                placeholder={t('join.namePlaceholder')}
                maxLength={16}
                autoComplete="off"
              />
            </label>

            <div className="field">
              <span>{t('join.hero')}</span>
              <div className="skin-grid" role="radiogroup" aria-label={t('join.hero')}>
                {SKINS.map((s) => (
                  <button
                    type="button"
                    key={s.id}
                    role="radio"
                    aria-checked={skin === s.id}
                    className={cx('skin-pick', skin === s.id && 'selected')}
                    onClick={() => {
                      setSkin(s.id);
                      sfx.play('ui');
                    }}
                  >
                    <CharacterAvatar skin={s.id} size={68} animated={skin === s.id} />
                    <span>{lang === 'ar' ? s.nameAr : s.nameEn}</span>
                  </button>
                ))}
              </div>
              <p className="tiny muted center-text">{getSkin(skin)[lang === 'ar' ? 'nameAr' : 'nameEn']} · {t('join.tip')}</p>
            </div>

            {error && <div className="form-error">{error}</div>}
            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
              {busy ? <Spinner size={18} /> : null} {t('join.btn')}
            </button>
          </form>
        </div>
      </main>
      <QrScanner
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onCode={(c) => {
          setScanOpen(false);
          setCode(c);
          setError('');
          sfx.play('join');
        }}
      />
    </div>
  );
}
