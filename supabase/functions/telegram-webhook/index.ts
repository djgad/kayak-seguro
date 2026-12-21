// Edge Function "telegram-webhook": recibe los mensajes que le escriben al bot de Kayak Seguro.
// "/start <código>" (link personal que comparte el pescador) vincula el chat del contacto de emergencia.
// "/stop" deja de enviar alertas a ese chat. Telegram firma cada llamada con el encabezado
// X-Telegram-Bot-Api-Secret-Token (derivado del token, lo registra telegram-setup). verify_jwt = false.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { json, parseStart, tg, webhookSecret } from '../_shared/telegram.mjs';

const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido.' });
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
  if (!token) return json(503, { error: 'Bot sin configurar.' });
  const expected = await webhookSecret(token);
  const got = req.headers.get('x-telegram-bot-api-secret-token') || '';
  if (got.length !== expected.length || got !== expected) return json(401, { error: 'No autorizado.' });

  let update: any = null;
  try {
    update = await req.json();
  } catch {
    return json(200, { ok: true });
  }
  const msg = update && update.message;
  if (!msg || !msg.chat || typeof msg.chat.id !== 'number' || msg.chat.type !== 'private') return json(200, { ok: true });
  const chatId = msg.chat.id;
  const reply = (text: string) => tg(token, 'sendMessage', { chat_id: chatId, text }).catch((e: Error) => console.log(`[Telegram] ${e.message}`));
  const text = String(msg.text || '').trim();

  if (/^\/stop\b/i.test(text)) {
    await admin.from('telegram_links').update({ chat_id: null, linked_at: null }).eq('chat_id', chatId);
    await reply('Listo. Ya no recibirás alertas de Kayak Seguro en este chat. Para volver a activarlas, abre de nuevo el link que te envió el pescador.');
    return json(200, { ok: true });
  }

  const code = parseStart(text);
  if (code) {
    const { data, error } = await admin
      .from('telegram_links')
      .update({ chat_id: chatId, linked_at: new Date().toISOString() })
      .eq('code', code)
      .select('user_id, name')
      .maybeSingle();
    if (error || !data) {
      await reply('Ese link ya no es válido. Pídele al pescador que te envíe uno nuevo desde Kayak Seguro (Contactos de emergencia).');
      return json(200, { ok: true });
    }
    const { data: prof } = await admin.from('profiles').select('name').eq('id', data.user_id).maybeSingle();
    const who = (prof && prof.name) || 'tu contacto';
    await reply(
      `✅ Listo${data.name ? `, ${data.name}` : ''}. Quedaste como contacto de emergencia de ${who} en Kayak Seguro.\n\n` +
        'Si no confirma que está bien a su hora de regreso, o activa SOS, te llegará aquí un aviso automático con su última ubicación.\n\n' +
        'Para dejar de recibir avisos escribe /stop.',
    );
    return json(200, { ok: true });
  }

  await reply(
    'Hola 👋 Este es el bot de alertas de Kayak Seguro.\n\nPara recibir avisos de un pescador, abre el link personal que te envió desde la app (Contactos de emergencia → Telegram).',
  );
  return json(200, { ok: true });
});
