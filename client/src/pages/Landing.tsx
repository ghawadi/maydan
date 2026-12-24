import { Link } from 'react-router-dom';
import { GAMES } from '../../../shared/games';
import { useI18n } from '../lib/i18n';
import { useAuth } from '../lib/auth';
import { CharacterAvatar, GameIcon, Logo, ThemeToggle } from '../components/ui';
import { SKINS } from '../../../shared/characters';
import { fxText } from '../game/types';

function TopBar() {
  const { t, lang, toggleLang, pick } = useI18n();
  const { user } = useAuth();
  return (
    <header className="landing-nav">
      <Link to="/" className="brand-link" aria-label={t('app.name')}>
        <Logo />
      </Link>
      <nav className="landing-links" aria-label="primary">
        <a href="#games">{t('landing.showcaseTitle').split('.')[0]}</a>
        <a href="#features">{t('landing.featuresTitle')}</a>
        <a href="#how">{t('landing.howTitle')}</a>
      </nav>
      <div className="landing-nav-actions">
        <ThemeToggle />
        <button className="lang-btn" onClick={toggleLang} aria-label={t('common.language')}>
          {lang === 'en' ? 'العربية' : 'English'}
        </button>
        {user ? (
          <Link to="/app" className="btn btn-ghost btn-sm">
            {t('nav.dashboard')}
          </Link>
        ) : (
          <Link to="/login" className="btn btn-ghost btn-sm hide-sm">
            {t('common.login')}
          </Link>
        )}
        <Link to={user ? '/host' : '/login?next=/host'} className="btn btn-primary btn-sm">
          {t('nav.host')}
        </Link>
      </div>
    </header>
  );
}

function HeroStage() {
  const { t, pick } = useI18n();
  const heroSkin = SKINS[2];
  return (
    <div className="hero-stage" aria-hidden="true">
      <div className="stage-grid" />
      <div className="stage-glow" />
      <div className="stage-pad pad-a" />
      <div className="stage-pad pad-b" />
      <div className="stage-hero h1">
        <CharacterAvatar skin={SKINS[0].id} teamColor="#2BE3A4" size={128} animated />
        <span className="mini-name" style={{ borderColor: '#2BE3A4' }}>
          {heroSkin.nameEn}
        </span>
      </div>
      <div className="stage-hero h2">
        <CharacterAvatar skin={SKINS[1].id} teamColor="#FF5D73" size={112} animated />
        <span className="mini-name" style={{ borderColor: '#FF5D73' }}>
          {SKINS[1].nameEn}
        </span>
      </div>
      <div className="stage-hero h3">
        <CharacterAvatar skin={SKINS[4].id} teamColor="#FF5D73" size={100} animated />
        <span className="mini-name" style={{ borderColor: '#FF5D73' }}>
          {SKINS[4].nameEn}
        </span>
      </div>
      <div className="stage-question">
        <div className="q-tag">{t('hud.question')} · 12s</div>
        <div className="q-text">What is the capital of Japan?</div>
        <div className="q-opts">
          <span>Seoul</span>
          <span className="q-right">Tokyo</span>
          <span>Kyoto</span>
          <span>Osaka</span>
        </div>
      </div>
      <div className="stage-badge b1">+10 ⚡</div>
      <div className="stage-badge b2">Super 100%</div>
      <div className="stage-score">
        <span className="sc-a">{t('hud.teamA')} 12</span>
        <span className="sc-b">{t('hud.teamB')} 9</span>
      </div>
      <span className="sr-only">{pick(fxText('super').en, fxText('super').ar)}</span>
    </div>
  );
}

export default function Landing() {
  const { t, pick, lang } = useI18n();
  const { user } = useAuth();

  const features: { icon: string; title: string; desc: string; accent: string }[] = [
    { icon: 'sheets', title: t('landing.f1.title'), desc: t('landing.f1.desc'), accent: '#2BE3A4' },
    { icon: 'lobby', title: t('landing.f2.title'), desc: t('landing.f2.desc'), accent: '#4DC3FF' },
    { icon: 'eye', title: t('landing.f3.title'), desc: t('landing.f3.desc'), accent: '#FFC857' },
    { icon: 'hero', title: t('landing.f4.title'), desc: t('landing.f4.desc'), accent: '#FF5D73' },
    { icon: 'map', title: t('landing.f5.title'), desc: t('landing.f5.desc'), accent: '#8B7CFF' },
    { icon: 'code', title: t('landing.f6.title'), desc: t('landing.f6.desc'), accent: '#FF4FD8' },
    { icon: 'sound', title: t('landing.f7.title'), desc: t('landing.f7.desc'), accent: '#2BE3A4' },
    { icon: 'globe', title: t('landing.f8.title'), desc: t('landing.f8.desc'), accent: '#4DC3FF' },
  ];

  const steps = [1, 2, 3, 4].map((n) => ({
    n,
    title: t(`landing.how${n}.title`),
    desc: t(`landing.how${n}.desc`),
  }));

  return (
    <div className="landing">
      <TopBar />
      <main>
        {/* Hero */}
        <section className="hero">
          <div className="hero-bg" aria-hidden="true">
            <span className="blob b1" />
            <span className="blob b2" />
            <span className="blob b3" />
          </div>
          <div className="container hero-inner">
            <div className="hero-copy">
              <span className="eyebrow">{t('landing.badge')}</span>
              <h1 className="hero-title">
                {t('landing.heroTitle1')} <span className="grad-text">{t('landing.heroTitle2')}</span>
              </h1>
              <p className="hero-sub">{t('landing.heroSub')}</p>
              <div className="hero-ctas">
                <Link to={user ? '/host' : '/login?next=/host'} className="btn btn-primary btn-lg">
                  {t('landing.ctaHost')}
                  <span className="btn-arrow">→</span>
                </Link>
                <Link to="/join" className="btn btn-outline btn-lg">
                  {t('landing.ctaJoin')}
                </Link>
              </div>
              <div className="hero-demo">
                <Link to="/login?demo=1" className="text-link">
                  {t('landing.ctaDemo')} →
                </Link>
              </div>
              <dl className="hero-stats">
                <div>
                  <dt>12</dt>
                  <dd>{t('landing.statGames')}</dd>
                </div>
                <div>
                  <dt>6</dt>
                  <dd>{t('landing.statUnique')}</dd>
                </div>
                <div>
                  <dt>2D + 3D</dt>
                  <dd>{t('landing.statEngines')}</dd>
                </div>
                <div>
                  <dt>AR / EN</dt>
                  <dd>{t('landing.statBilingual')}</dd>
                </div>
              </dl>
            </div>
            <div className="hero-visual">
              <HeroStage />
            </div>
          </div>
        </section>

        {/* Games */}
        <section id="games" className="section">
          <div className="container">
            <div className="section-head">
              <span className="eyebrow">{t('landing.statGames')}</span>
              <h2>{t('landing.showcaseTitle')}</h2>
              <p>{t('landing.showcaseSub')}</p>
            </div>
            <div className="game-grid">
              {GAMES.map((g) => {
                const fmt = g.teams === 'only' ? pick(t('landing.teams'), t('landing.teams')) : g.teams === 'none' ? t('landing.ffa') : t('landing.teamsOptional');
                return (
                  <article key={g.id} className={`game-card ${g.unique ? 'is-unique' : ''}`} style={{ ['--accent' as any]: g.accent, ['--accent2' as any]: g.accent2 }}>
                    <div className="game-card-top">
                      <GameIcon icon={g.icon} accent={g.accent} size={52} />
                      <div className="game-tags">
                        <span className={`pill pill-engine ${g.engine === '3d' ? 'e3d' : 'e2d'}`}>{g.engine === '3d' ? '3D' : '2D'}</span>
                        <span className="pill">{fmt}</span>
                      </div>
                    </div>
                    <h3>{pick(g.nameEn, g.nameAr)}</h3>
                    <p>{pick(g.descEn, g.descAr)}</p>
                    <div className="game-card-foot">
                      <span className={`pill pill-${g.unique ? 'unique' : 'classic'}`}>{g.unique ? t('landing.unique') : t('landing.inspired')}</span>
                      <span className="game-tagline">{pick(g.tagEn, g.tagAr)}</span>
                    </div>
                    <span className="game-card-glow" aria-hidden="true" />
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="section section-alt">
          <div className="container">
            <div className="section-head">
              <span className="eyebrow">Features</span>
              <h2>{t('landing.featuresTitle')}</h2>
              <p>{t('landing.featuresSub')}</p>
            </div>
            <div className="feature-grid">
              {features.map((f) => (
                <article key={f.icon + f.title} className="feature-card" style={{ ['--accent' as any]: f.accent }}>
                  <FeatureGlyph name={f.icon} color={f.accent} />
                  <h3>{f.title}</h3>
                  <p>{f.desc}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="section">
          <div className="container">
            <div className="section-head">
              <span className="eyebrow">How it works</span>
              <h2>{t('landing.howTitle')}</h2>
            </div>
            <ol className="steps-grid">
              {steps.map((s) => (
                <li key={s.n} className="step-card">
                  <span className="step-num">{String(s.n).padStart(2, '0')}</span>
                  <h3>{s.title}</h3>
                  <p>{s.desc}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* CTA */}
        <section className="section cta-section">
          <div className="container cta-band">
            <div className="cta-avatars" aria-hidden="true">
              {SKINS.slice(0, 4).map((s, i) => (
                <span key={s.id} className={`cta-av av-${i}`}>
                  <CharacterAvatar skin={s.id} teamColor={i % 2 === 0 ? '#2BE3A4' : '#FF5D73'} size={86} animated />
                </span>
              ))}
            </div>
            <h2>{t('landing.ctaTitle')}</h2>
            <p>{t('landing.ctaSub')}</p>
            <div className="hero-ctas center">
              <Link to={user ? '/host' : '/login?next=/host'} className="btn btn-primary btn-lg">
                {t('landing.ctaHost')}
              </Link>
              <Link to="/join" className="btn btn-outline btn-lg">
                {t('landing.ctaJoin')}
              </Link>
            </div>
          </div>
        </section>
      </main>
      <footer className="landing-footer">
        <div className="container footer-inner">
          <Logo />
          <p>
            {t('landing.footerNote')} · {lang === 'ar' ? 'ميدان' : 'Maydan'} © {new Date().getFullYear()}
          </p>
        </div>
      </footer>
    </div>
  );
}

function FeatureGlyph({ name, color }: { name: string; color: string }) {
  const paths: Record<string, React.ReactNode> = {
    sheets: (
      <>
        <rect x="5" y="4" width="22" height="24" rx="4" />
        <path d="M5 11h22M11 4v24M17 4v24M5 17h22" />
        <path d="M25 19l3 3 5-6" stroke={color} strokeWidth="3" />
      </>
    ),
    lobby: (
      <>
        <circle cx="12" cy="9" r="4" />
        <path d="M4 28c0-6 4-9 8-9s8 3 8 9" />
        <circle cx="24" cy="11" r="3" />
        <path d="M21 20c4 0 7 3 7 8" stroke={color} />
        <path d="M27 26l2 2 5-5" stroke={color} strokeWidth="3" />
      </>
    ),
    eye: (
      <>
        <path d="M3 16s5-9 13-9 13 9 13 9-5 9-13 9S3 16 3 16z" />
        <circle cx="16" cy="16" r="4.5" stroke={color} />
        <circle cx="16" cy="16" r="1.6" fill={color} stroke="none" />
      </>
    ),
    hero: (
      <>
        <circle cx="16" cy="8" r="4.5" />
        <path d="M8 28c0-7 3.5-11 8-11s8 4 8 11" />
        <path d="M24 6l3 4-3 4" stroke={color} />
        <path d="M16 20v8" stroke={color} strokeWidth="3" />
      </>
    ),
    map: (
      <>
        <path d="M4 7l8-3 8 3 8-3v21l-8 3-8-3-8 3z" />
        <path d="M12 4v21M20 7v21" />
        <circle cx="8" cy="18" r="1.6" fill={color} stroke="none" />
        <circle cx="24" cy="10" r="1.6" fill={color} stroke="none" />
      </>
    ),
    code: (
      <>
        <path d="M11 8L3 16l8 8M21 8l8 8-8 8" />
        <path d="M18 6l-4 20" stroke={color} />
      </>
    ),
    sound: (
      <>
        <path d="M4 12v8h5l7 6V6l-7 6z" />
        <path d="M21 11c2.5 2.8 2.5 7.2 0 10" stroke={color} />
        <path d="M25 7c4.5 4.8 4.5 13.2 0 18" stroke={color} />
      </>
    ),
    globe: (
      <>
        <circle cx="16" cy="16" r="12" />
        <path d="M4 16h24M16 4c-5 4-5 20 0 24M16 4c5 4 5 20 0 24" />
      </>
    ),
  };
  return (
    <span className="feature-glyph" style={{ color, background: `${color}18`, borderColor: `${color}33` }}>
      <svg viewBox="0 0 32 32" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {paths[name] || paths.code}
      </svg>
    </span>
  );
}
