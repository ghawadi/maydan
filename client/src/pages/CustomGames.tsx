import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { fmtDate } from '../lib/utils';
import type { CustomGame, GameMeta } from '../../../shared/types';
import { GameIcon, Spinner, useToast } from '../components/ui';

interface CustomRow extends CustomGame {
  gameMeta: GameMeta | null;
}

export default function CustomGames() {
  const { t, lang, pick } = useI18n();
  const toast = useToast();
  const [rows, setRows] = useState<CustomRow[] | null>(null);

  const load = useCallback(() => {
    api<{ games: CustomRow[] }>('/custom-games')
      .then((r) => setRows(r.games))
      .catch(() => setRows([]));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (g: CustomRow) => {
    if (!window.confirm(t('custom.deleteConfirm', { name: g.name }))) return;
    try {
      await api(`/custom-games/${g.id}`, { method: 'DELETE' });
      load();
    } catch {
      toast.push(t('common.error'), 'err');
    }
  };

  return (
    <div className="page-stack">
      <header className="page-head">
        <div>
          <h1>{t('custom.title')}</h1>
          <p className="muted">{t('custom.sub')}</p>
        </div>
        <div className="page-head-actions">
          <Link to="/app/custom/new" className="btn btn-primary">
            + {t('custom.new')}
          </Link>
        </div>
      </header>

      {rows === null ? (
        <div className="panel-loader">
          <Spinner size={24} />
        </div>
      ) : rows.length === 0 ? (
        <div className="card empty-block big-empty">
          <div className="empty-art code-art">{'</>'}</div>
          <h2>{t('custom.empty')}</h2>
          <div className="row gap-sm wrap center">
            <Link to="/app/custom/new" className="btn btn-primary">
              {t('custom.new')}
            </Link>
          </div>
        </div>
      ) : (
        <div className="custom-grid">
          {rows.map((g) => {
            const gm = g.gameMeta;
            const accent = gm?.accent || '#2BE3A4';
            return (
              <article key={g.id} className="custom-card" style={{ ['--accent' as any]: accent }}>
                <div className="custom-card-top">
                  <GameIcon icon="code" accent={accent} size={48} />
                  <div className="game-tags">
                    <span className={`pill pill-engine ${gm?.engine === '3d' ? 'e3d' : 'e2d'}`}>{gm?.engine === '3d' ? '3D' : '2D'}</span>
                    {gm?.teams === 'only' && <span className="pill">{t('landing.teams')}</span>}
                    <span className="pill pill-unique">{t('custom.previewBadge')}</span>
                  </div>
                </div>
                <h3>{g.name}</h3>
                <p className="muted">{g.description || gm?.descEn || '—'}</p>
                <div className="custom-meta">
                  <span>{pick(gm?.nameEn || '', gm?.nameAr || '')}</span>
                  <span className="muted small">{fmtDate(g.updatedAt, lang)}</span>
                </div>
                <div className="custom-actions">
                  <Link to={`/app/custom/${g.id}`} className="btn btn-outline btn-sm">
                    {t('common.edit')}
                  </Link>
                  <Link
                    to="/host"
                    state={{ gameId: `custom:${g.id}` }}
                    className="btn btn-primary btn-sm"
                  >
                    {t('common.host')}
                  </Link>
                  <button className="btn btn-ghost btn-sm danger" onClick={() => remove(g)}>
                    {t('common.delete')}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
