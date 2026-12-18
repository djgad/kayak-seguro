// Edge Function "weather": viento y oleaje (Open-Meteo, sin clave) con los mismos umbrales y textos
// que server/src/weather.js. GET ?lat&lon&until=<ISO>. Requiere el JWT de un usuario con sesión.
// Cachea 15 min por celda de 0,05° en la memoria de la instancia.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createWeather, createWeatherHandler, weatherConfigFromEnv } from '../_shared/weather.mjs';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const auth = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const weather = createWeather({ config: weatherConfigFromEnv((k: string) => Deno.env.get(k)), log: (m: string) => console.log(m) });

const handler = createWeatherHandler({
  weather,
  authenticate: async (req: Request) => {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('Authorization') ?? '');
    if (!m) return null;
    const { data, error } = await auth.auth.getUser(m[1]);
    return error ? null : data.user;
  },
  log: (m: string) => console.log(m),
});

Deno.serve(handler);
