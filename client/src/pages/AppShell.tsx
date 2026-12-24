import { useState } from 'react';
import { NavLink, Outlet, Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { Logo, CharacterAvatar, ThemeToggle } from '../components/ui';
import { cx } from '../lib/utils';
import { sfx } from '../lib/sfx';

const NAV = [
  { to: '/app', end: true, key: 'nav.dashboard', icon: 'grid' },
  { to: '/app/quizzes', key: 'nav.quizzes', icon: 'quiz' },
  { to: '/app/custom', key: 'nav.custom', icon: 'code' },
  { to: '/app/history', key: 'nav.history', icon: 'clock' },
];

function NavIcon({ name }: { name: string }) {
  const paths: Record<string, React.ReactNode> = {
    grid: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </>
    ),
    quiz: (
      <>
        <rect x="4" y="3" width="16" height="18" rx="3" />
        <path d="M8 8h8M8 12h8M8 16h5" />
      </>
    ),
    code: (
      <>
        <path d="M8 6l-5 6 5 6M16 6l5 6-5 6M14 4l-4 16" />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3.5 2" />
      </>
    ),
    globe: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c-4 3.5-4 14.5 0 18M12 3c4 3.5 4 14.5 0 18" />
      </>
    ),
    sound: (
      <>
        <path d="M4 9v6h4l5 4V5L8 9z" />
        <path d="M16 9c1.6 1.8 1.6 4.2 0 6M19 6c3 3.2 3 8.8 0 12" />
      </>
    ),
    mute: (
      <>
        <path d="M4 9v6h4l5 4V5L8 9z" />
        <path d="M17 9l4 6M21 9l-4 6" />
      </>
    ),
    logout: (
      <>
        <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9" />
      </>
    ),
    menu: (
      <>
        <path d="M4 7h16M4 12h16M4 17h16" />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name] || paths.grid}
    </svg>
  );
}

export default function AppShell() {
  const { user, logout } = useAuth();
  const { t, toggleLang, lang } = useI18n();
  const nav = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(sfx.enabled);

  const toggleSound = () => {
    sfx.unlock();
    const v = !soundOn;
    setSoundOn(v);
    sfx.setEnabled(v);
    if (v) sfx.play('ui');
  };

  const doLogout = async () => {
    await logout();
    nav('/');
  };

  return (
    <div className="app-shell">
      <aside className={cx('side', menuOpen && 'side-open')}>
        <div className="side-top">
          <Link to="/app" className="brand-link" onClick={() => setMenuOpen(false)}>
            <Logo />
          </Link>
          <button className="icon-btn side-close" onClick={() => setMenuOpen(false)} aria-label={t('common.close')}>
            ✕
          </button>
        </div>
        <nav className="side-nav">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              onClick={() => setMenuOpen(false)}
              className={({ isActive }) => cx('side-link', isActive && 'active')}
            >
              <NavIcon name={n.icon} />
              <span>{t(n.key)}</span>
            </NavLink>
          ))}
        </nav>
        <div className="side-actions">
          <Link to="/host" className="btn btn-primary btn-block" onClick={() => setMenuOpen(false)}>
            {t('nav.host')}
          </Link>
          <Link to="/join" className="btn btn-outline btn-block" onClick={() => setMenuOpen(false)}>
            {t('nav.join')}
          </Link>
        </div>
        <div className="side-user">
          <div className="side-avatar">
            <CharacterAvatar skin="omar" size={44} />
          </div>
          <div className="side-user-info">
            <strong>{user?.name}</strong>
            <span>{user?.email}</span>
          </div>
          <button className="icon-btn" onClick={doLogout} title={t('common.logout')} aria-label={t('common.logout')}>
            <NavIcon name="logout" />
          </button>
        </div>
      </aside>

      {menuOpen && <div className="side-scrim" onClick={() => setMenuOpen(false)} />}

      <div className="app-main">
        <header className="topbar">
          <button className="icon-btn only-mobile" onClick={() => setMenuOpen(true)} aria-label={t('nav.menu')}>
            <NavIcon name="menu" />
          </button>
          <Link to="/app" className="topbar-brand only-mobile">
            <Logo compact />
          </Link>
          <div className="topbar-spacer" />
          <ThemeToggle />
          <button className="lang-btn" onClick={toggleLang}>
            {lang === 'en' ? 'العربية' : 'English'}
          </button>
          <button className="icon-btn" onClick={toggleSound} title={t('common.sound')} aria-label={t('common.sound')}>
            <NavIcon name={soundOn ? 'sound' : 'mute'} />
          </button>
        </header>
        <main className="page">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
