// Contactos de emergencia: nombre + WhatsApp. Se guardan con PUT /api/me/contacts.
import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BigButton, Card, Field, Header } from '../components/ui';
import { colors, sizes } from '../theme';
import { api } from '../data';
import { formatPhone, normalizePhone } from '../logic';

const MAX_CONTACTS = 5;

export default function ContactsScreen({ contacts: initial, onBack, onSaved }) {
  const [contacts, setContacts] = useState(initial || []);
  const [editing, setEditing] = useState(null); // índice o 'new'
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);

  const persist = async (list) => {
    setBusy(true);
    try {
      const r = await api.saveContacts(list);
      const saved = (r && r.contacts) || list;
      setContacts(saved);
      onSaved && onSaved(saved);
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
    } else {
      setName(contacts[idx].name);
      setPhone(formatPhone(contacts[idx].phone));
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
    const entry = { name: name.trim(), phone: p.phone };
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
          Si no confirmas tu regreso a la hora estimada de arribo, cada contacto recibe un WhatsApp con tu última posición en UTM y el link a tu ruta completa.
        </Text>

        {contacts.map((c, i) =>
          editing === i ? null : (
            <Card key={`${c.phone}-${i}`}>
              <Text style={styles.name}>{c.name}</Text>
              <Text style={styles.phone}>{formatPhone(c.phone)}</Text>
              <View style={styles.row}>
                <BigButton title="Editar" variant="secondary" onPress={() => startEdit(i)} style={styles.half} disabled={busy || editing !== null} />
                <BigButton title="Eliminar" variant="danger" onPress={() => remove(i)} style={styles.half} disabled={busy || editing !== null} />
              </View>
            </Card>
          ),
        )}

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
  p: { fontSize: sizes.font, color: colors.textSoft, lineHeight: 25, marginBottom: 8 },
  name: { fontSize: sizes.fontBig, fontWeight: '900', color: colors.navy },
  phone: { fontSize: sizes.font, color: colors.text, marginTop: 2, marginBottom: 6 },
  row: { flexDirection: 'row' },
  half: { flex: 1, marginHorizontal: 4 },
  editCard: { borderColor: colors.orange, borderWidth: 2 },
  editTitle: { fontSize: sizes.fontBig, fontWeight: '900', color: colors.navy },
});
