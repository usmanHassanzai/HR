export type CompanyStatus = 'pending' | 'active' | 'rejected' | 'suspended';
export type SubscriptionPlan = 'starter' | 'professional' | 'enterprise' | 'trial';

export interface Company {
  id: string;
  name: string;
  status: CompanyStatus;
  contact_email: string;
  contact_phone?: string | null;
  subscription_plan?: SubscriptionPlan | null;
  trial_ends_at?: string | null;
  created_at?: string;
  onboarding_completed_at?: string | null;
  paused_reason?: string | null;
  paused_at?: string | null;
}

export interface CompanyRegistrationForm {
  companyName: string;
  industry: string;
  employeeCount: string;
  fullName: string;
  phone: string;
  email: string;
  password: string;
  confirmPassword: string;
  /** IANA timezone — required at registration (R76 / Section O). */
  timezone: string;
  /** Paid plan the company expects after the 3-day trial. */
  planId: '' | Exclude<SubscriptionPlan, 'trial'>;
}

export interface PlatformCompanyRow {
  id: string;
  name: string;
  slug: string;
  status: CompanyStatus;
  contact_email: string;
  contact_name: string | null;
  contact_phone: string | null;
  job_title: string | null;
  industry: string | null;
  employee_count: string | null;
  website: string | null;
  address_line: string | null;
  city: string | null;
  country: string | null;
  subscription_plan: SubscriptionPlan | null;
  registration_notes: string | null;
  owner_email: string | null;
  owner_name: string | null;
  created_at: string;
  approved_at: string | null;
  user_count: number;
  trial_ends_at?: string | null;
  paused_reason?: string | null;
  paused_at?: string | null;
}

export interface PlatformNotification {
  id: string;
  company_id: string | null;
  title: string;
  message: string;
  read: boolean;
  created_at: string;
}

/** Both people who own the Scorr project. */
export const PLATFORM_OWNER_EMAILS = ['info@walfia.ai', 'samiya@walfia.ai'] as const;
export const PLATFORM_OWNER_EMAIL = PLATFORM_OWNER_EMAILS[0];
export const PLATFORM_PATH = '/platform';
export const DELETE_ACCOUNT_PATH = '/delete-account';
export const PRIVACY_PATH = '/privacy';

/** Built-in Walfia org — never delete from the platform console. */
export function isWalfiaDefaultCompany(c: { slug?: string | null; name?: string | null }): boolean {
  const slug = (c.slug || '').trim().toLowerCase();
  const name = (c.name || '').trim().toLowerCase();
  return slug === 'walfia-default' || name === 'walfia' || name === 'walfia default';
}

/** Paid plans. Database ids stay starter / professional / enterprise. */
export const PRICING_PLANS: {
  id: Exclude<SubscriptionPlan, 'trial'>;
  name: string;
  monthly: number;
  employeeLimit: number;
  perEmployee: number;
  popular?: boolean;
}[] = [
  { id: 'starter', name: 'Starter', monthly: 34, employeeLimit: 10, perEmployee: 3.4 },
  { id: 'professional', name: 'Growth', monthly: 149, employeeLimit: 50, perEmployee: 2.98, popular: true },
  { id: 'enterprise', name: 'Business', monthly: 279, employeeLimit: 100, perEmployee: 2.79 },
];

export function formatPlanMoney(amount: number): string {
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`;
}

const SUBSCRIPTION_TOKEN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Short payment reference, for example SCORR-7K4M-2Q9P. */
export function createSubscriptionToken(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => SUBSCRIPTION_TOKEN_ALPHABET[b % SUBSCRIPTION_TOKEN_ALPHABET.length]);
  return `SCORR-${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

export function isSubscriptionToken(value: string | null | undefined): boolean {
  return /^SCORR-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/.test(String(value || '').trim());
}

/** Payoneer receiving account shown at registration. Customers pay this account. */
export const PAYONEER_ACCOUNT = {
  method: 'Payoneer',
  accountType: 'Personal',
  country: 'Pakistan',
  currency: 'PKR',
  bankName: 'Soneri Bank Limited',
  bankCode: '2706',
  accountHolder: 'Samiya Rasheed Kayani',
  iban: 'PK51SONE0006220010392706',
} as const;

export const SUBSCRIPTION_PLANS: { id: SubscriptionPlan; label: string; description: string }[] = [
  { id: 'trial', label: 'Free Trial (3 days)', description: 'Full platform access for 3 days — no credit card' },
  ...PRICING_PLANS.map((plan) => ({
    id: plan.id,
    label: plan.name,
    description: `Up to ${plan.employeeLimit} employees · ${formatPlanMoney(plan.monthly)}/month · ${formatPlanMoney(plan.perEmployee)} per employee`,
  })),
];

export const INDUSTRY_OPTIONS = [
  'Technology', 'Finance', 'Healthcare', 'Retail', 'Manufacturing',
  'Education', 'Hospitality', 'Logistics', 'Consulting', 'Other',
];

/** Employee sizes at registration. Each option is one paid plan. */
export const EMPLOYEE_COUNT_OPTIONS = PRICING_PLANS.map(
  (plan) => `Up to ${plan.employeeLimit}`,
);

export function isPlatformOwner(profile: { email?: string; is_platform_owner?: boolean } | null): boolean {
  if (!profile) return false;
  if (profile.is_platform_owner) return true;
  const email = profile.email?.toLowerCase();
  return PLATFORM_OWNER_EMAILS.some((owner) => owner === email);
}

export function isPlatformRoute(): boolean {
  return typeof window !== 'undefined' && window.location.pathname.startsWith(PLATFORM_PATH);
}

export function isDeleteAccountRoute(): boolean {
  return typeof window !== 'undefined' && window.location.pathname.startsWith(DELETE_ACCOUNT_PATH);
}

/** Public privacy policy. Exact path only, so it is not treated as an app route. */
export function isPrivacyRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  return path === PRIVACY_PATH;
}

export async function fetchMyCompany(supabase: { rpc: (name: string) => PromiseLike<{ data: unknown; error: unknown }> }) {
  const { data, error } = await supabase.rpc('get_my_company');
  if (error) throw error;
  const rows = data as Company[] | null;
  return rows?.[0] ?? null;
}

export function buildRegistrationEmailBody(form: CompanyRegistrationForm): string {
  return [
    `Company: ${form.companyName}`,
    `Contact: ${form.fullName}`,
    `Email: ${form.email}`,
    `Phone: ${form.phone || '—'}`,
    `Industry: ${form.industry || '—'}`,
    `Team size: ${teamSizeLabel(form)}`,
    `Plan after trial: ${PRICING_PLANS.find((plan) => plan.id === form.planId)?.name || '—'}`,
    '',
    'Status: Pending approval by info@walfia.ai or samiya@walfia.ai',
    'Approve or reject: https://scorr.walfia.ai/platform',
  ].filter(Boolean).join('\n');
}

/** "Up to 10 employees" from the plan the company selected. */
export function employeeLimitForPlan(planId: CompanyRegistrationForm['planId'] | string | null | undefined): number | null {
  const plan = PRICING_PLANS.find((item) => item.id === planId);
  return plan ? plan.employeeLimit : null;
}

export function employeeLimitFromLabel(value: string | null | undefined): number | null {
  const match = String(value || '').match(/up to\s+(\d+)/i);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function companyUserLimit(companyId: string | null | undefined): Promise<number | null> {
  if (!companyId) return null;
  const { supabase } = await import('../lib/supabase');
  const withLimit = await supabase
    .from('companies')
    .select('employee_limit, employee_count')
    .eq('id', companyId)
    .maybeSingle();
  if (!withLimit.error && withLimit.data) {
    const row = withLimit.data as { employee_limit?: number | null; employee_count?: string | null };
    if (typeof row.employee_limit === 'number' && row.employee_limit > 0) return row.employee_limit;
    return employeeLimitFromLabel(row.employee_count);
  }
  const basic = await supabase.from('companies').select('employee_count').eq('id', companyId).maybeSingle();
  if (basic.error || !basic.data) return null;
  return employeeLimitFromLabel((basic.data as { employee_count?: string | null }).employee_count);
}

/** Empty when another user can be added. Otherwise the message that the plan is full. */
export async function organizationUserRoom(
  companyId: string | null | undefined,
  knownUsers?: number,
): Promise<string | null> {
  const limit = await companyUserLimit(companyId);
  if (!limit || !companyId) return null;
  let count = knownUsers;
  if (count == null) {
    const { supabase } = await import('../lib/supabase');
    const counted = await supabase
      .from('users')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId);
    count = counted.count ?? 0;
  }
  if (count >= limit) {
    return `This organization allows up to ${limit} users. The selected plan is full.`;
  }
  return null;
}

export function teamSizeLabel(form: Pick<CompanyRegistrationForm, 'planId' | 'employeeCount'>): string {
  const limit = employeeLimitForPlan(form.planId) ?? employeeLimitFromLabel(form.employeeCount);
  return limit ? `Up to ${limit} employees` : (form.employeeCount.trim() || '—');
}

/** Notify the new company and both Scorr owners. Best-effort. */
export async function notifyPlatformOwnerOfRegistration(
  form: CompanyRegistrationForm,
  subscriptionToken: string,
): Promise<void> {
  const { callEdgeFunction } = await import('./edgeFunctionClient');
  const plan = PRICING_PLANS.find((item) => item.id === form.planId);
  const limit = plan?.employeeLimit ?? employeeLimitFromLabel(form.employeeCount);
  try {
    await callEdgeFunction('company_registration_notify', {
      companyName: form.companyName.trim(),
      fullName: form.fullName.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      industry: form.industry,
      employeeCount: teamSizeLabel(form),
      employeeLimit: limit,
      planName: plan?.name || '',
      amount: plan ? `${formatPlanMoney(plan.monthly)} per month` : '',
      subscriptionToken,
      paymentMethod: PAYONEER_ACCOUNT.method,
      accountHolder: PAYONEER_ACCOUNT.accountHolder,
      bankName: PAYONEER_ACCOUNT.bankName,
      iban: PAYONEER_ACCOUNT.iban,
      currency: PAYONEER_ACCOUNT.currency,
    });
  } catch (e) {
    console.warn('Platform owner registration email failed:', e);
  }
}
