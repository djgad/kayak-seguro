// Edge Function "admin-notify" (v1.3.5): envía al administrador los avisos de conexión que están en
// public.admin_email_outbox, con Resend. La llama pg_cron cada 2 min (kayak_admin_notify_dispatch) con el
// encabezado x-kayak-cron-secret (secreto de Vault "kayak_cron_secret"). Se publica con verify_jwt = false.
// Secretos: RESEND_API_KEY (sin él responde {configured:false} y los avisos quedan en cola),
//           EMAIL_FROM (opcional; por defecto "Kayak Seguro <onboarding@resend.dev>", que sólo entrega al correo
//           con que se creó la cuenta de Resend).
import { createClient } from 'npm:@supabase/supabase-js@2';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido.' });
  const { data: okSecret } = await admin.rpc('kayak_check_cron_secret', { p_secret: req.headers.get('x-kayak-cron-secret') || '' });
  if (okSecret !== true) return json(401, { error: 'No autorizado.' });
  const key = Deno.env.get('RESEND_API_KEY') ?? '';
  if (!key) return json(200, { configured: false });
  const from = Deno.env.get('EMAIL_FROM') || 'Kayak Seguro <onboarding@resend.dev>';
  const { data: rows, error } = await admin.rpc('admin_email_claim', { p_limit: 20 });
  if (error) return json(500, { error: error.message });
  let sent = 0;
  for (const r of rows ?? []) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [r.to_email], subject: r.subject, text: r.body }),
      });
      if (res.ok) {
        sent++;
        await admin.rpc('admin_email_finish', { p_id: r.id, p_ok: true });
      } else {
        const txt = (await res.text()).slice(0, 300);
        // 4xx (salvo 429) no se arregla reintentando: queda como fallido con el motivo
        const final = res.status >= 400 && res.status < 500 && res.status !== 429;
        await admin.rpc('admin_email_finish', { p_id: r.id, p_ok: false, p_error: `Resend ${res.status}: ${txt}`, p_final: final });
      }
    } catch (e) {
      await admin.rpc('admin_email_finish', { p_id: r.id, p_ok: false, p_error: String(e).slice(0, 300), p_final: false });
    }
  }
  return json(200, { configured: true, sent, claimed: (rows ?? []).length });
});
