// Edge Function "send-email": envía por Resend los correos 'pending' de public.email_outbox (0006_email_alerts.sql).
// Sólo la llama pg_cron (kayak_dispatch_email) cuando settings.email_mode = 'resend', con el encabezado
// x-kayak-cron-secret = secreto KAYAK_CRON_SECRET. Se publica con verify_jwt = false.
// Secretos: RESEND_API_KEY (sin él no hace nada y responde {configured:false}),
//           EMAIL_FROM (opcional, por defecto "Kayak Seguro <onboarding@resend.dev>"), EMAIL_REPLY_TO (opcional).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createSendHandler } from '../_shared/whatsapp.mjs';
import { emailConfigFromEnv, processEmailOutbox } from '../_shared/email.mjs';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const handler = createSendHandler({
  secret: Deno.env.get('KAYAK_CRON_SECRET') ?? '',
  run: () => processEmailOutbox({
    cfg: emailConfigFromEnv((k: string) => Deno.env.get(k)),
    claim: async (limit: number) => {
      const { data, error } = await admin.rpc('kayak_claim_email_outbox', { p_limit: limit });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    finish: async (id: number, patch: Record<string, unknown>) => {
      const { error } = await admin.from('email_outbox').update(patch).eq('id', id);
      if (error) console.log(`[Correo] No se pudo guardar el resultado del correo ${id}: ${error.message}`);
    },
    loadTrip: async (tripId: string) => {
      const { data, error } = await admin.rpc('kayak_email_trip', { p_trip: tripId });
      if (error) throw new Error(error.message);
      return data;
    },
    log: (m: string) => console.log(m),
  }),
  log: (m: string) => console.log(m),
});

Deno.serve(handler);
