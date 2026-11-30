/**
 * One-shot fix: company signup trigger must store timezone.
 * Run: node scripts/fix-company-registration.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { requireSupabasePat, supabaseProjectRef } from './lib/require-pat.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PAT = requireSupabasePat();
const REF = supabaseProjectRef();
const SQL = fs.readFileSync(
  path.join(__dirname, '../supabase/migrations/auto_start_3day_trial_2026-11-30.sql'),
  'utf8',
);

const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${PAT}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ query: SQL }),
});

const body = await res.json();
if (!res.ok) {
  console.error('Failed:', JSON.stringify(body, null, 2).slice(0, 2000));
  process.exit(1);
}

console.log('✅ Company trial flow applied.');
console.log('   - new organizations start a 3-day trial immediately');
console.log('   - expired trials notify the company admin and wait for Scorr owner approval');
