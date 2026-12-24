import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { CUSTOM_SAMPLES } from '../../../shared/customSamples';
import { buildAiPrompt, SDK_REFERENCE } from '../lib/customDocs';
import { copyText } from '../lib/utils';
import { GameIcon, Modal, Spinner, useToast } from '../components/ui';
import { sfx } from '../lib/sfx';

interface MetaPreview {
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  engine: '2d' | '3d';
  theme: string;
  teams: boolean;
  speed: number;
  target: number;
  duration: number;
  cols: number;
  rows: number;
  density: number;
  accent: string;
  accent2: string;
}

interface ValidateResult {
  ok: boolean;
  meta?: MetaPreview;
  gameMeta?: any;
  error?: string;
  log?: string[];
}

export default function CustomEditor() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const nav = useNavigate();
  const toast = useToast();
  const { t, pick } = useI18n();
  const [code, setCode] = useState<string>(CUSTOM_SAMPLES[0].code);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [loading, setLoading] = useState(!isNew);
  const [validating, setValidating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<ValidateResult | null>(null);
  const [error, setError] = useState('');
  const [idea, setIdea] = useState('');
  const [ideaEngine, setIdeaEngine] = useState<'2d' | '3d'>('2d');
  const [docsOpen, setDocsOpen] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (isNew) return;
    let alive = true;
    setLoading(true);
    api<{ game: { id: string; name: string; description: string; code: string } }>(`/custom-games/${id}`)
      .then((r) => {
        if (!alive) return;
        setCode(r.game.code);
        setName(r.game.name);
        setDesc(r.game.description || '');
        setDirty(false);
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
  }, [id, isNew, t]);

  const validate = useCallback(
    async (silent = false): Promise<ValidateResult | null> => {
      setValidating(true);
      setError('');
      try {
        const res = await api<ValidateResult>('/custom-games/validate', { body: { code } });
        setResult(res);
        if (res.ok) {
          if (!silent) sfx.play('capture');
        } else {
          sfx.play('qbad');
        }
        return res;
      } catch {
        setError(t('common.networkError'));
        return null;
      } finally {
        setValidating(false);
      }
    },
    [code, t],
  );

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      // always validate first for a clear error message
      const res = await validate(true);
      if (!res || !res.ok) {
        toast.push(t('custom.invalid'), 'err');
        return;
      }
      const body: any = { code };
      if (name.trim()) body.name = name.trim();
      if (desc.trim()) body.description = desc.trim();
      if (!isNew && id) body.id = id;
      const saved = await api<{ game: { id: string } }>('/custom-games', { body });
      toast.push(t('custom.saved'), 'ok');
      setDirty(false);
      if (isNew) nav(`/app/custom/${saved.game.id}`, { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'invalid') {
        setResult({ ok: false, error: e.detail || 'invalid' });
        toast.push(t('custom.invalid'), 'err');
      } else {
        setError(t('common.error'));
      }
    } finally {
      setSaving(false);
    }
  };

  const applyTemplate = (sampleId: string) => {
    const s = CUSTOM_SAMPLES.find((x) => x.id === sampleId);
    if (!s) return;
    setCode(s.code);
    setResult(null);
    setDirty(true);
    if (!name.trim()) setName(s.titleEn.split(' (')[0]);
    sfx.play('ui');
  };

  const copyPrompt = async () => {
    const prompt = buildAiPrompt(idea.trim() || undefined, ideaEngine);
    const ok = await copyText(prompt);
    toast.push(ok ? t('custom.promptCopied') : t('common.error'), ok ? 'ok' : 'err');
    sfx.play('ui');
  };

  const copyDocs = async () => {
    const ok = await copyText(SDK_REFERENCE);
    toast.push(ok ? t('common.copied') : t('common.error'), ok ? 'ok' : 'err');
  };

  if (loading) return <div className="panel-loader"><Spinner size={26} /></div>;
  if (error && !isNew && !code) {
    return (
      <div className="card empty-block">
        <p>{error}</p>
        <Link to="/app/custom" className="btn btn-outline">{t('custom.back')}</Link>
      </div>
    );
  }

  const m = result?.ok ? result.meta : null;

  return (
    <div className="page-stack studio">
      <div className="editor-top">
        <Link to="/app/custom" className="text-link small">
          ← {t('custom.back')}
        </Link>
        <div className="editor-top-actions">
          <span className={`save-state ${dirty ? 'dirty' : ''}`}>{dirty ? '●' : t('common.saved')}</span>
          <button className="btn btn-outline" onClick={() => void validate()} disabled={validating}>
            {validating ? <Spinner size={16} /> : '✓'} {validating ? t('custom.validating') : t('custom.validate')}
          </button>
          <button className="btn btn-primary" onClick={save} disabled={saving}>
            {saving ? <Spinner size={16} /> : null} {t('custom.save')}
          </button>
        </div>
      </div>

      <header className="page-head compact">
        <div>
          <h1>{t('custom.new')}</h1>
          <p className="muted">{t('custom.sub')}</p>
        </div>
      </header>

      <div className="studio-grid">
        {/* code column */}
        <section className="card studio-code">
          <div className="studio-toolbar">
            <div className="studio-name">
              <label className="field inline">
                <span>{t('custom.name')}</span>
                <input
                  value={name}
                  placeholder={t('custom.namePlaceholder')}
                  onChange={(e) => {
                    setName(e.target.value);
                    setDirty(true);
                  }}
                />
              </label>
              <label className="field inline grow">
                <span>{t('custom.desc')}</span>
                <input
                  value={desc}
                  onChange={(e) => {
                    setDesc(e.target.value);
                    setDirty(true);
                  }}
                />
              </label>
            </div>
            <div className="template-row">
              <span className="muted small">{t('custom.templates')}:</span>
              {CUSTOM_SAMPLES.map((s) => (
                <button key={s.id} className="chip-btn" onClick={() => applyTemplate(s.id)} type="button">
                  {pick(s.titleEn, s.titleAr)}
                </button>
              ))}
            </div>
          </div>
          <textarea
            className="code-area"
            value={code}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            wrap="off"
            onChange={(e) => {
              setCode(e.target.value);
              setDirty(true);
            }}
            dir="ltr"
            aria-label={t('custom.code')}
          />
          <div className="code-foot">
            <span className="muted small">{code.length.toLocaleString()} / 32,000</span>
            <span className="muted small">defineMode({'{ meta, setup, tick, onAttack, onDash, onSuper, onQuestion, onKilled }'})</span>
          </div>
        </section>

        {/* side column */}
        <aside className="studio-side">
          {result && (
            <section className={`card validate-card ${result.ok ? 'ok' : 'bad'}`}>
              <div className="validate-head">
                <span className="validate-dot" />
                <strong>{result.ok ? t('custom.valid') : t('custom.invalid')}</strong>
              </div>
              {!result.ok && <pre className="error-pre">{result.error}</pre>}
              {result.ok && !m && <p className="muted small">Running 45 test ticks…</p>}
              {m && (
                <>
                  <div className="meta-preview">
                    <GameIcon icon="code" accent={m.accent} size={46} />
                    <div>
                      <strong>{pick(m.name, m.nameAr)}</strong>
                      <p className="muted small">{pick(m.description, m.descriptionAr)}</p>
                    </div>
                  </div>
                  <dl className="meta-grid">
                    <div><dt>{t('custom.engine')}</dt><dd>{m.engine === '3d' ? t('custom.engine3d') : t('custom.engine2d')}</dd></div>
                    <div><dt>{t('custom.theme')}</dt><dd>{m.theme}</dd></div>
                    <div><dt>{t('lobby.format')}</dt><dd>{m.teams ? t('landing.teams') : t('landing.ffa')}</dd></div>
                    <div><dt>{t('custom.target')}</dt><dd>{m.target}</dd></div>
                    <div><dt>{t('custom.speed')}</dt><dd>{m.speed}</dd></div>
                    <div><dt>{t('custom.duration')}</dt><dd>{Math.round(m.duration / 60)} {t('common.min')}</dd></div>
                    <div><dt>{t('custom.mapSize')}</dt><dd>{m.cols}×{m.rows}</dd></div>
                    <div><dt>Density</dt><dd>{m.density}</dd></div>
                  </dl>
                  <p className="tiny muted">{t('custom.tip')}</p>
                </>
              )}
            </section>
          )}

          <section className="card ai-card">
            <h3>✦ {t('custom.aiTitle')}</h3>
            <p className="muted small">{t('custom.aiDesc')}</p>
            <label className="field">
              <span>{t('custom.name')} / idea</span>
              <textarea
                rows={3}
                value={idea}
                placeholder={pick('e.g. A 3D lava-dodge mode where a shrinking ring of fire forces players onto crumbling towers…', 'مثال: طور ثلاثي الأبعاد تتقلص فيه حلقة نار وتُجبر اللاعبين على التسلق والتنقل بين الأبراج…')}
                onChange={(e) => setIdea(e.target.value)}
              />
            </label>
            <div className="engine-toggle">
              <button type="button" className={ideaEngine === '2d' ? 'active' : ''} onClick={() => setIdeaEngine('2d')}>2D</button>
              <button type="button" className={ideaEngine === '3d' ? 'active' : ''} onClick={() => setIdeaEngine('3d')}>3D</button>
            </div>
            <button className="btn btn-primary btn-block" onClick={copyPrompt}>
              ⧉ {t('custom.copyPrompt')}
            </button>
            <button className="btn btn-ghost btn-block" onClick={() => setDocsOpen(true)}>
              {t('custom.openDoc')}
            </button>
          </section>

          <section className="card docs-card">
            <div className="docs-head">
              <h3>{t('custom.docsTitle')}</h3>
              <button className="text-link small" onClick={copyDocs}>
                {t('custom.copyDocs')}
              </button>
            </div>
            <pre className="sdk-pre">{SDK_REFERENCE.split('## ctx (passed')[0]}</pre>
          </section>
        </aside>
      </div>

      <Modal open={docsOpen} onClose={() => setDocsOpen(false)} title="Maydan Custom Mode SDK" wide>
        <div className="docs-modal">
          <div className="row between">
            <p className="muted small">{t('custom.tip')}</p>
            <button className="btn btn-outline btn-sm" onClick={copyDocs}>
              {t('custom.copyDocs')}
            </button>
          </div>
          <pre className="sdk-pre full">{SDK_REFERENCE}</pre>
        </div>
      </Modal>
    </div>
  );
}
