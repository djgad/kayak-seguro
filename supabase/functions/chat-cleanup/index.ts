// Edge Function "chat-cleanup" (v1.3): borra del bucket 'walkie' los audios del chat que ya vencieron
// (settings.chat_ttl_hours + 30 min), salvo los de mensajes reportados. La llama pg_cron cada 15 min
// (kayak_chat_cleanup) con el encabezado x-kayak-cron-secret, que se compara con el secreto de Vault
// "kayak_cron_secret". Se publica con verify_jwt = false.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-kayak-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido.' });
  const got = req.headers.get('x-kayak-cron-secret') || '';
  const { data: okSecret } = await admin.rpc('kayak_check_cron_secret', { p_secret: got });
  if (okSecret !== true) return json(401, { error: 'No autorizado.' });
  let removed = 0;
  for (let round = 0; round < 5; round++) {
    const { data: names, error } = await admin.rpc('chat_expired_audio', { p_limit: 500 });
    if (error) return json(500, { error: error.message, removed });
    const list = (names ?? []).map((n: unknown) => (typeof n === 'string' ? n : (n as Record<string, string>)?.chat_expired_audio)).filter(Boolean);
    if (!list.length) break;
    for (let i = 0; i < list.length; i += 100) {
      const { data, error: e } = await admin.storage.from('walkie').remove(list.slice(i, i + 100));
      if (e) return json(500, { error: e.message, removed });
      removed += (data ?? []).length;
    }
    if (list.length < 500) break;
  }
  return json(200, { removed });
});
