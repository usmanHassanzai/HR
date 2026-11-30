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
    `Team size: ${form.employeeCount || '—'}`,
    `Plan after trial: ${PRICING_PLANS.find((plan) => plan.id === form.planId)?.name || '—'}`,
    '',
    'Status: Pending approval by info@walfia.ai or samiya@walfia.ai',
    'Approve or reject: https://scorr.walfia.ai/platform',
  ].filter(Boolean).join('\n');
}

/** Notify both Scorr owners of a new company registration. Best-effort. */
export async function notifyPlatformOwnerOfRegistration(
  form: CompanyRegistrationForm,
): Promise<void> {
  const { callEdgeFunction } = await import('./edgeFunctionClient');
  try {
    await callEdgeFunction('company_registration_notify', {
      companyName: form.companyName.trim(),
      fullName: form.fullName.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      industry: form.industry,
      employeeCount: form.employeeCount,
    });
  } catch (e) {
    console.warn('Platform owner registration email failed:', e);
  }
}
