// Se muestra si la app se compiló sin la dirección de Supabase (en vez de cerrarse con un error).
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Card } from '../components/ui';
import { colors, sizes } from '../theme';

export default function SetupScreen() {
  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.body}>
      <View style={styles.hero}>
        <Text style={styles.logo}>🛶</Text>
        <Text style={styles.title}>Kayak Seguro</Text>
      </View>
      <Card>
        <Text style={styles.h}>Falta configurar el servidor</Text>
        <Text style={styles.p}>
          Esta versión de la app no trae la dirección del proyecto de Supabase, así que todavía no puede guardar zarpes ni avisar a tus contactos.
        </Text>
        <Text style={styles.p}>
          Para quien compila la app: en app.json, dentro de "expo" → "extra", completa "supabaseUrl" (https://xxxx.supabase.co) y "supabaseAnonKey" (la clave pública
          "anon" o "publishable" del proyecto) y vuelve a generar el APK.
        </Text>
        <Text style={styles.p}>Mientras tanto, si sales al mar avisa a alguien en tierra tu hora de regreso. Emergencias marítimas: 137.</Text>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingTop: 24, paddingBottom: 40 },
  hero: { backgroundColor: colors.navy, borderRadius: 14, padding: 16, marginBottom: 16, alignItems: 'center' },
  logo: { fontSize: 38 },
  title: { fontSize: 26, fontWeight: '700', color: colors.white, marginTop: 4 },
  h: { fontSize: sizes.fontBig, fontWeight: '700', color: colors.navy, marginBottom: 8 },
  p: { fontSize: sizes.font, color: colors.text, lineHeight: 22, marginBottom: 10 },
});
