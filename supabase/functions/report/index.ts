// Edge Function "report": informe público del zarpe para la Gobernación Marítima.
//   GET /functions/v1/report?trip=<id>&k=<reportKey>               -> informe en texto (por defecto)
//   GET /functions/v1/report?trip=<id>&k=<reportKey>&format=html   -> página con mapa (se ve como página sólo con dominio propio)
//   GET /functions/v1/report?trip=<id>&k=<reportKey>&format=gpx    -> ruta GPX
// Se publica con verify_jwt = false (el link va por WhatsApp a personas sin cuenta); la clave k protege el informe.
// Usa la service role que Supabase entrega a la función. Nunca muestra la bitácora de pesca.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createReportHandler } from '../_shared/report.mjs';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const handler = createReportHandler({
  loadReport: async (tripId: string, key: string) => {
    const { data, error } = await admin.rpc('kayak_report_data', { p_trip: tripId, p_key: key });
    if (error) throw new Error(error.message);
    return data;
  },
  // URL pública de esta función (para el link GPX del informe en texto); REPORT_PUBLIC_BASE si hay dominio propio
  publicBase: Deno.env.get('REPORT_PUBLIC_BASE') || `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/report`,
  defaultFormat: Deno.env.get('REPORT_FORMAT') || 'text',
  log: (m: string) => console.log(m),
});

Deno.serve(handler);
