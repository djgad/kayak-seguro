// Contactos de emergencia: nombre + WhatsApp (también SMS automático) + correo opcional. Se guardan con set_contacts.
import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BigButton, ButtonRow, Card, Field, Header } from '../components/ui';
import { colors, sizes } from '../theme';
import { api } from '../data';
import { formatPhone, normalizePhone } from '../logic';
import { normalizeEmail } from '../contactLogic';
import { prepareSmsAlerts } from '../smsAlert';
import TelegramContacts from '../components/TelegramContacts';

const MAX_CONTACTS = 5;

export default function ContactsScreen({ contacts: initial, onBack, onSaved }) {
  const [contacts, setContacts] = useState(initial || []);
  const [editing, setEditing] = useState(null); // índice o 'new'
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);

  const persist = async (list) => {
    setBusy(true);
    try {
      const r = await api.saveContacts(list);
      const saved = (r && r.contacts) || list;
      setContacts(saved);
      onSaved && onSaved(saved);
      // v0.7: pide (una vez) el permiso para el SMS automático de emergencia
      if (saved.length) prepareSmsAlerts().catch(() => {});
      return true;
    } catch (e) {
      Alert.alert('No se pudo guardar', e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (idx) => {
    setEditing(idx);
    if (idx === 'new') {
      setName('');
      setPhone('');
      setEmail('');
    } else {
      setName(contacts[idx].name);
      setPhone(formatPhone(contacts[idx].phone));
      setEmail(contacts[idx].email || '');
    }
  };

  const saveEdit = async () => {
    if (!name.trim()) {
      Alert.alert('Falta el nombre', 'Escribe el nombre del contacto.');
      return;
    }
    const p = normalizePhone(phone);
    if (!p.ok) {
      Alert.alert('Teléfono', p.error);
      return;
    }
    const em = normalizeEmail(email);
    if (!em.ok) {
      Alert.alert('Correo', em.error);
      return;
    }
    const entry = { name: name.trim(), phone: p.phone };
    if (em.email) entry.email = em.email;
    const list = editing === 'new' ? [...contacts, entry] : contacts.map((c, i) => (i === editing ? entry : c));
    if (await persist(list)) setEditing(null);
  };

  const remove = (idx) => {
    Alert.alert('Eliminar contacto', `¿Eliminar a ${contacts[idx].name} de tus contactos de emergencia?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar', style: 'destructive', onPress: () => persist(contacts.filter((_, i) => i !== idx)) },
    ]);
  };

  return (
    <View style={styles.root}>
      <Header title="Contactos de emergencia" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={styles.p}>
          Si activas SOS o no confirmas tu regreso a la hora estimada de arribo, cada contacto recibe solo, sin que toques nada, un SMS desde tu teléfono y un aviso por Telegram con tu última posición en UTM y el link a tu ruta. El aviso de Telegram sale del servidor aunque tu teléfono se moje o se apague.
        </Text>

        {contacts.map((c, i) =>
          editing === i ? null : (
            <Card key={`${c.phone}-${i}`}>
              <Text style={styles.name}>{c.name}</Text>
              <Text style={styles.phone}>{formatPhone(c.phone)}</Text>
              {c.email ? <Text style={styles.email}>{c.email}</Text> : null}
              <ButtonRow>
                <BigButton title="Editar" variant="secondary" onPress={() => startEdit(i)} disabled={busy || editing !== null} />
                <BigButton title="Eliminar" variant="danger" onPress={() => remove(i)} disabled={busy || editing !== null} />
              </ButtonRow>
            </Card>
          ),
        )}

        {editing === null && contacts.length ? <TelegramContacts contactsKey={contacts.map((c) => c.phone).join(',')} /> : null}

        {editing !== null ? (
          <Card style={styles.editCard}>
            <Text style={styles.editTitle}>{editing === 'new' ? 'Nuevo contacto' : 'Editar contacto'}</Text>
            <Field label="Nombre" value={name} onChangeText={setName} placeholder="Ej: María (esposa)" autoCapitalize="words" />
            <Field
              label="WhatsApp"
              value={phone}
              onChangeText={setPhone}
              placeholder="9 1234 5678"
              keyboardType="phone-pad"
              hint="Móviles chilenos: 9 1234 5678 (se agrega +56). Otros países: con + y código de país."
            />
            <Field
              label="Correo (opcional)"
              value={email}
              onChangeText={setEmail}
              placeholder="nombre@gmail.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              hint="Recibe un correo con tu posición y la ruta completa si hay una emergencia."
            />
            <BigButton title="Guardar contacto" onPress={saveEdit} loading={busy} />
            <BigButton title="Cancelar" variant="outline" onPress={() => setEditing(null)} disabled={busy} />
          </Card>
        ) : contacts.length < MAX_CONTACTS ? (
          <BigButton title="+ Agregar contacto" onPress={() => startEdit('new')} disabled={busy} />
        ) : (
          <Text style={styles.p}>Máximo {MAX_CONTACTS} contactos.</Text>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingBottom: 40 },
  p: { fontSize: sizes.font, color: colors.textSoft, lineHeight: 22, marginBottom: 8 },
  name: { fontSize: sizes.fontBig, fontWeight: '700', color: colors.text },
  phone: { fontSize: sizes.font, color: colors.text, marginTop: 2, marginBottom: 6 },
  email: { fontSize: sizes.fontSmall, color: colors.textSoft, marginTop: -4, marginBottom: 6 },
  editCard: { borderColor: colors.orange, borderWidth: 2 },
  editTitle: { fontSize: sizes.fontBig, fontWeight: '700', color: colors.text },
});
