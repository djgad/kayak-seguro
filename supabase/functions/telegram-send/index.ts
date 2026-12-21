// Edge Function "telegram-send": envía por Telegram las alertas pendientes (public.telegram_outbox).
// La llama pg_cron cada 30 s (kayak_dispatch_telegram) con el encabezado x-kayak-cron-secret, que se compara con
// el secreto de Vault "kayak_cron_secret". Se publica con verify_jwt = false. Secreto: TELEGRAM_BOT_TOKEN.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { CORS, json, sendRows } from '../_shared/telegram.mjs';

const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido.' });
  const got = req.headers.get('x-kayak-cron-secret') || '';
  const { data: okSecret } = await admin.rpc('kayak_check_cron_secret', { p_secret: got });
  if (okSecret !== true) return json(401, { error: 'No autorizado.' });
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
  if (!token) return json(200, { skipped: 'Falta TELEGRAM_BOT_TOKEN: los avisos quedan en cola.' });
  const { data: rows, error } = await admin.rpc('kayak_claim_telegram', { p_limit: 20 });
  if (error) return json(500, { error: error.message });
  const r = await sendRows({
    token,
    rows: rows ?? [],
    finish: async (id: number, patch: Record<string, unknown>) => {
      const { error: e } = await admin.from('telegram_outbox').update(patch).eq('id', id);
      if (e) console.log(`[Telegram] no se pudo guardar ${id}: ${e.message}`);
    },
    log: (m: string) => console.log(m),
  });
  return json(200, r);
});
