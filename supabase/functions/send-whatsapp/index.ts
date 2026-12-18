// Edge Function "send-whatsapp": envía por WhatsApp Cloud API los mensajes 'pending' de public.outbox.
// Sólo la llama pg_cron (0002_cron.sql) cuando settings.whatsapp_mode = 'cloud', con el encabezado
// x-kayak-cron-secret = secreto KAYAK_CRON_SECRET. Se publica con verify_jwt = false.
// Secretos opcionales: WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_TEMPLATE (+ _LANG, _FOLLOWUP_, _NO_LLEGO_,
// _SOS_, _SAFE_TEMPLATE, WHATSAPP_API_VERSION). Sin token/número los mensajes quedan 'simulated'.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createSendHandler, processOutbox, whatsappConfigFromEnv } from '../_shared/whatsapp.mjs';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const handler = createSendHandler({
  secret: Deno.env.get('KAYAK_CRON_SECRET') ?? '',
  run: () => processOutbox({
    cfg: whatsappConfigFromEnv((k: string) => Deno.env.get(k)),
    claim: async (limit: number) => {
      const { data, error } = await admin.rpc('kayak_claim_outbox', { p_limit: limit });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    finish: async (id: number, patch: Record<string, unknown>) => {
      const { error } = await admin.from('outbox').update(patch).eq('id', id);
      if (error) console.log(`[WhatsApp] No se pudo guardar el resultado del mensaje ${id}: ${error.message}`);
    },
    log: (m: string) => console.log(m),
  }),
  log: (m: string) => console.log(m),
});

Deno.serve(handler);
