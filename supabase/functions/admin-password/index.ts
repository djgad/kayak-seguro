// Edge Function "admin-password" (v1.1): el administrador ayuda a un usuario que no puede entrar.
//   action "lookup":        { email } → nombre y correo de la cuenta (para confirmar antes de actuar).
//   action "reset_link":    { email } → Supabase le envía al usuario un correo con un link para elegir su contraseña.
//   action "temp_password": { email, password } → pone una clave temporal (mín. 8) y marca must_change_password;
//                           la app le pide al usuario cambiarla apenas entra.
// verify_jwt = true; además exige que quien llama sea administrador (kayak_is_admin). No se puede usar con otra
// cuenta de administrador. Nunca se guarda ni se devuelve ninguna contraseña; cada acción queda en admin_password_log.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const RESET_PAGE = 'https://djgad.github.io/kayak-seguro/nueva-clave.html';
const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido.' });
  const authz = req.headers.get('authorization') || '';
  const userClient = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
    global: { headers: { Authorization: authz } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: u } = await userClient.auth.getUser();
  if (!u || !u.user) return json(401, { error: 'Inicia sesión.' });
  const { data: isAdmin } = await userClient.rpc('kayak_is_admin');
  if (!(isAdmin === true || (Array.isArray(isAdmin) && isAdmin[0] === true))) return json(403, { error: 'Sólo para administradores.' });

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const action = String(body.action || 'lookup');
  const email = String(body.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: 'Escribe un correo válido.' });

  const { data: rows, error: findErr } = await admin.rpc('admin_find_user', { p_email: email });
  if (findErr) return json(500, { error: 'No se pudo buscar la cuenta.' });
  const target = Array.isArray(rows) ? rows[0] : rows;
  if (!target || !target.id) return json(404, { error: 'No hay ninguna cuenta con ese correo.' });
  if (action === 'lookup') return json(200, { ok: true, name: target.name || '', email: target.email });
  if (target.is_admin) return json(403, { error: 'Es una cuenta de administrador: que cambie su contraseña desde su propia app.' });

  const log = (a: string) =>
    admin.from('admin_password_log').insert({ admin_id: u.user!.id, target_id: target.id, target_email: target.email, action: a });

  if (action === 'reset_link') {
    const anon = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      auth: { persistSession: false, autoRefreshToken: false, flowType: 'implicit' },
    });
    const { error } = await anon.auth.resetPasswordForEmail(target.email, { redirectTo: RESET_PAGE });
    if (error) {
      const msg = /rate|limit|seconds/i.test(error.message || '')
        ? 'Se enviaron muchos correos seguidos. Espera unos minutos e intenta de nuevo.'
        : 'No se pudo enviar el correo.';
      return json(200, { ok: false, error: msg });
    }
    await log('reset_link');
    return json(200, { ok: true, email: target.email });
  }

  if (action === 'temp_password') {
    const pw = typeof body.password === 'string' ? body.password : '';
    if (pw.length < 8 || pw.length > 72 || /\s/.test(pw)) return json(400, { error: 'La clave temporal debe tener entre 8 y 72 caracteres, sin espacios.' });
    const { data: cur } = await admin.auth.admin.getUserById(target.id);
    const meta = { ...((cur && cur.user && cur.user.user_metadata) || {}), must_change_password: true };
    const { error } = await admin.auth.admin.updateUserById(target.id, { password: pw, user_metadata: meta });
    if (error) return json(200, { ok: false, error: 'No se pudo cambiar la clave. Revisa que sea más segura (mezcla letras y números).' });
    await log('temp_password');
    return json(200, { ok: true, email: target.email });
  }

  return json(400, { error: 'Acción desconocida.' });
});
