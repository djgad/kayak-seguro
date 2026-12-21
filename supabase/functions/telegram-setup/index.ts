// Edge Function "telegram-setup": la usa el administrador desde la app (Modo administrador → Alertas por Telegram).
//   action "status": ¿hay token? nombre del bot y estado del webhook.
//   action "setup":  lee el bot (getMe), registra el webhook (telegram-webhook) y guarda el usuario del bot.
//   action "test":   envía un mensaje de prueba a los contactos de Telegram vinculados de quien llama.
// verify_jwt = true; además exige que quien llama sea administrador (kayak_is_admin).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { CORS, json, tg, webhookSecret } from '../_shared/telegram.mjs';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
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
  const adminOk = isAdmin === true || (Array.isArray(isAdmin) && isAdmin[0] === true);
  if (!adminOk) return json(403, { error: 'Sólo para administradores.' });

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const action = String(body.action || 'status');
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
  if (!token) return json(200, { ok: false, tokenSet: false, error: 'Falta el secreto TELEGRAM_BOT_TOKEN en Supabase (Edge Functions → Secrets).' });

  try {
    if (action === 'setup') {
      const me = await tg(token, 'getMe', {});
      await tg(token, 'setWebhook', {
        url: `${URL_}/functions/v1/telegram-webhook`,
        secret_token: await webhookSecret(token),
        allowed_updates: ['message'],
        drop_pending_updates: false,
      });
      await admin.from('settings').update({ telegram_bot: me.username }).eq('id', true);
      return json(200, { ok: true, tokenSet: true, bot: me.username });
    }
    if (action === 'test') {
      const { data: links } = await admin.from('telegram_links').select('name, chat_id').eq('user_id', u.user.id).not('chat_id', 'is', null);
      let sent = 0;
      for (const l of links ?? []) {
        await tg(token, 'sendMessage', {
          chat_id: l.chat_id,
          text: `🧪 Prueba de Kayak Seguro\n\nHola${l.name ? ` ${l.name}` : ''}, este es un mensaje de prueba. Así te llegaría una alerta automática si el pescador no confirma que está bien.`,
        });
        sent++;
      }
      return json(200, { ok: true, tokenSet: true, sent });
    }
    const me = await tg(token, 'getMe', {});
    const info = await tg(token, 'getWebhookInfo', {});
    const hook = `${URL_}/functions/v1/telegram-webhook`;
    return json(200, { ok: true, tokenSet: true, bot: me.username, webhookOk: info && info.url === hook, lastError: (info && info.last_error_message) || null });
  } catch (e) {
    return json(200, { ok: false, tokenSet: true, error: String((e && e.message) || e) });
  }
});
