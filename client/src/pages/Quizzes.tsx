import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { fmtDate } from '../lib/utils';
import type { Quiz } from '../../../shared/types';
import { Spinner, useToast } from '../components/ui';
import ImportModal from '../components/ImportModal';
import { sfx } from '../lib/sfx';

export default function Quizzes() {
  const { t, lang, pick } = useI18n();
  const nav = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [quizzes, setQuizzes] = useState<Quiz[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api<{ quizzes: Quiz[] }>('/quizzes')
      .then((r) => setQuizzes(r.quizzes))
      .catch(() => {
        setQuizzes([]);
        setError(t('common.networkError'));
      });
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const createNew = useCallback(async () => {
    if (creating) return;
    setCreating(true);
    try {
      const r = await api<{ quiz: Quiz }>('/quizzes', { body: { title: '', subject: '', language: lang, questions: [] } });
      nav(`/app/quizzes/${r.quiz.id}`);
    } catch {
      setError(t('common.error'));
    } finally {
      setCreating(false);
    }
  }, [creating, lang, nav, t]);

  useEffect(() => {
    if (params.get('new') === '1' && quizzes !== null) {
      params.delete('new');
      setParams(params, { replace: true });
      void createNew();
    }
  }, [params, setParams, quizzes, createNew]);

  const duplicate = async (id: string) => {
    try {
      await api(`/quizzes/${id}/duplicate`, { method: 'POST' });
      toast.push(t('quiz.duplicate'), 'ok');
      load();
    } catch {
      toast.push(t('common.error'), 'err');
    }
  };

  const remove = async (q: Quiz) => {
    if (!window.confirm(t('quiz.deleteConfirm', { title: q.title }))) return;
    try {
      await api(`/quizzes/${q.id}`, { method: 'DELETE' });
      load();
    } catch {
      toast.push(t('common.error'), 'err');
    }
  };

  return (
    <div className="page-stack">
      <header className="page-head">
        <div>
          <h1>{t('quiz.title')}</h1>
          <p className="muted">{t('quiz.sub')}</p>
        </div>
        <div className="page-head-actions">
          <button className="btn btn-outline" onClick={() => setImportOpen(true)}>
            ⬆ {t('quiz.import')}
          </button>
          <button className="btn btn-primary" onClick={createNew} disabled={creating}>
            {creating ? <Spinner size={16} /> : '+'} {t('quiz.new')}
          </button>
        </div>
      </header>
      {error && <div className="form-error">{error}</div>}
      {quizzes === null ? (
        <div className="panel-loader">
          <Spinner size={24} />
        </div>
      ) : quizzes.length === 0 ? (
        <div className="card empty-block big-empty">
          <div className="empty-art">?</div>
          <h2>{t('quiz.empty')}</h2>
          <div className="row gap-sm wrap center">
            <button className="btn btn-primary" onClick={createNew}>
              {t('quiz.emptyCta')}
            </button>
            <button className="btn btn-outline" onClick={() => setImportOpen(true)}>
              {t('quiz.import')}
            </button>
          </div>
        </div>
      ) : (
        <div className="quiz-grid">
          {quizzes.map((q) => (
            <article key={q.id} className="quiz-card">
              <button
                className="quiz-main"
                onClick={() => {
                  sfx.unlock();
                  sfx.play('ui');
                  nav(`/app/quizzes/${q.id}`);
                }}
              >
                <div className="quiz-top">
                  <span className={`pill ${q.language === 'ar' ? 'pill-mint' : 'pill-sky'}`}>{q.language === 'ar' ? t('quiz.langAr') : t('quiz.langEn')}</span>
                  {q.subject && <span className="pill">{q.subject}</span>}
                </div>
                <h3>{q.title || t('custom.untitled')}</h3>
                <div className="quiz-meta">
                  <span className="quiz-count">{t('quiz.count', { n: q.questions.length })}</span>
                  <span className="muted small">{t('quiz.updated', { when: fmtDate(q.updatedAt, lang) })}</span>
                </div>
              </button>
              <div className="quiz-actions">
                <Link to="/host" state={{ quizId: q.id }} className="btn btn-primary btn-sm">
                  ▶ {t('quiz.host')}
                </Link>
                <button className="btn btn-ghost btn-sm" onClick={() => duplicate(q.id)}>
                  {t('quiz.duplicate')}
                </button>
                <button className="btn btn-ghost btn-sm danger" onClick={() => remove(q)}>
                  {t('quiz.delete')}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onDone={(quiz) => {
          setImportOpen(false);
          nav(`/app/quizzes/${quiz.id}`);
        }}
      />
      <p className="sr-only">{pick('', '')}</p>
    </div>
  );
}
