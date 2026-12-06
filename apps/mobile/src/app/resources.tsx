import React, { useCallback, useEffect, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  useColorScheme,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Resource, ResourceKind } from '@sync/shared';
import { Colors } from '@/constants/theme';
import { resourceRepository } from '@/db/repositories/resourceRepository';
import { bleService } from '@/services/bleService';

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export default function ResourcesScreen() {
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];

  const [resources, setResources] = useState<Resource[]>([]);
  const [kind, setKind] = useState<ResourceKind>('offer');
  const [resourceType, setResourceType] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [location, setLocation] = useState('');

  const loadResources = useCallback(async () => {
    setResources(await resourceRepository.getAllResources());
  }, []);

  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      resourceRepository.getAllResources().then((list) => {
        if (mounted) setResources(list);
      });
    };
    refresh();
    const unsub = bleService.subscribe(refresh);
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const handleSubmit = async () => {
    const localDevice = bleService.getLocalDevice();
    if (!localDevice) return;
    if (!resourceType.trim() || !location.trim()) {
      Alert.alert('Validation', 'Please enter resource type and location.');
      return;
    }
    const qty = parseInt(quantity, 10);
    if (Number.isNaN(qty) || qty < 1) {
      Alert.alert('Validation', 'Quantity must be at least 1.');
      return;
    }

    const now = new Date().toISOString();
    const resource: Resource = {
      resourceId: makeUuid(),
      providerId: localDevice.deviceId,
      kind,
      resourceType: resourceType.trim(),
      quantity: qty,
      location: location.trim(),
      available: true,
      createdAt: now,
      updatedAt: now,
    };

    await resourceRepository.upsertResource(resource);
    await bleService.broadcastSyncPayload(
      { type: 'RESOURCE_UPSERT', resource },
      'normal'
    );
    setResourceType('');
    setQuantity('1');
    setLocation('');
    await loadResources();
  };

  const handleToggleAvailable = async (res: Resource) => {
    const updated: Resource = {
      ...res,
      available: !res.available,
      updatedAt: new Date().toISOString(),
    };
    await resourceRepository.upsertResource(updated);
    await bleService.broadcastSyncPayload(
      { type: 'RESOURCE_UPSERT', resource: updated },
      'normal'
    );
    await loadResources();
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View>
          <Text style={[styles.title, { color: colors.text }]}>SYNC Resources</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Offers &amp; Requests across the Mesh
          </Text>
        </View>

        <View style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>Offer or Request Resource</Text>
          <View style={styles.row}>
            {(['offer', 'request'] as const).map((k) => (
              <TouchableOpacity
                key={k}
                style={[styles.kindBtn, kind === k && styles.kindBtnActive]}
                onPress={() => setKind(k)}>
                <Text style={[styles.kindText, kind === k && styles.kindTextActive]}>
                  {k.toUpperCase()}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput
            style={[styles.input, { color: colors.text, borderColor: colors.border }]}
            placeholder="Resource type (e.g. Water, First Aid, Generator)"
            placeholderTextColor={colors.textSecondary}
            value={resourceType}
            onChangeText={setResourceType}
          />
          <View style={styles.row}>
            <TextInput
              style={[styles.input, styles.qtyInput, { color: colors.text, borderColor: colors.border }]}
              placeholder="Qty"
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
              value={quantity}
              onChangeText={setQuantity}
            />
            <TextInput
              style={[styles.input, styles.locInput, { color: colors.text, borderColor: colors.border }]}
              placeholder="Location / Landmark"
              placeholderTextColor={colors.textSecondary}
              value={location}
              onChangeText={setLocation}
            />
          </View>
          <TouchableOpacity style={styles.submitBtn} onPress={() => void handleSubmit()}>
            <Text style={styles.submitText}>Publish &amp; Broadcast</Text>
          </TouchableOpacity>
        </View>

        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Known Resources ({resources.length})
        </Text>
        {resources.length === 0 ? (
          <View style={[styles.emptyBox, { backgroundColor: colors.backgroundElement }]}>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              No resources recorded yet.
            </Text>
          </View>
        ) : (
          resources.map((res) => (
            <View key={res.resourceId} style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
              <View style={styles.headerRow}>
                <Text style={[styles.badge, res.kind === 'offer' ? styles.badgeOffer : styles.badgeReq]}>
                  {res.kind.toUpperCase()}
                </Text>
                <TouchableOpacity onPress={() => void handleToggleAvailable(res)}>
                  <Text style={[styles.availText, { color: res.available ? '#27ae60' : '#7f8c8d' }]}>
                    {res.available ? '● AVAILABLE' : '○ UNAVAILABLE'}
                  </Text>
                </TouchableOpacity>
              </View>
              <Text style={[styles.cardTitle, { color: colors.text }]}>
                {res.resourceType} × {res.quantity}
              </Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                Location: {res.location}
              </Text>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 40, gap: 14 },
  title: { fontSize: 24, fontWeight: '800' },
  subtitle: { fontSize: 13, marginTop: 2 },
  card: { borderRadius: 12, padding: 14, gap: 10 },
  cardTitle: { fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 10 },
  kindBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, backgroundColor: 'rgba(128,128,128,0.16)', alignItems: 'center' },
  kindBtnActive: { backgroundColor: '#2980b9' },
  kindText: { fontWeight: '700', fontSize: 12, color: '#7f8c8d' },
  kindTextActive: { color: '#fff' },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, fontSize: 14 },
  qtyInput: { width: 80 },
  locInput: { flex: 1 },
  submitBtn: { backgroundColor: '#27ae60', paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  submitText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  emptyBox: { padding: 24, borderRadius: 12, alignItems: 'center' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badge: { fontSize: 10, fontWeight: '800', color: '#fff', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' },
  badgeOffer: { backgroundColor: '#27ae60' },
  badgeReq: { backgroundColor: '#d35400' },
  availText: { fontSize: 11, fontWeight: '800' },
});
