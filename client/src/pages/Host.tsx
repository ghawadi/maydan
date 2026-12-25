import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { GAMES } from '../../../shared/games';
import type { CustomGame, GameMeta, Quiz } from '../../../shared/types';
import { GameIcon, Logo, Spinner, ThemeToggle } from '../components/ui';
import { cx } from '../lib/utils';
import { sfx } from '../lib/sfx';

const NO_TARGET = new Set(['royale', 'lava', 'fuse', 'sprint']);

export default function Host() {
  const { t, pick, lang, toggleLang } = useI18n();
  const nav = useNavigate();
  const loc = useLocation() as { state?: { gameId?: string; quizId?: string } | null };
  const [quizzes, setQuizzes] = useState<Quiz[] | null>(null);
  const [customs, setCustoms] = useState<CustomGame[]>([]);
  const [quizId, setQuizId] = useState('');
  const [gameId, setGameId] = useState('snowbrawl');
  const [teams, setTeams] = useState(true);
  const [infiniteEnergy, setInfiniteEnergy] = useState(false);
  const [target, setTarget] = useState(25);
  const [minutes, setMinutes] = useState(4);
  const [bots, setBots] = useState(0);
  const [botLevel, setBotLevel] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const allGames: GameMeta[] = useMemo(() => {
    const list: GameMeta[] = GAMES.slice();
    for (const c of customs) {
      const cid = `custom:${c.id}`;
      list.push({
        id: cid,
        engine: c.engine,
        teams: 'none',
        custom: true,
        nameEn: c.name,
        nameAr: c.name,
        descEn: c.description || 'Custom mode',
        descAr: c.description || 'طور مخصص',
        tagEn: t('custom.previewBadge'),
        tagAr: t('custom.previewBadge'),
        accent: '#2BE3A4',
        accent2: '#FFC857',
        icon: 'code',
        theme: 'neon',
        speed: c.engine === '3d' ? 7 : 4.4,
        targetDefault: 30,
        durationDefault: 240,
        order: 100,
      });
    }
    return list;
  }, [customs, t]);

  useEffect(() => {
    let alive = true;
    Promise.all([api<{ quizzes: Quiz[] }>('/quizzes'), api<{ games: CustomGame[] }>('/custom-games')])
      .then(([q, c]) => {
        if (!alive) return;
        setQuizzes(q.quizzes);
        setCustoms(c.games);
        if (q.quizzes.length) {
          const presetQuiz = loc.state?.quizId;
          const fromStorage = sessionStorage.getItem('maydan_host_quiz');
          const pickQ = q.quizzes.find((x) => x.id === presetQuiz) || q.quizzes.find((x) => x.id === fromStorage) || q.quizzes[0];
          setQuizId(pickQ.id);
        }
        const preset = loc.state?.gameId;
        if (preset) setGameId(preset);
        else {
          const lastGame = sessionStorage.getItem('maydan_host_game');
          if (lastGame) setGameId(lastGame);
        }
      })
      .catch(() => {
        if (alive) {
          setQuizzes([]);
          setError(t('common.networkError'));
        }
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const game = allGames.find((g) => g.id === gameId) || allGames[0];

  // whenever the game changes, apply its defaults
  useEffect(() => {
    if (!game) return;
    setTarget(game.custom ? 30 : game.targetDefault);
    setMinutes(Math.max(1, Math.round((game.durationDefault ?? 240) / 60)));
    setTeams(game.teams === 'optional' ? true : game.teams === 'only');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, customs.length]);

  const chooseGame = (id: string) => {
    sfx.unlock();
    sfx.play('ui');
    setGameId(id);
  };

  const create = async () => {
    if (!quizId || !game || busy) return;
    setBusy(true);
    setError('');
    try {
      sessionStorage.setItem('maydan_host_quiz', quizId);
      sessionStorage.setItem('maydan_host_game', gameId);
      const res = await api<{ code: string }>('/rooms', {
        body: {
          quizId,
          gameId,
          settings: {
            teams: game.teams === 'optional' ? teams : undefined,
            target,
            durationSec: minutes * 60,
            bots,
            botLevel,
            infiniteEnergy,
          },
        },
      });
      sfx.play('join');
      nav(`/room/${res.code}`);
    } catch {
      setError(t('common.networkError'));
      setBusy(false);
    }
  };

  const showTarget = !NO_TARGET.has(gameId);
  const quiz = quizzes?.find((q) => q.id === quizId);
  const nativeGames = allGames.filter((g) => !g.custom);
  const customGames = allGames.filter((g) => g.custom);

  return (
    <div className="host-page">
      <header className="simple-nav">
        <Link to="/app" className="brand-link">
          <Logo />
        </Link>
        <div className="row gap-sm">
          <ThemeToggle />
          <button className="lang-btn" onClick={toggleLang}>
            {lang === 'en' ? 'العربية' : 'English'}
          </button>
          <Link to="/app" className="btn btn-ghost btn-sm">
            ← {t('nav.dashboard')}
          </Link>
        </div>
      </header>

      <main className="container host-main">
        <header className="page-head">
          <div>
            <h1>{t('host.title')}</h1>
            <p className="muted">{t('host.sub')}</p>
          </div>
        </header>

        {quizzes === null ? (
          <div className="panel-loader">
            <Spinner size={26} />
          </div>
        ) : quizzes.length === 0 ? (
          <div className="card empty-block big-empty">
            <div className="empty-art">?</div>
            <h2>{t('host.quizEmpty')}</h2>
            <div className="row gap-sm wrap center">
              <Link to="/app/quizzes?new=1" className="btn btn-primary">
                {t('host.quizEmptyCta')}
              </Link>
              <Link to="/app/quizzes" className="btn btn-outline">
                {t('quiz.import')}
              </Link>
            </div>
          </div>
        ) : (
          <div className="host-layout">
            <div className="host-steps">
              {/* Step 1 */}
              <section className="host-step">
                <h2 className="step-title">{t('host.step1')}</h2>
                <div className="quiz-pick-list">
                  {quizzes.map((q) => (
                    <button
                      key={q.id}
                      className={cx('quiz-pick', quizId === q.id && 'selected')}
                      onClick={() => {
                        setQuizId(q.id);
                        sfx.play('ui');
                      }}
                    >
                      <span className={`pill ${q.language === 'ar' ? 'pill-mint' : 'pill-sky'}`}>{q.language === 'ar' ? 'AR' : 'EN'}</span>
                      <span className="qp-main">
                        <strong>{q.title}</strong>
                        <span className="muted small">
                          {t('quiz.count', { n: q.questions.length })} {q.subject ? `· ${q.subject}` : ''}
                        </span>
                      </span>
                      <span className="qp-check">{quizId === q.id ? '✓' : ''}</span>
                    </button>
                  ))}
                </div>
              </section>

              {/* Step 2 */}
              <section className="host-step">
                <h2 className="step-title">{t('host.step2')}</h2>
                <div className="host-games">
                  {nativeGames.map((g) => (
                    <button
                      key={g.id}
                      className={cx('host-game', gameId === g.id && 'selected')}
                      style={{ ['--accent' as any]: g.accent }}
                      onClick={() => chooseGame(g.id)}
                    >
                      <GameIcon icon={g.icon} accent={g.accent} size={40} />
                      <span className="hg-main">
                        <strong>{pick(g.nameEn, g.nameAr)}</strong>
                        <span className="muted small">
                          <span className={`engine-dot ${g.engine === '3d' ? 'e3d' : 'e2d'}`}>{g.engine === '3d' ? '3D' : '2D'}</span>
                          {g.unique ? t('landing.unique') : t('landing.inspired')}
                        </span>
                      </span>
                      <span className="qp-check">{gameId === g.id ? '✓' : ''}</span>
                    </button>
                  ))}
                </div>
                {customGames.length > 0 && (
                  <>
                    <h3 className="sub-step-title">{t('custom.title')}</h3>
                    <div className="host-games">
                      {customGames.map((g) => (
                        <button
                          key={g.id}
                          className={cx('host-game', gameId === g.id && 'selected')}
                          style={{ ['--accent' as any]: '#2BE3A4' }}
                          onClick={() => chooseGame(g.id)}
                        >
                          <GameIcon icon="code" accent="#2BE3A4" size={40} />
                          <span className="hg-main">
                            <strong>{pick(g.nameEn, g.nameAr)}</strong>
                            <span className="muted small">
                              <span className={`engine-dot ${g.engine === '3d' ? 'e3d' : 'e2d'}`}>{g.engine === '3d' ? '3D' : '2D'}</span>
                              {t('custom.previewBadge')}
                            </span>
                          </span>
                          <span className="qp-check">{gameId === g.id ? '✓' : ''}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <Link to="/app/custom/new" className="text-link small">
                  + {t('custom.new')}
                </Link>
              </section>

              {/* Step 3 */}
              <section className="host-step">
                <h2 className="step-title">{t('host.step3')}</h2>
                <div className="card settings-card">
                  <div className="setting-row">
                    <div>
                      <strong>{t('host.teams')}</strong>
                      <p className="muted small">
                        {game?.teams === 'only' ? t('host.teamsFixedOn') : game?.teams === 'none' ? t('host.teamsFixedOff') : pick('Play in two teams or free-for-all.', 'العب بفريقين أو الجميع ضد الجميع.')}
                      </p>
                    </div>
                    {game?.teams === 'optional' ? (
                      <div className="seg">
                        <button className={teams ? 'active' : ''} onClick={() => setTeams(true)}>
                          {t('host.teamsOn')}
                        </button>
                        <button className={!teams ? 'active' : ''} onClick={() => setTeams(false)}>
                          {t('host.teamsOff')}
                        </button>
                      </div>
                    ) : (
                      <span className="pill">{game?.teams === 'only' ? t('host.teamsOn') : t('host.teamsOff')}</span>
                    )}
                  </div>
                  <div className="setting-row">
                    <div>
                      <strong>{t('host.infiniteEnergy')}</strong>
                      <p className="muted small">{t('host.infiniteEnergyHint')}</p>
                    </div>
                    <div className="seg sm">
                      <button type="button" className={infiniteEnergy ? 'active' : ''} onClick={() => setInfiniteEnergy(true)}>
                        {t('common.on')}
                      </button>
                      <button type="button" className={!infiniteEnergy ? 'active' : ''} onClick={() => setInfiniteEnergy(false)}>
                        {t('common.off')}
                      </button>
                    </div>
                  </div>
                  {showTarget && (
                    <div className="setting-row">
                      <div>
                        <strong>{t('host.target')}</strong>
                        <p className="muted small">{t('host.targetHintScore', { n: target })}</p>
                      </div>
                      <div className="num-step">
                        <button onClick={() => setTarget((v) => Math.max(1, v - (v > 10 ? 5 : 1)))}>−</button>
                        <input type="number" value={target} min={1} max={500} onChange={(e) => setTarget(Math.max(1, Math.min(500, Number(e.target.value) || 1)))} />
                        <button onClick={() => setTarget((v) => Math.min(500, v + (v >= 10 ? 5 : 1)))}>+</button>
                      </div>
                    </div>
                  )}
                  <div className="setting-row">
                    <div>
                      <strong>{t('host.duration')}</strong>
                      <p className="muted small">{t('host.durationMinutes', { n: minutes })}</p>
                    </div>
                    <div className="num-step">
                      <button onClick={() => setMinutes((v) => Math.max(1, v - 1))}>−</button>
                      <input type="number" value={minutes} min={1} max={15} onChange={(e) => setMinutes(Math.max(1, Math.min(15, Number(e.target.value) || 1)))} />
                      <button onClick={() => setMinutes((v) => Math.min(15, v + 1))}>+</button>
                    </div>
                  </div>
                  <div className="setting-row">
                    <div>
                      <strong>{t('host.bots')}</strong>
                      <p className="muted small">{t('host.botsHint')}</p>
                    </div>
                    <div className="num-step">
                      <button type="button" onClick={() => setBots((v) => Math.max(0, v - 1))}>−</button>
                      <input type="number" value={bots} min={0} max={12} onChange={(e) => setBots(Math.max(0, Math.min(12, Number(e.target.value) || 0)))} />
                      <button type="button" onClick={() => setBots((v) => Math.min(12, v + 1))}>+</button>
                    </div>
                  </div>
                  <div className="setting-row">
                    <div>
                      <strong>{t('host.botLevel')}</strong>
                      <p className="muted small">{botLevel === 0 ? t('lobby.botEasy') : botLevel === 1 ? t('lobby.botNormal') : t('lobby.botHard')}</p>
                    </div>
                    <div className="seg sm">
                      {[
                        { lv: 0, label: t('lobby.botEasy') },
                        { lv: 1, label: t('lobby.botNormal') },
                        { lv: 2, label: t('lobby.botHard') },
                      ].map((b) => (
                        <button key={b.lv} type="button" className={botLevel === b.lv ? 'active' : ''} onClick={() => setBotLevel(b.lv)}>
                          {b.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </section>
            </div>

            {/* Summary */}
            <aside className="host-summary">
              <div className="card summary-card" style={{ ['--accent' as any]: game?.accent || '#2BE3A4' }}>
                <span className="eyebrow">{t('lobby.invite')}</span>
                <div className="summary-game">
                  <GameIcon icon={game?.icon || 'snow'} accent={game?.accent || '#2BE3A4'} size={58} />
                  <div>
                    <h3>{game ? pick(game.nameEn, game.nameAr) : ''}</h3>
                    <p className="muted small">{game ? pick(game.descEn, game.descAr) : ''}</p>
                  </div>
                </div>
                <dl className="summary-list">
                  <div>
                    <dt>{t('lobby.quiz')}</dt>
                    <dd>{quiz?.title}</dd>
                  </div>
                  <div>
                    <dt>{t('common.questions')}</dt>
                    <dd>{quiz?.questions.length ?? 0}</dd>
                  </div>
                  <div>
                    <dt>{t('lobby.format')}</dt>
                    <dd>{game?.teams === 'only' || (game?.teams === 'optional' && teams) ? t('host.teamsOn') : t('host.teamsOff')}</dd>
                  </div>
                  {showTarget && (
                    <div>
                      <dt>{t('host.target')}</dt>
                      <dd>{target}</dd>
                    </div>
                  )}
                  <div>
                    <dt>{t('host.duration')}</dt>
                    <dd>{t('host.durationMinutes', { n: minutes })}</dd>
                  </div>
                  <div>
                    <dt>{t('host.infiniteEnergy')}</dt>
                    <dd>{infiniteEnergy ? t('common.on') : t('common.off')}</dd>
                  </div>
                  <div>
                    <dt>{t('host.bots')}</dt>
                    <dd>
                      {bots > 0
                        ? `${t('host.botsCount', { n: bots })} · ${botLevel === 0 ? t('lobby.botEasy') : botLevel === 1 ? t('lobby.botNormal') : t('lobby.botHard')}`
                        : t('common.none')}
                    </dd>
                  </div>
                </dl>
                {error && <div className="form-error">{error}</div>}
                <button className="btn btn-primary btn-lg btn-block" onClick={create} disabled={busy || !quizId || !game}>
                  {busy ? <Spinner size={18} /> : null} {busy ? t('host.creating') : t('host.create')}
                </button>
                <p className="tiny muted center-text">{t('host.youHost')}</p>
                {quiz && quiz.questions.length === 0 && <p className="form-warn">{t('host.quizNoQuestions')}</p>}
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
