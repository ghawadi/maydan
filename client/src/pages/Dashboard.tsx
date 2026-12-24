import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errCode } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { fmtDate, fmtDuration } from '../lib/utils';
import { Spinner } from '../components/ui';
import type { GameRecord } from '../../../shared/types';
import { sfx } from '../lib/sfx';

interface Stats {
  quizzes: number;
  questions: number;
  customGames: number;
  gamesHosted: number;
  playersTaught: number;
  playSeconds: number;
}

export default function Dashboard() {
  const { t, lang, pick } = useI18n();
  const { user, demo } = useAuth();
  const [stats, setStats] = useState<Stats | null>(null);
  const [recent, setRecent] = useState<GameRecord[]>([]);
  const [busyDemo, setBusyDemo] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    api<{ stats: Stats; recent: GameRecord[] }>('/stats')
      .then((r) => {
        if (!alive) return;
        setStats(r.stats);
        setRecent(r.recent);
      })
      .catch((e) => {
        if (alive) setErr(errCode(e) === 'network' ? t('common.networkError') : t('common.error'));
      });
    return () => {
      alive = false;
    };
  }, [t]);

  const tryDemo = async () => {
    sfx.unlock();
    sfx.play('ui');
    setBusyDemo(true);
    try {
      await demo();
      // if we were already on demo, just refresh stats
      const r = await api<{ stats: Stats; recent: GameRecord[] }>('/stats');
      setStats(r.stats);
      setRecent(r.recent);
    } catch {
      setErr(t('common.networkError'));
    } finally {
      setBusyDemo(false);
    }
  };

  const cards = [
    { key: 'qHost', title: t('dash.qHost'), desc: t('dash.qHostDesc'), accent: '#2BE3A4', icon: 'play', to: '/host' },
    { key: 'qNewQuiz', title: t('dash.qNewQuiz'), desc: t('dash.qNewQuizDesc'), accent: '#4DC3FF', icon: 'quiz', to: '/app/quizzes?new=1' },
    { key: 'qCustom', title: t('dash.qCustom'), desc: t('dash.qCustomDesc'), accent: '#FFC857', icon: 'code', to: '/app/custom/new' },
  ];

  return (
    <div className="page-stack">
      <header className="page-head">
        <div>
          <h1>{t('dash.hi', { name: (user?.name || '').split(' ')[0] })}</h1>
          <p className="muted">{t('dash.sub')}</p>
        </div>
        <div className="page-head-actions">
          <Link to="/host" className="btn btn-primary">
            {t('nav.host')}
          </Link>
        </div>
      </header>

      {err && <div className="form-error">{err}</div>}

      <section className="stat-row">
        <div className="stat-card">
          <span className="stat-label">{t('dash.statQuizzes')}</span>
          <strong>{stats ? stats.quizzes : '—'}</strong>
          <span className="stat-ico sky">▤</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">{t('dash.statQuestions')}</span>
          <strong>{stats ? stats.questions : '—'}</strong>
          <span className="stat-ico mint">?</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">{t('dash.statCustom')}</span>
          <strong>{stats ? stats.customGames : '—'}</strong>
          <span className="stat-ico amber">{'</>'}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">{t('dash.statGames')}</span>
          <strong>{stats ? stats.gamesHosted : '—'}</strong>
          <span className="stat-ico coral">★</span>
        </div>
      </section>

      <section>
        <h2 className="section-title">{t('dash.quick')}</h2>
        <div className="quick-grid">
          {cards.map((c) => (
            <Link
              key={c.key}
              to={c.to}
              className="quick-card"
              style={{ ['--accent' as any]: c.accent }}
              onClick={() => {
                sfx.unlock();
                sfx.play('ui');
              }}
            >
              <span className="quick-ico" style={{ color: c.accent, background: `${c.accent}1c` }}>
                {c.icon === 'play' ? '▶' : c.icon === 'quiz' ? '?' : '</>'}
              </span>
              <div>
                <h3>{c.title}</h3>
                <p>{c.desc}</p>
              </div>
              <span className="quick-arrow">→</span>
            </Link>
          ))}
        </div>
      </section>

      <div className="dash-cols">
        <section className="card">
          <div className="card-head">
            <h2>{t('dash.recent')}</h2>
            <Link to="/app/history" className="text-link small">
              {t('common.viewAll')} →
            </Link>
          </div>
          {recent.length === 0 ? (
            <div className="empty-block">
              <p className="muted">{t('dash.noRecent')}</p>
              <Link to="/host" className="btn btn-outline btn-sm">
                {t('nav.host')}
              </Link>
            </div>
          ) : (
            <ul className="mini-history">
              {recent.map((r) => (
                <li key={r.id}>
                  <div className="mh-main">
                    <strong>{r.winnerName || t('history.draw')}</strong>
                    <span className="muted">
                      {r.quizTitle} · {r.players.filter((p) => !p.isBot).length + r.players.filter((p) => p.isBot).length} {t('common.players')} · {fmtDuration(r.durationSec)}
                    </span>
                  </div>
                  <span className="muted small">{fmtDate(r.endedAt, lang)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card demo-card">
          <div className="demo-sun" aria-hidden="true" />
          <h2>{t('dash.tryNow')}</h2>
          <p className="muted">{t('dash.demoDesc')}</p>
          <div className="demo-actions">
            <button className="btn btn-primary" onClick={tryDemo} disabled={busyDemo}>
              {busyDemo ? <Spinner size={16} /> : null} {t('dash.tryNow')}
            </button>
            <Link to="/host" className="btn btn-outline">
              {t('dash.browseGames')}
            </Link>
          </div>
          <p className="tiny muted">{t('auth.demoHint')}</p>
        </section>
      </div>
    </div>
  );
}
