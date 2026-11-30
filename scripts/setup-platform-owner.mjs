/**
 * Create or update the two Scorr platform owners.
 * Password is read from the environment and is never printed.
 *
 *   PLATFORM_OWNER_PASSWORD='…' node scripts/setup-platform-owner.mjs
 *
 * info@walfia.ai uses PLATFORM_OWNER_PASSWORD.
 * samiya@walfia.ai is marked as an owner when that account already exists.
 * Set PLATFORM_OWNER_2_PASSWORD only to create or change that second login.
 */
import { requireSupabasePat, supabaseProjectRef } from './lib/require-pat.mjs';

const PAT = requireSupabasePat();
const REF = supabaseProjectRef();
const BASE = 'https://api.supabase.com/v1';
const H = { Authorization: `Bearer ${PAT}`, 'Content-Type': 'application/json' };

const OWNERS = [
  {
    email: 'info@walfia.ai',
    name: 'Samiya Kayani',
    password: process.env.PLATFORM_OWNER_PASSWORD || '',
  },
  {
    email: 'samiya@walfia.ai',
    name: 'Samiya Kayani',
    password: process.env.PLATFORM_OWNER_2_PASSWORD || '',
  },
];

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
  if (!res.ok) throw new Error(JSON.stringify(body).slice(0, 400));
  return body;
}

const keys = await fetch(`${BASE}/projects/${REF}/api-keys`, { headers: H }).then((r) => r.json());
const service = keys.find((k) => k.name === 'service_role')?.api_key;
if (!service) throw new Error('service_role key not found');

const { createClient } = await import('@supabase/supabase-js');
const admin = createClient(`https://${REF}.supabase.co`, service, {
  auth: { autoRefreshToken: false, persistSession: false },
});

for (const owner of OWNERS) {
  const existing = await sql(
    `SELECT id FROM auth.users WHERE lower(email) = lower('${quote(owner.email)}');`,
  );
  const existingId = existing?.[0]?.id;

  if (existingId) {
    if (owner.password) {
      const { error } = await admin.auth.admin.updateUserById(existingId, {
        password: owner.password,
        email_confirm: true,
        user_metadata: { full_name: owner.name },
      });
      if (error) throw error;
      console.log(`Updated login for ${owner.email}`);
    } else {
      console.log(`Owner already exists: ${owner.email}`);
    }
    await sql(
      `UPDATE public.users SET is_platform_owner = true WHERE id = '${quote(existingId)}';`,
    );
    continue;
  }

  if (!owner.password) {
    console.log(`Skipped creating ${owner.email} — set a password in the environment to add this login.`);
    continue;
  }

  const { data, error } = await admin.auth.admin.createUser({
    email: owner.email,
    password: owner.password,
    email_confirm: true,
    user_metadata: { full_name: owner.name },
  });
  if (error) throw error;

  await sql(
    `UPDATE public.users SET is_platform_owner = true WHERE id = '${quote(data.user.id)}';`,
  );
  console.log(`Created platform owner ${owner.email}`);
}

console.log('Both owner emails can sign in at https://scorr.walfia.ai/platform');
