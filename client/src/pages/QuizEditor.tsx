import { useCallback, useEffect, useLayoutEffect, useRef, useState, type TextareaHTMLAttributes } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type { Lang, Question, Quiz } from '../../../shared/types';
import { Spinner, useToast } from '../components/ui';
import ImportModal from '../components/ImportModal';
import { sfx } from '../lib/sfx';

function blankQuestion(): Question {
  return { id: `q_${Math.random().toString(36).slice(2, 10)}`, prompt: '', answer: '', wrong: ['', '', ''] };
}

/** Textarea that grows to fit its content so question rows stay compact. */
function AutoTextarea({ value, className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string }) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(46, el.scrollHeight)}px`;
  }, []);
  useLayoutEffect(() => {
    fit();
  }, [value, fit]);
  return <textarea ref={ref} value={value} rows={1} className={className} onChange={(e) => { rest.onChange?.(e); }} {...rest} />;
}

export default function QuizEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { t } = useI18n();
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [qLang, setQLang] = useState<Lang>('en');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const titleRef = useRef<HTMLInputElement | null>(null);

  const applyQuiz = (q: Quiz) => {
    setQuiz(q);
    setTitle(q.title);
    setSubject(q.subject || '');
    setQLang(q.language);
    setQuestions(
      q.questions.length
        ? q.questions.map((x) => ({ ...x, wrong: [...x.wrong, '', '', ''].slice(0, Math.max(3, x.wrong.length)) }))
        : [blankQuestion(), blankQuestion()],
    );
    setDirty(false);
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<{ quiz: Quiz }>(`/quizzes/${id}`)
      .then((r) => {
        if (!alive) return;
        applyQuiz(r.quiz);
        if (!r.quiz.questions.length) {
          setQuestions([blankQuestion(), blankQuestion()]);
          setTimeout(() => titleRef.current?.focus(), 80);
        }
      })
      .catch(() => {
        if (alive) setError(t('common.error'));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const validQuestions = useCallback(
    () =>
      questions
        .map((q) => ({ ...q, prompt: q.prompt.trim(), answer: q.answer.trim(), wrong: q.wrong.map((w) => w.trim()).filter(Boolean) }))
        .filter((q) => q.prompt && q.answer),
    [questions],
  );

  const save = useCallback(async (): Promise<boolean> => {
    if (!quiz || saving) return false;
    const cleaned = validQuestions();
    if (cleaned.length === 0) {
      toast.push(t('quiz.needOne'), 'err');
      return false;
    }
    setSaving(true);
    setError('');
    try {
      const r = await api<{ quiz: Quiz }>(`/quizzes/${quiz.id}`, {
        method: 'PUT',
        body: {
          title: title.trim() || t('custom.untitled'),
          subject: subject.trim(),
          language: qLang,
          questions: cleaned.map((q) => ({ ...q, wrong: q.wrong })),
        },
      });
      applyQuiz(r.quiz);
      toast.push(t('quiz.savedToast'), 'ok');
      sfx.play('ui');
      return true;
    } catch {
      toast.push(t('common.error'), 'err');
      return false;
    } finally {
      setSaving(false);
    }
  }, [quiz, saving, title, subject, qLang, validQuestions, toast, t]);

  // Ctrl/Cmd+S
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  const mark = () => setDirty(true);
  const updateQ = (idx: number, patch: Partial<Question>) => {
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));
    mark();
  };
  const updateWrong = (idx: number, wIdx: number, val: string) => {
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, wrong: q.wrong.map((w, j) => (j === wIdx ? val : w)) } : q)));
    mark();
  };
  const addQuestion = () => {
    setQuestions((prev) => [...prev, blankQuestion()]);
    mark();
  };
  const addBulk = () => {
    setQuestions((prev) => [...prev, blankQuestion(), blankQuestion(), blankQuestion()]);
    mark();
  };
  const removeQ = (idx: number) => {
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
    mark();
  };
  const moveQ = (idx: number, dir: -1 | 1) => {
    const j = idx + dir;
    if (j < 0 || j >= questions.length) return;
    setQuestions((prev) => {
      const next = prev.slice();
      [next[idx], next[j]] = [next[j], next[idx]];
      return next;
    });
    mark();
  };

  const hostNow = async () => {
    if (!quiz) return;
    if (dirty && validQuestions().length > 0) await save();
    sessionStorage.setItem('maydan_host_quiz', quiz.id);
    nav('/host', { state: { quizId: quiz.id } });
  };

  const validCount = validQuestions().length;
  const completeCount = questions.filter((q) => q.prompt.trim() && q.answer.trim()).length;

  if (loading) return <div className="panel-loader"><Spinner size={26} /></div>;
  if (!quiz) {
    return (
      <div className="card empty-block">
        <p>{error || t('common.error')}</p>
        <Link to="/app/quizzes" className="btn btn-outline">{t('quiz.backToList')}</Link>
      </div>
    );
  }

  return (
    <div className="qz-page">
      <div className="qz-top">
        <div className="qz-head">
          <Link to="/app/quizzes" className="qz-back">
            ← {t('quiz.backToList')}
          </Link>
          <div className="qz-title-row">
            <input
              ref={titleRef}
              className="qz-title"
              value={title}
              placeholder={t('quiz.titlePlaceholder')}
              onChange={(e) => {
                setTitle(e.target.value);
                mark();
              }}
            />
            <span className={`save-state ${dirty ? 'dirty' : ''}`}>{saving ? t('common.saving') : dirty ? '●' : t('common.saved')}</span>
          </div>
          <div className="qz-meta">
            <label className="qz-chip">
              <span>{t('quiz.subjectPlaceholder').split(' (')[0]}</span>
              <input
                value={subject}
                placeholder={t('quiz.subjectPlaceholder')}
                onChange={(e) => {
                  setSubject(e.target.value);
                  mark();
                }}
              />
            </label>
            <label className="qz-chip">
              <span>{t('common.language')}</span>
              <select
                value={qLang}
                onChange={(e) => {
                  setQLang(e.target.value as Lang);
                  mark();
                }}
              >
                <option value="en">{t('quiz.langEn')}</option>
                <option value="ar">{t('quiz.langAr')}</option>
              </select>
            </label>
            <span className="pill pill-mint">{t('quiz.count', { n: validCount })}</span>
            <span className="qz-tip">{t('quiz.quickTip')}</span>
          </div>
        </div>
        <div className="qz-actions">
          <button className="btn btn-outline btn-sm" onClick={() => setImportOpen(true)}>
            ⬆ {t('quiz.import')}
          </button>
          <button className="btn btn-outline btn-sm" onClick={() => void save()} disabled={saving}>
            {saving ? <Spinner size={15} /> : null} {t('common.save')}
          </button>
          <button className="btn btn-primary btn-sm qz-host-btn" onClick={() => void hostNow()}>
            ▶ {t('quiz.host')}
          </button>
        </div>
      </div>

      <div className="qz-bar">
        <div className="qz-bar-title">
          <h2>{t('quiz.questionsHead')}</h2>
          <span className="muted small">{completeCount} / {questions.length}</span>
        </div>
        <div className="qz-bar-actions">
          <button className="btn btn-outline btn-sm" onClick={addBulk}>
            +3 {t('quiz.addBulk')}
          </button>
          <button className="btn btn-primary btn-sm" onClick={addQuestion}>
            + {t('quiz.addQuestion')}
          </button>
        </div>
      </div>

      <div className="qz-list" dir={qLang === 'ar' ? 'rtl' : 'ltr'}>
        {questions.length === 0 && (
          <div className="qz-empty card">
            <p className="muted">{t('quiz.needOne')}</p>
            <button className="btn btn-primary btn-sm" onClick={addQuestion}>+ {t('quiz.addQuestion')}</button>
          </div>
        )}
        {questions.map((q, idx) => {
          const done = q.prompt.trim().length > 0 && q.answer.trim().length > 0;
          return (
            <article key={q.id} className={`qz-row card ${done ? 'done' : ''}`}>
              <div className="qz-rail">
                <span className="qz-num">{idx + 1}</span>
                <div className="qz-move">
                  <button className="qz-icon" onClick={() => moveQ(idx, -1)} disabled={idx === 0} title={t('quiz.moveUp')} aria-label={t('quiz.moveUp')}>↑</button>
                  <button className="qz-icon" onClick={() => moveQ(idx, 1)} disabled={idx === questions.length - 1} title={t('quiz.moveDown')} aria-label={t('quiz.moveDown')}>↓</button>
                </div>
                <button className="qz-icon qz-del" onClick={() => removeQ(idx)} title={t('quiz.remove')} aria-label={t('quiz.remove')}>✕</button>
              </div>
              <div className="qz-fields">
                <AutoTextarea
                  className="qz-prompt"
                  value={q.prompt}
                  placeholder={t('quiz.questionPlaceholder')}
                  onChange={(e) => updateQ(idx, { prompt: e.target.value })}
                />
                <div className="qz-answers">
                  <label className="qz-ans correct">
                    <span className="qz-ans-tag">✓ {t('quiz.correctTag')}</span>
                    <input value={q.answer} placeholder={t('quiz.correctPlaceholder')} onChange={(e) => updateQ(idx, { answer: e.target.value })} />
                  </label>
                  {[0, 1, 2].map((w) => (
                    <label key={w} className="qz-ans wrong">
                      <span className="qz-ans-tag">✕ {w + 1}</span>
                      <input value={q.wrong[w] || ''} placeholder={t('quiz.wrongPlaceholder', { n: w + 1 })} onChange={(e) => updateWrong(idx, w, e.target.value)} />
                    </label>
                  ))}
                </div>
              </div>
            </article>
          );
        })}
        {questions.length > 0 && (
          <button className="qz-add-row" onClick={addQuestion}>
            + {t('quiz.addQuestion')}
          </button>
        )}
      </div>

      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        appendTo={{ id: quiz.id, title }}
        onDone={(updated) => {
          setImportOpen(false);
          applyQuiz(updated);
          toast.push(t('quiz.importDone', { n: updated.questions.length }), 'ok');
        }}
      />
    </div>
  );
}
