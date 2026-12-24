import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { errCode } from '../lib/api';
import { Logo, Spinner, ThemeToggle } from '../components/ui';
import { sfx } from '../lib/sfx';

export default function Auth() {
  const { t } = useI18n();
  const { user, login, register, demo } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next') || '/app';
  const [mode, setMode] = useState<'login' | 'register'>(params.get('mode') === 'register' ? 'register' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (user) nav(next, { replace: true });
  }, [user, nav, next]);

  useEffect(() => {
    if (params.get('demo') === '1') {
      setBusy(true);
      let alive = true;
      demo()
        .catch(() => {
          if (alive) setErr(t('auth.errInvalid'));
        })
        .finally(() => {
          if (alive) setBusy(false);
        });
      return () => {
        alive = false;
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      if (mode === 'login') await login(email.trim(), password);
      else await register(name.trim(), email.trim(), password);
      sfx.play('join');
    } catch (ex) {
      const c = errCode(ex);
      if (c === 'exists') setErr(t('auth.errExists'));
      else if (c === 'email') setErr(t('auth.errEmail'));
      else if (c === 'password') setErr(t('auth.errPassword'));
      else if (c === 'name') setErr(t('auth.errName'));
      else if (c === 'network') setErr(t('common.networkError'));
      else setErr(t('auth.errInvalid'));
    } finally {
      setBusy(false);
    }
  };

  const runDemo = async () => {
    setErr('');
    setBusy(true);
    try {
      await demo();
    } catch {
      setErr(t('common.networkError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-bg" aria-hidden="true">
        <span className="blob b1" />
        <span className="blob b2" />
      </div>
      <div className="auth-top">
        <Link to="/" className="brand-link auth-brand">
          <Logo />
        </Link>
        <ThemeToggle />
      </div>
      <div className="auth-card">
        <h1>{mode === 'login' ? t('auth.welcomeBack') : t('auth.createTitle')}</h1>
        <p className="muted">{mode === 'login' ? t('auth.welcomeSub') : t('auth.createSub')}</p>
        <form onSubmit={submit} className="stack-lg">
          {mode === 'register' && (
            <label className="field">
              <span>{t('common.name')}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('auth.namePlaceholder')} autoComplete="name" required />
            </label>
          )}
          <label className="field">
            <span>{t('common.email')}</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('auth.emailPlaceholder')} autoComplete="email" required />
          </label>
          <label className="field">
            <span>{t('common.password')}</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('auth.passwordPlaceholder')}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
            />
          </label>
          {err && <div className="form-error">{err}</div>}
          <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={busy}>
            {busy ? <Spinner size={18} /> : mode === 'login' ? t('auth.loginBtn') : t('auth.signupBtn')}
          </button>
        </form>
        <div className="auth-or">
          <span>{t('auth.or')}</span>
        </div>
        <button className="btn btn-outline btn-block" onClick={runDemo} disabled={busy}>
          {t('auth.demoBtn')}
        </button>
        <p className="auth-hint">{t('auth.demoHint')}</p>
        <p className="auth-switch">
          {mode === 'login' ? (
            <>
              {t('auth.noAccount')}{' '}
              <button className="text-link" onClick={() => { setMode('register'); setErr(''); }}>
                {t('auth.createLink')}
              </button>
            </>
          ) : (
            <>
              {t('auth.haveAccount')}{' '}
              <button className="text-link" onClick={() => { setMode('login'); setErr(''); }}>
                {t('auth.loginLink')}
              </button>
            </>
          )}
        </p>
        <Link to="/" className="auth-back">
          ← {t('nav.home')}
        </Link>
      </div>
    </div>
  );
}
