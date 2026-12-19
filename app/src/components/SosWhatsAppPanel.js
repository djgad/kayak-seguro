// Panel de WhatsApp del SOS: al activar el SOS la app ABRE WhatsApp con el mensaje listo para el primer
// contacto (el usuario sólo presiona Enviar). Aquí se ofrece enviarlo también a los demás contactos.
// La app nunca envía mensajes sola: el envío automático necesita WhatsApp Business (pendiente).
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BigButton } from './ui';
import { colors } from '../theme';
import { formatPhone } from '../logic';

// wa: { opened: [phone, …] } contactos para los que ya se abrió WhatsApp en este SOS
export default function SosWhatsAppPanel({ contacts, wa, onSend, showBusinessNote, dark = true }) {
  if (!contacts || !contacts.length) {
    return <Text style={[styles.text, dark && styles.light]}>No tienes contactos de emergencia guardados. Llama al 137.</Text>;
  }
  const opened = new Set((wa && wa.opened) || []);
  const first = contacts[0];
  const rest = contacts.slice(1);
  return (
    <View style={[styles.box, dark ? styles.boxDark : styles.boxLight]}>
      <Text style={[styles.title, dark && styles.light]}>WhatsApp</Text>
      <Text style={[styles.text, dark && styles.light]}>
        {opened.has(first.phone)
          ? `Se abrió WhatsApp con tu SOS para ${first.name}. Si no lo enviaste, presiona Enviar en WhatsApp.`
          : `Enviar el SOS con tu posición a ${first.name}.`}
      </Text>
      <BigButton
        variant="whatsapp"
        title={opened.has(first.phone) ? `Abrir de nuevo: ${first.name}` : `Enviar a ${first.name}`}
        subtitle={formatPhone(first.phone)}
        onPress={() => onSend(first)}
      />
      {rest.map((c, i) => (
        <BigButton
          key={`${c.phone}-${i}`}
          variant="whatsapp"
          title={opened.has(c.phone) ? `✓ Abierto para ${c.name}` : `Enviar también a ${c.name}`}
          subtitle={opened.has(c.phone) ? 'Tocar para abrir de nuevo' : formatPhone(c.phone)}
          onPress={() => onSend(c)}
        />
      ))}
      {showBusinessNote ? (
        <Text style={[styles.note, dark && styles.light]}>
          Nota: enviar el WhatsApp automáticamente, sin abrir WhatsApp, requiere configurar WhatsApp Business (pendiente). Por ahora debes presionar Enviar.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 14, padding: 12, marginVertical: 6 },
  boxDark: { backgroundColor: 'rgba(0,0,0,0.22)' },
  boxLight: { backgroundColor: colors.greenSoft, borderWidth: 1.5, borderColor: colors.whatsapp },
  title: { fontSize: 17, fontWeight: '700', color: colors.navy },
  text: { fontSize: 15, fontWeight: '600', color: colors.navy, marginVertical: 4, lineHeight: 21 },
  note: { fontSize: 13, fontWeight: '600', color: colors.textSoft, marginTop: 6 },
  light: { color: colors.white },
});
