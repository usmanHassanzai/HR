import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import {
  Building2, Loader2, AlertCircle, ArrowLeft, ArrowRight, Mail, Phone, CheckCircle2,
} from 'lucide-react';
import {
  INDUSTRY_OPTIONS,
  PAYONEER_ACCOUNT,
  PRICING_PLANS,
  createSubscriptionToken,
  formatPlanMoney,
  isSubscriptionToken,
  notifyPlatformOwnerOfRegistration,
  type CompanyRegistrationForm,
} from '../utils/companyHelpers';
import { sendSignupOtp, verifySignupOtp } from '../utils/signupOtp';
import { getAuthEmailRedirectTo } from '../utils/authDeepLink';
import PasswordField from './PasswordField';
import TimeZonePicker from './TimeZonePicker';
import { suggestBrowserTimeZone } from '../utils/ianaTimezones';
import { readSessionJson, removeSessionKey, writeSessionJson } from '../utils/persistedUiState';
import { clearUserSignedOut, markUserSignedOut } from '../utils/explicitSignOut';
import '../styles/company-register.css';

interface CompanyRegisterProps {
  onBack: () => void;
  onRegistered: () => void;
  onSession?: (session: unknown) => void;
  embedded?: boolean;
}

const INITIAL: CompanyRegistrationForm = {
  companyName: '',
  industry: '',
  employeeCount: '',
  fullName: '',
  phone: '',
  email: '',
  password: '',
  confirmPassword: '',
  timezone: suggestBrowserTimeZone() || '',
  planId: '',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PAYMENT_METHOD = 'payoneer';
const REGISTER_DRAFT_KEY = 'scorr-register-draft';

type RegisterDraft = {
  form: CompanyRegistrationForm;
  step: 1 | 2;
  industrySelect: string;
  phase: 'form' | 'verify';
  subscriptionToken: string;
};

function loadRegisterDraft(): RegisterDraft | null {
  const draft = readSessionJson<RegisterDraft>(REGISTER_DRAFT_KEY);
  if (!draft?.form) return null;
  return draft;
}

function phoneDigits(value: string): string {
  return value.replace(/\D/g, '');
}

function Hint({ error, ok }: { error?: string; ok?: string }) {
  if (error) return <em className="company-register__hint company-register__hint--err">{error}</em>;
  if (ok) return <em className="company-register__hint company-register__hint--ok">{ok}</em>;
  return null;
}

export default function CompanyRegister({ onBack, onSession, embedded = false }: CompanyRegisterProps) {
  const [draft] = useState(loadRegisterDraft);
  const [form, setForm] = useState<CompanyRegistrationForm>(draft?.form ? { ...INITIAL, ...draft.form } : INITIAL);
  const [step, setStep] = useState<1 | 2>(draft?.step === 2 ? 2 : 1);
  const [touched, setTouched] = useState<Partial<Record<keyof CompanyRegistrationForm, boolean>>>({});
  const [industrySelect, setIndustrySelect] = useState(draft?.industrySelect || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [phase, setPhase] = useState<'form' | 'verify'>(draft?.phase === 'verify' ? 'verify' : 'form');
  const [otp, setOtp] = useState('');
  const [otpHint, setOtpHint] = useState('');
  const [subscriptionToken, setSubscriptionToken] = useState(draft?.subscriptionToken || '');

  useEffect(() => {
    const empty = !form.companyName && !form.fullName && !form.email && !form.phone && !form.password && !form.planId;
    if (empty && phase === 'form' && step === 1) {
      removeSessionKey(REGISTER_DRAFT_KEY);
      return;
    }
    writeSessionJson(REGISTER_DRAFT_KEY, {
      form,
      step,
      industrySelect,
      phase,
      subscriptionToken,
    } satisfies RegisterDraft);
  }, [form, step, industrySelect, phase, subscriptionToken]);

  const set = <K extends keyof CompanyRegistrationForm>(key: K, value: CompanyRegistrationForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const blur = (key: keyof CompanyRegistrationForm) => {
    setTouched((prev) => ({ ...prev, [key]: true }));
  };

  const presetIndustries = INDUSTRY_OPTIONS.filter((o) => o !== 'Other');
  const industryIsOther = industrySelect === 'Other';

  const fieldErrors = useMemo(() => {
    const e: Partial<Record<keyof CompanyRegistrationForm, string>> = {};
    if (form.companyName.trim().length > 0 && form.companyName.trim().length < 2) {
      e.companyName = 'Enter the full company name.';
    }
    if (form.fullName.trim().length > 0 && form.fullName.trim().length < 2) {
      e.fullName = 'Enter your name.';
    }
    if (form.email.trim()) {
      if (!EMAIL_RE.test(form.email.trim())) e.email = 'Enter a valid work email.';
    }
    if (form.phone.trim() && phoneDigits(form.phone).length < 7) {
      e.phone = 'Enter a valid phone number.';
    }
    if (form.password) {
      if (form.password.length < 6) e.password = 'Use at least 6 characters.';
    }
    if (form.confirmPassword && form.confirmPassword !== form.password) {
      e.confirmPassword = 'Passwords do not match.';
    }
    if (industryIsOther && industrySelect === 'Other' && !form.industry.trim() && touched.industry) {
      e.industry = 'Type your industry, or pick one from the list.';
    }
    if (touched.timezone && !form.timezone.trim()) {
      e.timezone = 'Pick your company time zone.';
    }
    return e;
  }, [form, industryIsOther, industrySelect, touched.industry, touched.timezone]);

  const show = (key: keyof CompanyRegistrationForm) => (touched[key] ? fieldErrors[key] : undefined);

  const step1Ready =
    form.companyName.trim().length >= 2
    && form.fullName.trim().length >= 2
    && EMAIL_RE.test(form.email.trim())
    && phoneDigits(form.phone).length >= 7
    && form.password.length >= 6
    && form.password === form.confirmPassword
    && form.timezone.trim().length > 0
    && !fieldErrors.companyName
    && !fieldErrors.email
    && !fieldErrors.phone
    && !fieldErrors.password
    && !fieldErrors.confirmPassword
    && !fieldErrors.timezone;

  const onIndustrySelectChange = (value: string) => {
    setIndustrySelect(value);
    if (value === 'Other') set('industry', '');
    else set('industry', value);
  };

  const goStep2 = () => {
    setTouched({
      companyName: true,
      fullName: true,
      email: true,
      phone: true,
      password: true,
      confirmPassword: true,
      timezone: true,
    });
    if (!step1Ready) return;
    setStep(2);
    setError('');
  };

  const finishLogin = async (session: unknown) => {
    removeSessionKey(REGISTER_DRAFT_KEY);
    try {
      sessionStorage.removeItem('scorr-auth-mode');
    } catch {
      /* ignore */
    }
    const { markPortalSessionStart } = await import('../utils/usePortalSessionGuard');
    if (session && onSession) {
      clearUserSignedOut();
      markPortalSessionStart(true);
      onSession(session);
      return;
    }
    clearUserSignedOut();
    const { data } = await supabase.auth.signInWithPassword({
      email: form.email.trim(),
      password: form.password,
    });
    if (!data.session) markUserSignedOut();
    if (data.session && onSession) {
      markPortalSessionStart(true);
      onSession(data.session);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 1) {
      goStep2();
      return;
    }
    if (industryIsOther && !form.industry.trim()) {
      setTouched((t) => ({ ...t, industry: true }));
      return;
    }
    const plan = PRICING_PLANS.find((item) => item.id === form.planId);
    if (!plan) return;

    const token = isSubscriptionToken(subscriptionToken) ? subscriptionToken : createSubscriptionToken();
    setSubscriptionToken(token);
    const employeeCount = `Up to ${plan.employeeLimit} employees`;

    setLoading(true);
    setError('');
    try {
      const { data, error: signupError } = await supabase.auth.signUp({
        email: form.email.trim(),
        password: form.password,
        options: {
          emailRedirectTo: getAuthEmailRedirectTo(),
          data: {
            full_name: form.fullName.trim(),
            company_name: form.companyName.trim(),
            registration_type: 'company',
            phone: form.phone.trim(),
            industry: form.industry,
            employee_count: employeeCount,
            subscription_plan: 'trial',
            intended_plan: plan.id,
            payment_method: PAYMENT_METHOD,
            subscription_token: token,
            notes: `${plan.name} order: up to ${plan.employeeLimit} employees, ${formatPlanMoney(plan.monthly)}/month. Subscription token ${token}.`,
            timezone: form.timezone.trim(),
          },
        },
      });
      if (signupError) throw signupError;

      await notifyPlatformOwnerOfRegistration({
        ...form,
        employeeCount,
        planId: plan.id,
      }, token);

      if (data.session) {
        await finishLogin(data.session);
        return;
      }

      await sendSignupOtp(form.email.trim());
      setOtpHint(`We sent a 6-digit code to ${form.email.trim()}.`);
      setPhase('verify');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const trimmed = otp.replace(/\s/g, '');
      const { data: otpData, error: otpErr } = await supabase.auth.verifyOtp({
        email: form.email.trim(),
        token: trimmed,
        type: 'signup',
      });
      if (!otpErr && otpData.session) {
        await finishLogin(otpData.session);
        return;
      }
      await verifySignupOtp(form.email.trim(), trimmed);
      await finishLogin(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not verify that code.');
    } finally {
      setLoading(false);
    }
  };

  const resendCode = async () => {
    setLoading(true);
    setError('');
    try {
      await sendSignupOtp(form.email.trim());
      setOtpHint('A new code is on the way.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not resend the code.');
    } finally {
      setLoading(false);
    }
  };

  const wrapClass = `${embedded ? '' : 'glass-panel '}company-register${embedded ? ' company-register--embedded' : ''}`;

  if (phase === 'verify') {
    return (
      <div className={wrapClass}>
        <div className="company-register__head">
          <div className="company-register__head-icon"><Mail size={22} /></div>
          <div>
            <p className="company-register__progress">Verify email</p>
            <h2 className="company-register__title">Enter your code</h2>
            <p className="company-register__intro">{otpHint}</p>
            {subscriptionToken && (
              <p className="company-register__token">
                Subscription token
                {form.planId && (
                  <span>
                    {PRICING_PLANS.find((item) => item.id === form.planId)?.name}
                    {' · '}
                    {formatPlanMoney(PRICING_PLANS.find((item) => item.id === form.planId)?.monthly || 0)} per month
                  </span>
                )}
                <strong>{subscriptionToken}</strong>
                We also emailed this token and the amount. Use the token as the payment reference.
              </p>
            )}
          </div>
        </div>
        {error && (
          <div className="company-register__banner"><AlertCircle size={16} /> {error}</div>
        )}
        <form onSubmit={handleVerify}>
          <label className="company-register__field">
            <span>6-digit code</span>
            <input
              className="input-field company-register__otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              autoFocus
            />
          </label>
          <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: '1rem' }} disabled={loading || otp.length !== 6}>
            {loading ? <><Loader2 size={16} className="animate-spin" /> Verifying…</> : 'Verify and continue'}
          </button>
          <button type="button" className="btn btn-secondary" style={{ width: '100%', marginTop: '0.5rem' }} disabled={loading} onClick={() => void resendCode()}>
            Resend code
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className={wrapClass}>
      {!embedded && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onBack} style={{ marginBottom: '1rem' }}>
          <ArrowLeft size={14} /> Back
        </button>
      )}

      <div className="company-register__head">
        <div className="company-register__head-icon"><Building2 size={22} /></div>
        <div>
          <p className="company-register__progress">Step {step} of 2</p>
          <h2 className="company-register__title">
            {step === 1 ? 'Create your company account' : 'A bit about your team'}
          </h2>
          <p className="company-register__intro">
            {step === 1
              ? 'Takes about a minute. Your organization starts a 3-day free trial immediately. When it ends, pay to continue — Scorr opens again after the platform owner approves it.'
              : 'Select the order for your number of employees. Payoneer is the payment method, and Scorr creates the subscription token for that order.'}
          </p>
        </div>
      </div>

      <ol className="company-register__steps" aria-label="Registration progress">
        <li className={step === 1 ? 'is-active' : 'is-done'}>Account</li>
        <li className={step === 2 ? 'is-active' : ''}>Company</li>
      </ol>

      {error && (
        <div className="company-register__banner"><AlertCircle size={16} /> {error}</div>
      )}

      <form onSubmit={handleSubmit}>
        {step === 1 && (
          <div className="company-register__grid">
            <label className="company-register__field" style={{ gridColumn: '1 / -1' }}>
              <span>Company name *</span>
              <input
                className={`input-field${show('companyName') ? ' is-invalid' : ''}`}
                value={form.companyName}
                onChange={(e) => set('companyName', e.target.value)}
                onBlur={() => blur('companyName')}
                placeholder="Acme Corporation"
                autoComplete="organization"
              />
              <Hint error={show('companyName')} ok={form.companyName.trim().length >= 2 ? 'Looks good' : undefined} />
            </label>
            <label className="company-register__field" style={{ gridColumn: '1 / -1' }}>
              <span>Your name *</span>
              <input
                className={`input-field${show('fullName') ? ' is-invalid' : ''}`}
                value={form.fullName}
                onChange={(e) => set('fullName', e.target.value)}
                onBlur={() => blur('fullName')}
                placeholder="Jane Doe"
                autoComplete="name"
              />
              <Hint error={show('fullName')} />
            </label>
            <label className="company-register__field" style={{ gridColumn: '1 / -1' }}>
              <span>Company time zone *</span>
              <TimeZonePicker
                value={form.timezone}
                onChange={(tz) => {
                  set('timezone', tz);
                  blur('timezone');
                }}
                placeholder="Suggested from your browser — search to change"
              />
              <Hint
                error={show('timezone')}
                ok={form.timezone ? `Attendance dates use ${form.timezone}` : undefined}
              />
            </label>
            <label className="company-register__field">
              <span><Mail size={12} /> Admin email *</span>
              <input
                className={`input-field${show('email') ? ' is-invalid' : ''}`}
                type="email"
                value={form.email}
                onChange={(e) => set('email', e.target.value)}
                onBlur={() => blur('email')}
                placeholder="admin@company.com"
                autoComplete="email"
              />
              <Hint error={show('email')} ok={EMAIL_RE.test(form.email.trim()) ? 'Valid email' : undefined} />
            </label>
            <label className="company-register__field">
              <span><Phone size={12} /> Phone *</span>
              <input
                className={`input-field${show('phone') ? ' is-invalid' : ''}`}
                type="tel"
                value={form.phone}
                onChange={(e) => set('phone', e.target.value)}
                onBlur={() => blur('phone')}
                placeholder="+92 300 1234567"
                autoComplete="tel"
              />
              <Hint error={show('phone')} ok={phoneDigits(form.phone).length >= 7 ? 'Looks good' : undefined} />
            </label>
            <label className="company-register__field">
              <span>Password *</span>
              <PasswordField
                className={`input-field${show('password') ? ' is-invalid' : ''}`}
                value={form.password}
                onChange={(e) => set('password', e.target.value)}
                onBlur={() => blur('password')}
                placeholder="At least 6 characters"
                autoComplete="new-password"
              />
              <Hint error={show('password')} ok={form.password.length >= 6 ? 'Strong enough' : undefined} />
            </label>
            <label className="company-register__field">
              <span>Confirm password *</span>
              <PasswordField
                className={`input-field${show('confirmPassword') ? ' is-invalid' : ''}`}
                value={form.confirmPassword}
                onChange={(e) => set('confirmPassword', e.target.value)}
                onBlur={() => blur('confirmPassword')}
                placeholder="Repeat password"
                autoComplete="new-password"
              />
              <Hint
                error={show('confirmPassword')}
                ok={form.confirmPassword.length > 0 && form.password === form.confirmPassword ? 'Passwords match' : undefined}
              />
            </label>
          </div>
        )}

        {step === 2 && (
          <div className="company-register__grid">
            <label className="company-register__field">
              <span>Industry <small>(optional)</small></span>
              <select
                className="input-field"
                value={industrySelect}
                onChange={(e) => onIndustrySelectChange(e.target.value)}
              >
                <option value="">Select industry</option>
                {presetIndustries.map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
                <option value="Other">Other</option>
              </select>
            </label>
            {industryIsOther && (
              <label className="company-register__field">
                <span>Your industry</span>
                <input
                  className="input-field"
                  value={form.industry}
                  onChange={(e) => set('industry', e.target.value)}
                  onBlur={() => blur('industry')}
                  placeholder="e.g. Construction"
                />
                <Hint error={show('industry')} />
              </label>
            )}
            <div className="company-register__pricing">
              <p className="company-register__pricing-lead">
                Number of employees sets the order. Each price includes every core capability.
              </p>
              <div className="company-register__plans" role="radiogroup" aria-label="Employee order">
                {PRICING_PLANS.map((plan) => {
                  const selected = form.planId === plan.id;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`company-register__plan${selected ? ' is-selected' : ''}${plan.popular ? ' is-popular' : ''}`}
                      onClick={() => {
                        set('planId', plan.id);
                        set('employeeCount', `Up to ${plan.employeeLimit} employees`);
                        setSubscriptionToken((current) => (isSubscriptionToken(current) ? current : createSubscriptionToken()));
                      }}
                    >
                      {plan.popular && <em className="company-register__plan-badge">Most Popular</em>}
                      <strong>{formatPlanMoney(plan.monthly)}<small>/month</small></strong>
                      <span>Up to {plan.employeeLimit} employees</span>
                      <span>{formatPlanMoney(plan.perEmployee)} per employee</span>
                      <span className="company-register__plan-included">All core capabilities included</span>
                      <span className="company-register__plan-name">{plan.name}</span>
                    </button>
                  );
                })}
              </div>
              <table className="company-register__price-table">
                <caption>Pricing summary</caption>
                <thead>
                  <tr>
                    <th>Plan</th>
                    <th>Employee limit</th>
                    <th>Monthly price</th>
                  </tr>
                </thead>
                <tbody>
                  {PRICING_PLANS.map((plan) => (
                    <tr key={plan.id} className={form.planId === plan.id ? 'is-selected' : undefined}>
                      <td>{plan.name}</td>
                      <td>{plan.employeeLimit}</td>
                      <td>{formatPlanMoney(plan.monthly)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="company-register__pay">
                <span>Payment method</span>
                <strong>{PAYONEER_ACCOUNT.method}</strong>
                <p>
                  {form.planId
                    ? 'This token and the subscription amount are emailed to you. Pay this account and put the token in the payment reference.'
                    : 'Select an employee order above. Payment is collected on this Payoneer account.'}
                </p>
                {form.planId && isSubscriptionToken(subscriptionToken) && (
                  <p className="company-register__token">
                    Subscription token · {formatPlanMoney(PRICING_PLANS.find((item) => item.id === form.planId)?.monthly || 0)} per month
                    <strong>{subscriptionToken}</strong>
                  </p>
                )}
                <dl className="company-register__account">
                  <div>
                    <dt>Account holder</dt>
                    <dd>{PAYONEER_ACCOUNT.accountHolder}</dd>
                  </div>
                  <div>
                    <dt>Bank</dt>
                    <dd>{PAYONEER_ACCOUNT.bankName} ({PAYONEER_ACCOUNT.bankCode}) · {PAYONEER_ACCOUNT.currency}</dd>
                  </div>
                  <div>
                    <dt>Account type</dt>
                    <dd>{PAYONEER_ACCOUNT.accountType}</dd>
                  </div>
                  <div>
                    <dt>Bank country</dt>
                    <dd>{PAYONEER_ACCOUNT.country}</dd>
                  </div>
                  <div>
                    <dt>IBAN</dt>
                    <dd>{PAYONEER_ACCOUNT.iban}</dd>
                  </div>
                </dl>
              </div>
              {!form.planId && <em className="company-register__hint">Select the number of employees to continue.</em>}
            </div>
          </div>
        )}

        <div className="company-register__actions">
          {step === 2 && (
            <button type="button" className="btn btn-secondary" onClick={() => setStep(1)} disabled={loading}>
              <ArrowLeft size={14} /> Back
            </button>
          )}
          {step === 1 ? (
            <button type="submit" className="btn btn-primary" disabled={!step1Ready}>
              Continue <ArrowRight size={14} />
            </button>
          ) : (
            <button type="submit" className="btn btn-primary" disabled={loading || !form.planId}>
              {loading ? <><Loader2 size={16} className="animate-spin" /> Creating account…</> : <><CheckCircle2 size={16} /> Create account</>}
            </button>
          )}
        </div>
        <p className="company-register__legal">
          By continuing you agree to Scorr’s monitoring and data usage policy. No credit card required.
        </p>
      </form>
    </div>
  );
}
