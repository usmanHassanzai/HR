import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const PLATFORM_OWNER_EMAILS = ['info@walfia.ai', 'samiya@walfia.ai'];

const ALLOWED_ORIGINS = new Set([
  'https://scorr.walfia.ai',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'capacitor://localhost',
  'https://localhost',
]);

function corsHeaders(req: Request) {
  const origin = req.headers.get('origin') || '';
  const allow = ALLOWED_ORIGINS.has(origin) ? origin : 'https://scorr.walfia.ai';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    Vary: 'Origin',
  };
}

function json(req: Request, data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  });
}

function positiveLimit(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  return Number.isInteger(n) && n > 0 ? n : null;
}

function limitFromLabel(value: unknown): number | null {
  const match = String(value || '').match(/up to\s+(\d+)/i);
  if (!match) return null;
  return positiveLimit(match[1]);
}

function teamSizeText(limit: number | null, fallback: string): string {
  if (limit) return `Up to ${limit} employees`;
  const label = fallback.match(/up to\s+\d+\s+employees/i);
  if (label) return label[0].replace(/^up to/i, 'Up to');
  return fallback || '—';
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function letter(lines: string[]): string {
  return `<div style="font-family:sans-serif;line-height:1.55;color:#111827"><p>${lines.map(escapeHtml).join('<br>')}</p><hr><small>Scorr — scorr.walfia.ai</small></div>`;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });

  try {
    const body = await req.json().catch(() => ({}));
    const companyName = String(body.companyName || '').trim();
    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.phone || '').trim();
    const industry = String(body.industry || '').trim();
    const employeeCount = String(body.employeeCount || '').trim();
    const planName = String(body.planName || '').trim();
    const amount = String(body.amount || '').trim();
    const subscriptionToken = String(body.subscriptionToken || '').trim();
    const paymentMethod = String(body.paymentMethod || 'Payoneer').trim();
    const accountHolder = String(body.accountHolder || 'Samiya Rasheed Kayani').trim();
    const bankName = String(body.bankName || 'Soneri Bank Limited').trim();
    const iban = String(body.iban || 'PK51SONE0006220010392706').trim();
    const currency = String(body.currency || 'PKR').trim();

    if (!companyName || !fullName || !email || !email.includes('@')) {
      return json(req, { error: 'companyName, fullName, and email are required.' }, 400);
    }

    let storedCount = '';
    let storedLimit: number | null = null;
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (supabaseUrl && serviceKey) {
      const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
      const saved = await admin
        .from('companies')
        .select('employee_count, employee_limit')
        .ilike('contact_email', email)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!saved.error && saved.data) {
        storedCount = String(saved.data.employee_count || '');
        storedLimit = positiveLimit(saved.data.employee_limit);
      } else {
        const basic = await admin
          .from('companies')
          .select('employee_count')
          .ilike('contact_email', email)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!basic.error && basic.data) storedCount = String(basic.data.employee_count || '');
      }
    }

    const requested = positiveLimit(body.employeeLimit) ?? limitFromLabel(employeeCount);
    const saved = storedLimit ?? limitFromLabel(storedCount);
    const limit = requested ?? saved;
    const teamSize = teamSizeText(limit, requested ? '' : (storedCount || employeeCount));

    const ownerLines = [
      `Company: ${companyName}`,
      `Contact: ${fullName}`,
      `Email: ${email}`,
      `Phone: ${phone || '—'}`,
      `Industry: ${industry || '—'}`,
      `Team size: ${teamSize}`,
      planName ? `Plan: ${planName}` : '',
      amount ? `Subscription amount: ${amount}` : '',
      subscriptionToken ? `Subscription token: ${subscriptionToken}` : '',
      '',
      'Approve this organization when a payment arrives with this token.',
      'Approve or reject: https://scorr.walfia.ai/platform',
    ].filter((line) => line !== '');
    const customerLines = [
      `Hello ${fullName},`,
      '',
      `${companyName} is registered on Scorr.`,
      planName ? `Plan: ${planName}` : '',
      `Team size: ${teamSize}`,
      amount ? `Subscription amount: ${amount}` : '',
      subscriptionToken ? `Subscription token: ${subscriptionToken}` : '',
      '',
      `Pay the subscription amount by ${paymentMethod}. Write the subscription token in the payment reference so it can be approved.`,
      `Account holder: ${accountHolder}`,
      `Bank: ${bankName}`,
      `IBAN: ${iban}`,
      `Currency: ${currency}`,
      '',
      'The 3-day trial is open now. After the trial, Scorr continues when this payment is approved.',
    ].filter((line) => line !== '');
    const ownerSubject = `New company registration: ${companyName}`;
    const customerSubject = subscriptionToken
      ? `Your Scorr subscription token ${subscriptionToken}`
      : `Your Scorr subscription for ${companyName}`;

    const apiKey = Deno.env.get('RESEND_API_KEY');
    const from = Deno.env.get('KPI_EMAIL_FROM') || 'Scorr <noreply@scorr.walfia.ai>';

    async function sendMail(to: string[], subject: string, lines: string[]) {
      if (!apiKey) {
        console.log(`[company_registration_notify] No RESEND_API_KEY — logged only\nTo: ${to.join(', ')}\nSubject: ${subject}\n${lines.join('\n')}`);
        return true;
      }
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from,
          to,
          subject,
          html: letter(lines),
        }),
      });
      if (!res.ok) {
        const err = await res.text();
        console.error('[company_registration_notify] Resend', err);
        return false;
      }
      return true;
    }

    const ownerSent = await sendMail(PLATFORM_OWNER_EMAILS, ownerSubject, ownerLines);
    const customerSent = await sendMail([email], customerSubject, customerLines);
    if (!ownerSent && !customerSent) {
      return json(req, { error: 'Could not send the subscription email.', sent: false }, 502);
    }
    return json(req, {
      sent: true,
      provider: apiKey ? 'resend' : 'log',
      to: PLATFORM_OWNER_EMAILS,
      customer: customerSent,
    });
  } catch (e) {
    return json(req, { error: String(e) }, 500);
  }
});
