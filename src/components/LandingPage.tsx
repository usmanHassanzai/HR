import { useEffect, useRef, useState, lazy, Suspense, type MouseEvent } from 'react';
import ThemeToggle from './ThemeToggle';
import ScorrWordmark from './ScorrWordmark';
import MobileAppDownload from './MobileAppDownload';
import {
  Trophy, CalendarCheck, Users, FileSpreadsheet, Bell,
  Shield, Check, ArrowRight, CreditCard,
  TrendingUp, Target, Award, Clock, Building2, Radio,
  Menu, X, KeyRound, Lock, Smartphone, Monitor,
  ClipboardList, MapPin, BarChart3, UserCog,
} from 'lucide-react';
import '../styles/landing.css';
import LandingHeroVisual from './LandingHeroVisual';
import {
  showStoreInstallCtas,
  WINDOWS_DESKTOP_VERSION,
} from '../utils/appStoreLinks';
import { formatPlanMoney, PRICING_PLANS } from '../utils/companyHelpers';

const Login = lazy(() => import('./Login'));

interface LandingPageProps {
  onLoginSuccess: (session: unknown) => void;
}

const FEATURES = [
  {
    icon: Target,
    title: 'KPI Weightage & Score',
    desc: 'Each month has its own score: a person’s KPI result plus team points. The current month stays private until its last day.',
    color: '#2dd4a8',
  },
  {
    icon: Trophy,
    title: 'Rewards & Points',
    desc: 'Gifts use this month’s weightage. Earlier leftover is included. There is no separate banked balance on the dashboard.',
    color: '#fbbf24',
  },
  {
    icon: CalendarCheck,
    title: 'Shifts & Automatic Attendance',
    desc: 'Office Wi-Fi or the office radius checks people in during the shift window. A shift ending does not sign anyone out.',
    color: '#38bdf8',
  },
  {
    icon: Radio,
    title: 'Live GPS & Office Networks',
    desc: 'Geofenced offices, live location for managers, and multi-network Wi-Fi matching so attendance stays accurate even when GPS drifts.',
    color: '#34d399',
  },
  {
    icon: Bell,
    title: 'Completion Emails',
    desc: 'When someone marks a KPI complete, email and in-app alerts go to their reporting manager and the person who assigned the task.',
    color: '#f87171',
  },
  {
    icon: KeyRound,
    title: 'Authenticator & Backup Codes',
    desc: 'Privileged roles enroll Google Authenticator or Microsoft Authenticator, save one-time backup codes, and can recover with login-email OTP if the device is lost.',
    color: '#0d9488',
  },
  {
    icon: Users,
    title: 'People & Scoreboards',
    desc: 'HR and admin see every score. Managers see their team. Each person sees their own result when the month opens.',
    color: '#38bdf8',
  },
  {
    icon: FileSpreadsheet,
    title: 'Reports & Export',
    desc: 'Export attendance and KPI snapshots for the month or year. Leadership gets clear period vs overall performance.',
    color: '#2dd4a8',
  },
  {
    icon: Shield,
    title: 'Company Isolation',
    desc: 'Each company is isolated with role-based dashboards (admin, HR, manager, employee) and secure cloud authentication.',
    color: '#94a3b8',
  },
];

const SECURITY_POINTS = [
  {
    icon: Smartphone,
    title: 'Authenticator app (TOTP)',
    desc: 'Admins, managers, HR, and employees enroll Google Authenticator or Microsoft Authenticator after sign-in. MFA is required on first sign-in per device.',
  },
  {
    icon: KeyRound,
    title: 'Trusted devices (up to 7 days)',
    desc: 'After a correct authenticator or backup code, optionally trust this device. Skip the code on that phone, laptop, or browser for up to 7 days (company-configurable). Always ask for platform owners.',
  },
  {
    icon: Lock,
    title: 'Backup codes & email recovery',
    desc: 'One-time backup codes and login-email OTP recovery if the phone is lost — then re-enroll MFA and save new codes.',
  },
  {
    icon: Clock,
    title: 'Sessions that stay through the shift',
    desc: 'Ending a shift does not sign anyone out. Scorr signs out after one hour without use, and any activity starts that hour again.',
  },
];

const CORE_CAPABILITIES = [
  { icon: Target, label: 'KPI Automation' },
  { icon: ClipboardList, label: 'Task Assignment' },
  { icon: MapPin, label: 'GPS Attendance' },
  { icon: Trophy, label: 'Rewards & Points' },
  { icon: TrendingUp, label: 'Performance Scoring' },
  { icon: UserCog, label: 'Employee Management' },
  { icon: CalendarCheck, label: 'Leave Management' },
  { icon: BarChart3, label: 'Reports & Analytics' },
];

const FEE_STEPS = [
  { icon: Clock, title: 'Start with a 3-day free trial', desc: 'Use the full platform for 3 days. No credit card required — register your company to begin.' },
  { icon: Users, title: 'Flat monthly price', desc: 'Starter is $34 for up to 10 people, Growth is $149 for up to 50, and Business is $279 for up to 100.' },
  { icon: CreditCard, title: 'Lower price per employee as you grow', desc: 'Starter is $3.40 per employee. Growth is $2.98. Business is $2.79. Larger organizations pay less per person.' },
  { icon: TrendingUp, title: 'Move up when the team grows', desc: 'Upgrade from Starter to Growth or Business when you pass the employee limit. The Scorr owner approves the paid plan after the trial.' },
  { icon: Award, title: 'Security included', desc: 'Authenticator MFA, trusted devices, backup codes, email recovery, 1-hour sessions, and company data isolation — included on every plan.' },
];

const MARQUEE_ITEMS = [
  'Score weightage', 'Team bonus', 'Office Wi-Fi', 'GPS attendance',
  'Authenticator MFA', 'Trusted devices', 'Windows', 'Linux', 'Android',
];

const TRUST_ITEMS = [
  '3-day free trial',
  'Authenticator MFA',
  'Trusted devices (7 days)',
  'Company data isolation',
  'Android + desktop auto-update',
  'iPhone native app',
  'Demo sandbox available',
];

function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && e.target.classList.add('landing-reveal--visible')),
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );
    el.querySelectorAll('.landing-reveal').forEach((node) => obs.observe(node));
    return () => obs.disconnect();
  }, []);
  return ref;
}

function AnimatedCounter({ target, suffix = '' }: { target: number; suffix?: string }) {
  // Final value on first paint (SSR + client) so Speed Index isn't held by counting.
  // Desktop-only count-up after mount; skip on mobile and prefers-reduced-motion.
  const [val, setVal] = useState(target);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const mobile = window.matchMedia('(max-width: 960px)').matches;
    if (reduceMotion || mobile) return;

    const el = ref.current;
    if (!el) return;

    let cancelled = false;
    let intervalId: ReturnType<typeof setInterval> | undefined;
    const obs = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting || cancelled) return;
      obs.disconnect();
      setVal(0);
      let start = 0;
      const step = target / 40;
      intervalId = setInterval(() => {
        start += step;
        if (start >= target) {
          setVal(target);
          if (intervalId) clearInterval(intervalId);
        } else {
          setVal(Math.floor(start));
        }
      }, 30);
    }, { threshold: 0.5 });
    obs.observe(el);
    return () => {
      cancelled = true;
      obs.disconnect();
      if (intervalId) clearInterval(intervalId);
    };
  }, [target]);

  return <span ref={ref}>{val}{suffix}</span>;
}

const AUTH_MODE_KEY = 'scorr-auth-mode';

function readSavedAuthMode(): 'login' | 'register' | null {
  try {
    const saved = sessionStorage.getItem(AUTH_MODE_KEY);
    if (saved === 'login' || saved === 'register') return saved;
  } catch {
    /* ignore */
  }
  return null;
}

function wantsAuthOnLoad(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const hash = window.location.hash.replace(/^#/, '').trim();
    if (hash === 'login' || hash === 'register') return true;
    const q = new URLSearchParams(window.location.search);
    return q.get('demo') === '1' || q.get('auth') === '1';
  } catch {
    return false;
  }
}

function initialAuthMode(): 'login' | 'register' {
  if (typeof window === 'undefined') return 'login';
  const hash = window.location.hash.replace(/^#/, '').trim();
  if (hash === 'register') return 'register';
  if (hash === 'login') return readSavedAuthMode() || 'login';
  return 'login';
}

export default function LandingPage({ onLoginSuccess }: LandingPageProps) {
  const [navScrolled, setNavScrolled] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>(initialAuthMode);
  /**
   * Always start false so SSR prerender matches the first client paint.
   * Deep-link auth (?demo=1 / #login) opens after mount.
   */
  const [authMounted, setAuthMounted] = useState(false);
  const [showDemoShortcuts, setShowDemoShortcuts] = useState(false);
  const revealRef = useReveal();

  useEffect(() => {
    if (!authMounted) return;
    try {
      sessionStorage.setItem(AUTH_MODE_KEY, authMode);
    } catch {
      /* ignore */
    }
    const next = authMode === 'register' ? '#register' : '#login';
    if (window.location.hash === next) return;
    try {
      const url = `${window.location.pathname}${window.location.search}${next}`;
      window.history.replaceState({ scorrLanding: authMode }, '', url);
    } catch {
      /* ignore */
    }
  }, [authMode, authMounted]);

  useEffect(() => {
    if (wantsAuthOnLoad()) setAuthMounted(true);
    try {
      setShowDemoShortcuts(new URLSearchParams(window.location.search).get('demo') === '1');
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const onScroll = () => setNavScrolled(window.scrollY > 24);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    document.body.style.overflow = mobileNavOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [mobileNavOpen]);

  const scrollTo = (id: string) => {
    setMobileNavOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  const openRegister = () => {
    setAuthMounted(true);
    setAuthMode('register');
    scrollTo('login');
    try {
      window.history.pushState({ scorrLanding: 'register' }, '', '#register');
    } catch {
      /* ignore */
    }
  };

  const openLogin = () => {
    setAuthMounted(true);
    setAuthMode('login');
    scrollTo('login');
    try {
      window.history.pushState({ scorrLanding: 'login' }, '', '#login');
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    const onPop = () => {
      const hash = window.location.hash.replace(/^#/, '');
      if (hash === 'login' || hash === 'register') {
        setAuthMounted(true);
        setAuthMode(hash === 'register' ? 'register' : 'login');
        scrollTo('login');
        return;
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navLinks = [
    { id: 'services', label: 'Services' },
    { id: 'how-it-works', label: 'How It Works' },
    { id: 'security', label: 'Security' },
    { id: 'pricing', label: 'Pricing' },
    { id: 'download-app', label: 'Downloads' },
    { id: 'login', label: 'Sign In' },
  ];

  const onSectionNav = (e: MouseEvent<HTMLAnchorElement>, id: string) => {
    e.preventDefault();
    scrollTo(id);
  };

  const onLoginNav = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    openLogin();
  };

  const onRegisterNav = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    openRegister();
  };

  return (
    <div className="landing" ref={revealRef}>
      <nav className={`landing-nav ${navScrolled ? 'landing-nav--scrolled' : ''}`}>
        <a href="https://scorr.walfia.ai/" className="landing-nav__home" aria-label="Scorr home">
          <ScorrWordmark className="landing-nav__logo" variant="header" />
        </a>
        <div className="landing-nav__links">
          {navLinks.filter((l) => l.id !== 'login').map((link) => (
            <a
              key={link.id}
              href={`#${link.id}`}
              onClick={(e) => onSectionNav(e, link.id)}
            >
              {link.label}
            </a>
          ))}
        </div>
        <div className="landing-nav__cta">
          <ThemeToggle compact />
          <a href="#login" className="btn btn-secondary btn-sm landing-nav__signin" onClick={onLoginNav}>
            Sign In
          </a>
          <a href="#login" className="btn btn-primary btn-sm landing-nav__register" onClick={onRegisterNav}>
            Register Company <ArrowRight size={14} />
          </a>
          <button
            type="button"
            className="landing-nav__menu-btn"
            aria-expanded={mobileNavOpen}
            aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMobileNavOpen((open) => !open)}
          >
            {mobileNavOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </nav>

      {mobileNavOpen && (
        <div className="landing-mobile-drawer landing-mobile-drawer--open">
          <button type="button" className="landing-mobile-drawer__backdrop" aria-label="Close menu" onClick={() => setMobileNavOpen(false)} />
          <aside className="landing-mobile-drawer__panel">
            <div className="landing-mobile-drawer__head">
              <span className="landing-mobile-drawer__eyebrow">Scorr</span>
              <strong>Explore the platform</strong>
            </div>
            <nav className="landing-mobile-drawer__nav">
              {navLinks.map((link) => (
                <a
                  key={link.id}
                  href={`#${link.id}`}
                  onClick={(e) => {
                    if (link.id === 'login') onLoginNav(e);
                    else onSectionNav(e, link.id);
                  }}
                >
                  {link.label}
                </a>
              ))}
            </nav>
            <div className="landing-mobile-drawer__actions">
              <a href="#login" className="btn btn-secondary" onClick={onLoginNav}>Sign In</a>
              <a href="#login" className="btn btn-primary" onClick={onRegisterNav}>
                Register Company <Building2 size={15} />
              </a>
            </div>
          </aside>
        </div>
      )}

      <section className="landing-hero">
        <div className="landing-hero__bg">
          <div className="landing-grid-bg" />
          <div className="landing-orb landing-orb--1" />
          <div className="landing-orb landing-orb--2" />
          <div className="landing-orb landing-orb--3" />
        </div>
        <div className="landing-hero__inner">
          <div>
            <div className="landing-hero__badge">
              <Shield size={14} /> Authenticator MFA · Trusted devices · 3-day free trial
            </div>
            <h1 className="landing-hero__title">
              Scores, attendance, and secure access <span>in one place</span>
            </h1>
            <p className="landing-hero__desc">
              Scorr gives every company a private workspace for monthly scores, office attendance,
              and authenticator sign-in — on the web, Windows, Linux, and Android.
            </p>
            <div className="landing-hero__actions">
              <a href="#login" className="btn btn-primary" onClick={onRegisterNav}>
                Start free trial <ArrowRight size={16} />
              </a>
              {showStoreInstallCtas() && (
                <a
                  href="#download-windows"
                  className="btn btn-secondary"
                  onClick={(e: MouseEvent<HTMLAnchorElement>) => onSectionNav(e, 'download-windows')}
                >
                  <Monitor size={16} /> Download Windows {WINDOWS_DESKTOP_VERSION}
                </a>
              )}
              <a href="#login" className="btn btn-secondary" onClick={onLoginNav}>
                Sign In
              </a>
            </div>
            {showStoreInstallCtas() && (
              <p className="landing-hero__more">
                <a href="#download-app" onClick={(e) => onSectionNav(e, 'download-app')}>
                  Also for Linux, Android, and iPhone
                </a>
              </p>
            )}
            <div className="landing-trust-bar">
              {TRUST_ITEMS.map((item) => (
                <span key={item}><Check size={14} /> {item}</span>
              ))}
            </div>
            <div className="landing-hero__stats">
              <div>
                <div className="landing-stat__value"><AnimatedCounter target={3} /></div>
                <div className="landing-stat__label">Day Free Trial</div>
              </div>
              <div>
                <div className="landing-stat__value"><AnimatedCounter target={4} /></div>
                <div className="landing-stat__label">Roles</div>
              </div>
              <div>
                <div className="landing-stat__value">90</div>
                <div className="landing-stat__label">Score to earn bonus</div>
              </div>
            </div>
          </div>

          <div className="landing-hero__visual" aria-hidden>
            <LandingHeroVisual />
          </div>
        </div>
      </section>

      <div className="landing-marquee-wrap">
        <div className="landing-marquee">
          {MARQUEE_ITEMS.map((item) => (
            <span key={item}>{item}</span>
          ))}
        </div>
      </div>

      <section id="services" className="landing-section">
        <div className="landing-section__header landing-reveal">
          <div className="landing-section__eyebrow">What We Offer</div>
          <h2 className="landing-section__title">Built for how teams work now</h2>
          <p>
            Clear KPI math, automatic office attendance, completion emails, and authenticator security —
            so admins, managers, and employees stay aligned without spreadsheet chaos.
          </p>
        </div>
        <div className="landing-features">
          {FEATURES.map((f, i) => (
            <div key={f.title} className={`landing-feature landing-reveal landing-reveal--delay-${(i % 3) + 1}`}>
              <div className="landing-feature__icon" style={{ background: `${f.color}18`, color: f.color }}>
                <f.icon size={22} />
              </div>
              <h3>{f.title}</h3>
              <p>{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="how-it-works" className="landing-section landing-section--wide landing-section--alt">
        <div className="landing-section__header landing-reveal">
          <div className="landing-section__eyebrow">Workflow</div>
          <h2 className="landing-section__title">How Scorr works</h2>
          <p>Register your company, secure every login, then run a clean performance and attendance loop.</p>
        </div>
        <div className="landing-steps" style={{ maxWidth: 1200, margin: '0 auto' }}>
          {[
            { n: 1, title: 'Register & verify', desc: 'Create the company and confirm email. The 3-day free trial starts immediately — no approval wait.' },
            { n: 2, title: 'Secure the account', desc: 'Enroll an authenticator, save backup codes, and optionally trust this device for up to 7 days — required for privileged roles.' },
            { n: 3, title: 'Assign & deliver', desc: 'Managers assign weighted KPIs. Staff set up automatic attendance once (GPS + office Wi-Fi), work overnight shifts, and mark tasks complete.' },
            { n: 4, title: 'Score and reward', desc: 'HR sets the department mix. Scores combine personal KPIs and team points. Gifts redeem from this month’s weightage.' },
          ].map((s, i) => (
            <div key={s.n} className={`landing-step landing-reveal landing-reveal--delay-${i + 1}`}>
              <div className="landing-step__num">{s.n}</div>
              <h4>{s.title}</h4>
              <p>{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="security" className="landing-section">
        <div className="landing-section__header landing-reveal">
          <div className="landing-section__eyebrow">Security &amp; credentials</div>
          <h2 className="landing-section__title">Sign-in that protects the whole company</h2>
          <p>
            Password alone is not enough. Scorr asks for an authenticator on a new device,
            can trust that device for up to 7 days, and signs people out after an hour without use.
            A shift ending does not end the session.
          </p>
        </div>
        <div className="landing-features landing-features--security">
          {SECURITY_POINTS.map((item, i) => (
            <div key={item.title} className={`landing-feature landing-reveal landing-reveal--delay-${(i % 3) + 1}`}>
              <div className="landing-feature__icon" style={{ background: 'rgba(13,148,136,0.12)', color: '#0d9488' }}>
                <item.icon size={22} />
              </div>
              <h3>{item.title}</h3>
              <p>{item.desc}</p>
            </div>
          ))}
        </div>
        <div className="landing-security-note landing-reveal">
          <Lock size={18} />
          <div>
            <strong>What you need to sign in</strong>
            <span>
              Company email and password, plus an authenticator or backup code on a new device.
              Trusted devices skip the code until they expire. Lost the phone? Recover by email, then enroll again.
            </span>
          </div>
        </div>
      </section>

      <section id="capabilities" className="landing-section">
        <div className="landing-section__header landing-reveal">
          <div className="landing-section__eyebrow">Included on every plan</div>
          <h2 className="landing-section__title">Additional features to highlight</h2>
          <p>These are the main selling points. Starter, Growth, and Business include every one of them. Only the employee limit changes.</p>
        </div>
        <div className="landing-capabilities landing-reveal">
          <h3>SCORR Core Capabilities</h3>
          <ul>
            {CORE_CAPABILITIES.map((item) => (
              <li key={item.label}>
                <item.icon size={18} />
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="pricing" className="landing-section landing-section--alt">
        <div className="landing-section__header landing-reveal">
          <div className="landing-section__eyebrow">Pricing</div>
          <h2 className="landing-section__title">Revised international pricing</h2>
          <p>
            Each plan is a flat monthly price. Larger organizations pay less per employee.
            Every new company still starts with a <strong>3-day free trial</strong>.
          </p>
        </div>
        <div className="landing-pricing">
          {PRICING_PLANS.map((plan, i) => (
            <div
              key={plan.id}
              className={`landing-price-card landing-reveal landing-reveal--delay-${i + 1} ${plan.popular ? 'landing-price-card--featured' : ''}`}
            >
              <h3 className="landing-price-card__name">{plan.name}</h3>
              <div className="landing-price-card__amount">
                {formatPlanMoney(plan.monthly)}<small>/month</small>
              </div>
              <p className="landing-price-card__limit">Up to {plan.employeeLimit} employees</p>
              <p className="landing-price-card__unit">{formatPlanMoney(plan.perEmployee)} per employee</p>
              <p className="landing-price-card__included">All core capabilities included</p>
              {plan.popular && <span className="landing-price-card__badge">Most Popular</span>}
              <a
                href="#login"
                className={`btn ${plan.popular ? 'btn-primary' : 'btn-secondary'}`}
                style={{ width: '100%', marginTop: '1.25rem' }}
                onClick={onRegisterNav}
              >
                Start 3-day trial
              </a>
            </div>
          ))}
        </div>
        <div className="landing-price-summary landing-reveal">
          <h3>Pricing summary</h3>
          <table>
            <thead>
              <tr>
                <th>Plan</th>
                <th>Employee limit</th>
                <th>Monthly price</th>
              </tr>
            </thead>
            <tbody>
              {PRICING_PLANS.map((plan) => (
                <tr key={plan.id}>
                  <td>{plan.name}</td>
                  <td>{plan.employeeLimit}</td>
                  <td>{formatPlanMoney(plan.monthly)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="fees" className="landing-fees">
        <div className="landing-fees__grid">
          <div className="landing-reveal">
            <div className="landing-section__eyebrow">Billing & Fees</div>
            <h2 className="landing-section__title landing-section__title--left">How our fee process works</h2>
            <p className="landing-fees__intro">
              No surprises. Choose Starter, Growth, or Business after a <strong>3-day free trial</strong>. The monthly price is fixed, and the per-employee price drops on the larger plans.
            </p>
            <div className="landing-fees__highlight">
              <strong>Each month keeps its own score.</strong>
              <p>
                Gifts use this month’s weightage, and earlier leftover is included.
                People see their own current-month score on the last day of the month.
              </p>
            </div>
          </div>
          <div>
            {FEE_STEPS.map((step, i) => (
              <div key={step.title} className={`landing-fee-item landing-reveal landing-reveal--delay-${(i % 3) + 1}`}>
                <div className="landing-fee-item__icon"><step.icon size={18} /></div>
                <div>
                  <strong>{step.title}</strong>
                  <p>{step.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <MobileAppDownload />

      <section id="login" className="landing-login-section">
        <div className={`landing-login-grid ${authMode === 'register' ? 'landing-login-grid--register' : ''}`}>
          <div className="landing-reveal">
            <div className="landing-section__eyebrow">Get Started</div>
            <h2 className="landing-section__title landing-section__title--left">
              {authMode === 'register' ? 'Register your company' : 'Sign in to Scorr'}
            </h2>
            <p className="landing-login-copy">
              {authMode === 'register' ? (
                <>Create your company in two short steps. Verify your email and start a <strong>3-day free trial</strong> — then enroll authenticator MFA, add people, shifts, and KPIs.</>
              ) : (
                <>Access your company dashboard at <strong className="landing-accent-text">scorr.walfia.ai</strong>. Use your company credentials plus authenticator (or a backup code). Demo sandbox available below.</>
              )}
            </p>
            <ul className="landing-login-list">
              {(authMode === 'register'
                ? [
                    'Company name, admin email, phone & password',
                    'Verify email with a 6-digit code',
                    'Enroll authenticator & save backup codes',
                    'Guided setup: people, shifts, KPIs',
                  ]
                : [
                    'Password + authenticator code (or backup code)',
                    'Email OTP recovery if the device is lost',
                    'Employee — KPIs, attendance & rewards',
                    'Manager / Admin — assign tasks, approvals & reports',
                  ]
              ).map((t) => (
                <li key={t}><Check size={16} /> {t}</li>
              ))}
            </ul>
            <div className="landing-login-promo">
              <Clock size={18} />
              <div>
                <strong>3-day free subscription</strong>
                <span>Full platform access for new company registrations — no credit card required to start.</span>
              </div>
            </div>
          </div>
          <div className="landing-login-card-wrap landing-reveal landing-reveal--delay-2">
            {authMounted ? (
              <Suspense fallback={<div style={{ minHeight: 280 }} aria-hidden />}>
                <Login
                  onLoginSuccess={onLoginSuccess}
                  embedded
                  enableCompanyRegister
                  authMode={authMode}
                  onAuthModeChange={setAuthMode}
                  showDemoShortcuts={showDemoShortcuts && authMode === 'login'}
                  demoSectionLabel="3-day demo sandbox"
                />
              </Suspense>
            ) : (
              <div
                className="landing-auth-gate"
                style={{
                  minHeight: 280,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  gap: '0.75rem',
                  padding: '1.5rem',
                }}
              >
                <a href="#login" className="btn btn-primary" onClick={onLoginNav}>
                  Sign In
                </a>
                <a href="#login" className="btn btn-secondary" onClick={onRegisterNav}>
                  Register Company
                </a>
              </div>
            )}
          </div>
        </div>
      </section>

      <footer className="landing-footer">
        <div className="landing-footer__inner">
          <div className="landing-footer__brand">
            <ScorrWordmark className="landing-footer__logo" variant="header" />
            <p>Performance, attendance, rewards, and authenticator-secured access for modern HR teams.</p>
          </div>
          <div className="landing-footer__links">
            <a href="#security" onClick={(e) => onSectionNav(e, 'security')}>Security</a>
            <a href="#pricing" onClick={(e) => onSectionNav(e, 'pricing')}>Pricing</a>
            <a href="#login" onClick={onRegisterNav}>Register Company</a>
            <a href="#login" onClick={onLoginNav}>Sign In</a>
            <a href="/privacy">Privacy Policy</a>
            <a href="/delete-account">Delete account</a>
            <a href="https://walfia.ai" target="_blank" rel="noreferrer">Walfia</a>
          </div>
        </div>
        <p className="landing-footer__copy">
          © {new Date().getFullYear()} Scorr · <a href="https://scorr.walfia.ai">scorr.walfia.ai</a>
        </p>
      </footer>
    </div>
  );
}
