/**
 * Create the permanent sandbox login demo@walfia.ai.
 * It is is_demo, has no company, and never expires.
 * Refuses to convert an existing real-company account.
 *
 *   node scripts/setup-demo-sandbox-account.mjs
 */
import { requireSupabasePat, supabaseProjectRef } from './lib/require-pat.mjs';

const EMAIL = 'demo@walfia.ai';
const PASSWORD = 'demo123';
const NAME = 'Demo Admin';

const PAT = requireSupabasePat();
const REF = supabaseProjectRef();
const BASE = 'https://api.supabase.com/v1';
const H = { Authorization: `Bearer ${PAT}`, 'Content-Type': 'application/json' };

function quote(value) {
  return value.replace(/'/g, "''");
}

async function sql(query) {
  const res = await fetch(`${BASE}/projects/${REF}/database/query`, {
    method: 'POST',
    headers: H,
    body: JSON.stringify({ query }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(JSON.stringify(body).slice(0, 500));
  return body;
}

const existing = await sql(`
  SELECT u.id, u.email, u.is_demo, u.company_id, u.is_platform_owner, c.name AS company_name
  FROM public.users u
  LEFT JOIN public.companies c ON c.id = u.company_id
  WHERE lower(u.email) = lower('${quote(EMAIL)}');
`);
const row = existing?.[0];

if (row && (row.is_demo !== true || row.company_id || row.is_platform_owner)) {
  throw new Error(
    `${EMAIL} already belongs to a real account (${row.company_name || 'no company flag'}). Not changing it.`,
  );
}

const keys = await fetch(`${BASE}/projects/${REF}/api-keys`, { headers: H }).then((r) => r.json());
const service = keys.find((k) => k.name === 'service_role')?.api_key;
if (!service) throw new Error('service_role key not found');

const { createClient } = await import('@supabase/supabase-js');
const admin = createClient(`https://${REF}.supabase.co`, service, {
  auth: { autoRefreshToken: false, persistSession: false },
});

let userId = row?.id;
if (!userId) {
  const authRow = await sql(
    `SELECT id FROM auth.users WHERE lower(email) = lower('${quote(EMAIL)}');`,
  );
  userId = authRow?.[0]?.id;
}

if (userId) {
  const { error } = await admin.auth.admin.updateUserById(userId, {
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: NAME, role: 'admin', is_demo: true },
  });
  if (error) throw error;
  console.log(`Updated sandbox login for ${EMAIL}`);
} else {
  const { data, error } = await admin.auth.admin.createUser({
    email: EMAIL,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: NAME, role: 'admin', is_demo: true },
  });
  if (error) throw error;
  userId = data.user.id;
  console.log(`Created sandbox login for ${EMAIL}`);
}

await sql(`
  UPDATE public.users
  SET
    is_demo = true,
    company_id = NULL,
    demo_expires_at = NULL,
    is_platform_owner = false,
    role = 'admin',
    full_name = '${quote(NAME)}',
    email = '${quote(EMAIL)}'
  WHERE id = '${quote(userId)}';
`);

const check = await sql(`
  SELECT u.email, u.role, u.is_demo, u.company_id, u.is_platform_owner, u.demo_expires_at,
         (SELECT count(*) FROM public.companies c WHERE c.owner_user_id = u.id OR lower(c.contact_email) = lower(u.email)) AS company_rows
  FROM public.users u
  WHERE u.id = '${quote(userId)}';
`);
const created = check?.[0];
if (!created?.is_demo || created.company_id || created.is_platform_owner || Number(created.company_rows) > 0) {
  throw new Error(`Sandbox account was not isolated: ${JSON.stringify(created)}`);
}
if (created.demo_expires_at) {
  throw new Error('Sandbox account still has an expiry date');
}

console.log('Sandbox account is demo-only, has no company, and does not expire.');
console.log(`${EMAIL} / ${PASSWORD}`);
