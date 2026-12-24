import { useCallback, useEffect, useRef, useState } from 'react';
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

export default function QuizEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { t, lang } = useI18n();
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
  const [renaming, setRenaming] = useState(false);
  const titleRef = useRef<HTMLInputElement | null>(null);

  const applyQuiz = (q: Quiz) => {
    setQuiz(q);
    setTitle(q.title);
    setSubject(q.subject || '');
    setQLang(q.language);
    setQuestions(q.questions.length ? q.questions.map((x) => ({ ...x, wrong: [...x.wrong, '', '', ''].slice(0, Math.max(3, x.wrong.length)) })) : []);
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
          // start brand-new banks with three empty rows
          setQuestions([blankQuestion(), blankQuestion(), blankQuestion()]);
          setRenaming(r.quiz.title === 'Untitled quiz');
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

  useEffect(() => {
    if (renaming && titleRef.current) titleRef.current.focus();
  }, [renaming]);

  const validQuestions = useCallback(
    () =>
      questions
        .map((q) => ({ ...q, prompt: q.prompt.trim(), answer: q.answer.trim(), wrong: q.wrong.map((w) => w.trim()).filter(Boolean) }))
        .filter((q) => q.prompt && q.answer),
    [questions],
  );

  const save = useCallback(async () => {
    if (!quiz || saving) return;
    const cleaned = validQuestions();
    if (cleaned.length === 0) {
      toast.push(t('quiz.needOne'), 'err');
      return;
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
    } catch {
      toast.push(t('common.error'), 'err');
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

  const validCount = validQuestions().length;

  if (loading) return <div className="panel-loader"><Spinner size={26} /></div>;
  if (!quiz) return <div className="card empty-block"><p>{error || t('common.error')}</p><Link to="/app/quizzes" className="btn btn-outline">{t('quiz.backToList')}</Link></div>;

  return (
    <div className="page-stack quiz-editor">
      <div className="editor-top">
        <Link to="/app/quizzes" className="text-link small">
          ← {t('quiz.backToList')}
        </Link>
        <div className="editor-top-actions">
          <span className={`save-state ${dirty ? 'dirty' : ''}`}>{saving ? t('common.saving') : dirty ? '●' : t('common.saved')}</span>
          <button className="btn btn-outline" onClick={() => setImportOpen(true)}>
            ⬆ {t('quiz.import')}
          </button>
          <button className="btn btn-primary" onClick={save} disabled={saving}>
            {saving ? <Spinner size={16} /> : null} {t('common.save')}
          </button>
        </div>
      </div>

      <div className="card editor-head">
        <input
          ref={titleRef}
          className="title-input"
          value={title}
          placeholder={t('quiz.titlePlaceholder')}
          onFocus={() => setRenaming(true)}
          onBlur={() => setRenaming(title.trim().length > 0)}
          onChange={(e) => {
            setTitle(e.target.value);
            mark();
          }}
        />
        <div className="editor-meta-row">
          <label className="field inline">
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
          <label className="field inline">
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
          <div className="editor-stats">
            <span className="pill pill-mint">{t('quiz.count', { n: validCount })}</span>
            <span className="muted small">/ {questions.length}</span>
          </div>
        </div>
      </div>

      <div className="q-list" dir={qLang === 'ar' ? 'rtl' : 'ltr'}>
        {questions.map((q, idx) => (
          <article key={q.id} className={`card q-card ${q.prompt.trim() && q.answer.trim() ? 'complete' : ''}`}>
            <div className="q-card-head">
              <span className="q-num">{t('quiz.qIndex', { n: idx + 1 })}</span>
              <div className="q-tools">
                <button className="icon-btn sm" onClick={() => moveQ(idx, -1)} disabled={idx === 0} title={t('quiz.moveUp')} aria-label={t('quiz.moveUp')}>
                  ↑
                </button>
                <button className="icon-btn sm" onClick={() => moveQ(idx, 1)} disabled={idx === questions.length - 1} title={t('quiz.moveDown')} aria-label={t('quiz.moveDown')}>
                  ↓
                </button>
                <button className="icon-btn sm danger" onClick={() => removeQ(idx)} title={t('quiz.remove')} aria-label={t('quiz.remove')}>
                  ✕
                </button>
              </div>
            </div>
            <textarea
              rows={2}
              className="q-prompt-input"
              value={q.prompt}
              placeholder={t('quiz.questionPlaceholder')}
              onChange={(e) => updateQ(idx, { prompt: e.target.value })}
            />
            <div className="ans-grid">
              <label className="ans-field correct">
                <span className="ans-tag">✓ {t('quiz.correctTag')}</span>
                <input value={q.answer} placeholder={t('quiz.correctPlaceholder')} onChange={(e) => updateQ(idx, { answer: e.target.value })} />
              </label>
              {[0, 1, 2].map((w) => (
                <label key={w} className="ans-field wrong">
                  <span className="ans-tag">✕ {t('quiz.wrongTag')}</span>
                  <input value={q.wrong[w] || ''} placeholder={t('quiz.wrongPlaceholder', { n: w + 1 })} onChange={(e) => updateWrong(idx, w, e.target.value)} />
                </label>
              ))}
            </div>
          </article>
        ))}
      </div>

      <div className="q-add-row">
        <button className="btn btn-primary" onClick={addQuestion}>
          + {t('quiz.addQuestion')}
        </button>
        <button className="btn btn-outline" onClick={addBulk}>
          +3 {t('quiz.addBulk')}
        </button>
        <span className="muted small">{t('quiz.importHint')}</span>
      </div>

      <div className="editor-bottom">
        <button className="btn btn-primary btn-lg" onClick={save} disabled={saving}>
          {saving ? <Spinner size={16} /> : null} {t('common.save')}
        </button>
        <Link to="/host" className="btn btn-outline btn-lg" onClick={(e) => { if (dirty) { e.preventDefault(); void save().then(() => nav('/host')); } }}>
          {t('nav.host')} →
        </Link>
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
      <p className="sr-only">{lang}</p>
    </div>
  );
}
