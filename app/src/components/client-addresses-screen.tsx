import { useCallback, useEffect, useState } from 'react';
import * as Location from 'expo-location';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { useAuth } from '@/components/auth-provider';
import { BrandScreenHeader } from '@/components/brand-screen-header';
import { LocationPicker } from '@/components/location-picker';
import { KlippColors } from '@/lib/brand';
import { EmptyState, KlippAccordion, KlippTextField, PrimaryButton, SurfaceCard } from '@/components/ui-primitives';
import { supabase } from '../../lib/supabase';
import type { Address } from '@/lib/types';

type SavedAddress = Address;
type AddressCoordinate = { latitude: number; longitude: number };

export function ClientAddressesScreen() {
  const { session } = useAuth();
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [coordinate, setCoordinate] = useState<AddressCoordinate | null>(null);
  const [label, setLabel] = useState('');
  const [street, setStreet] = useState('');
  const [references, setReferences] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAddresses = useCallback(async () => {
    if (!session?.user.id) {
      setAddresses([]);
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const { data, error: addressError } = await supabase.from('addresses').select('id, client_id, label, street, references_text, location, created_at').eq('client_id', session.user.id).order('created_at', { ascending: false });
      if (addressError) setError(addressError.message);
      else setAddresses((data ?? []) as SavedAddress[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos cargar tus direcciones. Comprueba tu conexión.');
    } finally {
      setLoading(false);
    }
  }, [session?.user.id]);

  useFocusEffect(useCallback(() => { void loadAddresses(); }, [loadAddresses]));


  useEffect(() => {
    if (!coordinate) return;
    let active = true;
    void Location.reverseGeocodeAsync(coordinate).then((places) => {
      if (!active) return;
      const place = places[0];
      if (place) {
        const streetName = [place.street, place.streetNumber].filter(Boolean).join(' ');
        setStreet([streetName, place.district || place.subregion, place.city || place.region].filter(Boolean).join(', '));
      } else {
        setStreet(`${coordinate.latitude.toFixed(5)}, ${coordinate.longitude.toFixed(5)}`);
      }
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'No pudimos encontrar la dirección de este punto.');
    });
    return () => { active = false; };
  }, [coordinate]);

  async function locateCurrentPosition() {
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setError('Permite el acceso a tu ubicación para guardar una dirección por GPS.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setCoordinate({ latitude: position.coords.latitude, longitude: position.coords.longitude });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos obtener tu ubicación actual.');
    }
  }

  async function refresh() {
    setRefreshing(true);
    try {
      await loadAddresses();
    } finally {
      setRefreshing(false);
    }
  }

  async function saveAddress() {
    if (!session?.user.id || !coordinate) {
      setError('Comparte tu ubicación o ajusta el pin en el mapa.');
      return;
    }
    if (!references.trim()) {
      setError('Escribe referencias para que el profesional pueda ubicar la dirección.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const { data: addressId, error: saveError } = await supabase.rpc('save_address_at_location', {
        p_lat: coordinate.latitude,
        p_lng: coordinate.longitude,
        p_address_text: street.trim() || null,
        p_landmark_notes: references.trim(),
      });
      if (saveError) {
        setError(saveError.message);
        return;
      }
      if (typeof addressId !== 'string') {
        setError('No recibimos la confirmación de la dirección guardada. Actualiza la lista antes de volver a intentarlo.');
        await loadAddresses();
        return;
      }
      const labelValue = label.trim();
      const { error: labelError } = labelValue
        ? await supabase.from('addresses').update({ label: labelValue }).eq('id', addressId).eq('client_id', session.user.id)
        : { error: null };
      setLabel('');
      setReferences('');
      if (!labelError) setNotice('Dirección guardada.');
      await loadAddresses();
      if (labelError) setError(`La ubicación se guardó, pero no se pudo actualizar su nombre: ${labelError.message}`);
    } catch {
      setError('No pudimos confirmar el guardado. Actualiza la lista de direcciones antes de repetir la operación.');
      try { await loadAddresses(); } catch { /* Keep the original save error visible. */ }
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <View style={styles.centered}><ActivityIndicator color={KlippColors.blueDark} /><Text style={styles.body}>Cargando direcciones...</Text></View>;

  return (
    <ScrollView contentContainerStyle={styles.page} refreshControl={<RefreshControl onRefresh={() => void refresh()} refreshing={refreshing} tintColor={KlippColors.blueDark} />} keyboardShouldPersistTaps="handled">
      <BrandScreenHeader eyebrow="TU CUENTA" title="Mis direcciones" subtitle="Guarda ubicaciones con GPS para tus próximos servicios." />
      {addresses.length === 0 && (
        <EmptyState
          title="Todavía no tienes direcciones"
          description="Guarda tu casa o trabajo una vez y podrás seleccionarlos en tus próximas reservas."
        />
      )}
      {addresses.map((address) => (
        <SurfaceCard key={address.id} style={styles.addressCard}>
          <Text style={styles.cardTitle}>{address.label || 'Dirección'}</Text>
          {!!address.street && <Text style={styles.body}>{address.street}</Text>}
          {!!address.references_text && <Text style={styles.body}>Referencias: {address.references_text}</Text>}
        </SurfaceCard>
      ))}

      <KlippAccordion title="Añadir dirección" subtitle="Guarda una ubicación con GPS para futuras reservas." defaultExpanded>
        <View style={{ gap: 12 }}>
        <KlippTextField
          label="Nombre para identificarla"
          value={label}
          onChangeText={setLabel}
          placeholder="Casa, trabajo..."
          maxLength={50}
        />
        <Text style={styles.label}>Ubicación del servicio</Text>
        {coordinate ? (
          <>
            <LocationPicker coordinate={coordinate} onChange={setCoordinate} />
            <KlippTextField
              label="Dirección aproximada"
              value={street}
              onChangeText={setStreet}
              placeholder="Calle, sector y ciudad"
            />
            <PrimaryButton
              title="Usar mi ubicación actual"
              variant="secondary"
              onPress={() => void locateCurrentPosition()}
              style={{ width: '100%' }}
            />
          </>
        ) : (
          <PrimaryButton
            title="Compartir ubicación para continuar"
            variant="secondary"
            onPress={() => void locateCurrentPosition()}
            style={{ width: '100%' }}
          />
        )}
        <KlippTextField
          label="Indicaciones / Punto de referencia"
          multiline
          maxLength={500}
          onChangeText={setReferences}
          placeholder="Puntos de referencia para llegar"
          value={references}
          inputStyle={{ minHeight: 82, textAlignVertical: 'top' }}
        />
        {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        {notice && <Text accessibilityRole="status" style={styles.success}>{notice}</Text>}
        <PrimaryButton
          title={saving ? 'Guardando dirección…' : 'Guardar dirección'}
          loading={saving}
          disabled={saving}
          onPress={() => void saveAddress()}
          style={{ width: '100%' }}
        />
        </View>
      </KlippAccordion>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { width: '100%', maxWidth: 980, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 16, paddingBottom: 48, gap: 20, backgroundColor: KlippColors.canvas, flexGrow: 1 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12, padding: 24, backgroundColor: KlippColors.canvas },
  title: { color: KlippColors.navy, fontSize: 28, fontWeight: '700' },
  body: { color: KlippColors.muted, fontSize: 14, lineHeight: 21 },
  addressCard: { padding: 18, borderRadius: 22, borderWidth: 1, borderColor: KlippColors.border, backgroundColor: KlippColors.white, gap: 7 },
  cardTitle: { color: KlippColors.navy, fontSize: 16, fontWeight: '700' },
  form: { marginTop: 8, padding: 20, borderRadius: 24, borderWidth: 1, borderColor: KlippColors.border, backgroundColor: KlippColors.white, gap: 12 },
  sectionTitle: { color: KlippColors.navy, fontSize: 18, fontWeight: '700', marginBottom: 3 },
  label: { color: KlippColors.slate, fontSize: 13, fontWeight: '700', marginTop: 3 },
  input: { minHeight: 50, borderWidth: 1, borderColor: KlippColors.border, borderRadius: 14, paddingHorizontal: 13, color: KlippColors.navy, backgroundColor: KlippColors.white, fontSize: 15 },
  multiline: { minHeight: 78, paddingVertical: 10, textAlignVertical: 'top' },
  locationButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, backgroundColor: KlippColors.surfaceBlue },
  locationButtonText: { color: KlippColors.blueDark, fontSize: 14, fontWeight: '700' },
  button: { minHeight: 52, marginTop: 6, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: KlippColors.blueDark },
  buttonText: { color: KlippColors.white, fontSize: 15, fontWeight: '700' },
  disabled: { opacity: 0.55 },
  error: { color: KlippColors.danger, fontSize: 14, lineHeight: 20 },
  success: { color: KlippColors.success, fontSize: 14 },
});