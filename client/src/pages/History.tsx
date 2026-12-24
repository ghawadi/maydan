import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { fmtDate, fmtDuration } from '../lib/utils';
import type { GameRecord } from '../../../shared/types';
import { Spinner } from '../components/ui';

export default function HistoryPage() {
  const { t, lang, pick } = useI18n();
  const [rows, setRows] = useState<GameRecord[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    api<{ history: GameRecord[] }>('/history')
      .then((r) => setRows(r.history))
      .catch(() => setRows([]));
  }, []);

  const reasonKey = (reason: string) => {
    if (reason === 'target') return t('history.reasonTarget');
    if (reason === 'time') return t('history.reasonTime');
    if (reason === 'host') return t('history.reasonHost');
    if (reason === 'survival') return t('history.reasonSurvival');
    if (reason === 'wipe') return t('history.reasonWipe');
    return reason;
  };

  return (
    <div className="page-stack">
      <header className="page-head">
        <div>
          <h1>{t('history.title')}</h1>
          <p className="muted">{t('history.sub')}</p>
        </div>
      </header>
      {rows === null ? (
        <div className="panel-loader">
          <Spinner size={24} />
        </div>
      ) : rows.length === 0 ? (
        <div className="card empty-block">
          <p className="muted">{t('history.empty')}</p>
        </div>
      ) : (
        <div className="history-list">
          {rows.map((r) => {
            const open = openId === r.id;
            const winner = r.players.find((p) => p.winner);
            return (
              <article key={r.id} className={`history-card ${open ? 'open' : ''}`}>
                <button className="history-summary" onClick={() => setOpenId(open ? null : r.id)} aria-expanded={open}>
                  <div className="hs-main">
                    <span className="hs-date">{fmtDate(r.endedAt, lang)}</span>
                    <strong>{r.quizTitle}</strong>
                    <span className="muted small">
                      {r.players.length} {t('common.players')} · {fmtDuration(r.durationSec)} · {reasonKey(r.reason || 'done')}
                    </span>
                  </div>
                  <div className="hs-winner">
                    <span className="muted small">{t('history.winner')}</span>
                    <strong>{winner ? winner.name : t('history.draw')}</strong>
                  </div>
                  <span className="hs-chevron">{open ? '−' : '+'}</span>
                </button>
                {open && (
                  <div className="history-detail">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>{t('history.colPlayer')}</th>
                          <th>{t('history.colScore')}</th>
                          <th>{t('history.colQuiz')}</th>
                          <th>{t('history.colCorrect')}</th>
                          <th>{t('history.colWrong')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.players.map((p) => (
                          <tr key={p.id} className={p.winner ? 'row-winner' : ''}>
                            <td>{p.rank}</td>
                            <td>
                              {p.name} {p.isBot ? <span className="pill tiny">BOT</span> : null}
                              {p.winner ? <span className="pill tiny pill-unique">★</span> : null}
                            </td>
                            <td>{p.score}</td>
                            <td>{p.qscore}</td>
                            <td>{p.correct}</td>
                            <td>{p.wrong}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="sr-only">{pick('', '')}</p>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
