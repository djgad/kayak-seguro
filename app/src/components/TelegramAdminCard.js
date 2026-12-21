// v0.9.4 — Modo administrador: activar y probar el bot de Telegram de las alertas automáticas.
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { BigButton, Card } from './ui';
import { colors, sizes } from '../theme';
import { api } from '../data';

export default function TelegramAdminCard() {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);

  const run = async (action) => {
    setBusy(action);
    setMsg(null);
    try {
      const r = await api.telegramAdmin(action);
      if (action === 'status') setSt(r);
      else if (action === 'setup') {
        setSt(r);
        setMsg(r.ok ? { ok: true, text: `✓ Bot @${r.bot} activado. Ya se pueden vincular contactos.` } : { ok: false, text: r.error });
      } else if (action === 'test') {
        setMsg(
          r.ok
            ? { ok: r.sent > 0, text: r.sent > 0 ? `✓ Prueba enviada a ${r.sent} ${r.sent === 1 ? 'contacto' : 'contactos'} de Telegram.` : 'Ninguno de tus contactos tiene Telegram activado todavía (Contactos de emergencia → Enviar link).' }
            : { ok: false, text: r.error },
        );
      }
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    run('status');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const statusText = !st
    ? 'Revisando…'
    : !st.tokenSet
      ? 'Falta el token del bot: agrégalo en Supabase → Edge Functions → Secrets con el nombre TELEGRAM_BOT_TOKEN.'
      : !st.ok
        ? `Error: ${st.error}`
        : st.webhookOk
          ? `Activo: @${st.bot}`
          : `Token listo (@${st.bot}). Falta activarlo con el botón de abajo.`;

  return (
    <Card>
      <Text style={styles.title}>📨 Alertas automáticas por Telegram</Text>
      <Text style={[styles.p, st && st.ok && st.webhookOk ? { color: colors.green, fontWeight: '700' } : null]}>{statusText}</Text>
      {st && st.tokenSet ? (
        <BigButton title={st.webhookOk ? 'Volver a activar el bot' : 'Activar bot'} variant="secondary" onPress={() => run('setup')} loading={busy === 'setup'} disabled={!!busy} />
      ) : null}
      {st && st.ok && st.webhookOk ? (
        <BigButton title="Enviar prueba a mis contactos" variant="outline" onPress={() => run('test')} loading={busy === 'test'} disabled={!!busy} />
      ) : null}
      <BigButton title="Revisar estado" variant="outline" onPress={() => run('status')} loading={busy === 'status'} disabled={!!busy} />
      {msg ? <Text style={[styles.p, { color: msg.ok ? colors.green : colors.red, fontWeight: '700' }]}>{msg.text}</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: sizes.font, fontWeight: '700', color: colors.text, marginBottom: 6 },
  p: { fontSize: sizes.fontSmall, color: colors.textSoft, lineHeight: 19, marginBottom: 6 },
});
