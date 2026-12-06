import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Resource, ResourceKind } from '@sync/shared';
import {
  AppButton,
  Card,
  Elevation,
  EmptyState,
  Radius,
  Screen,
  ScreenHeader,
  SegmentedControl,
  Spacing,
  Typography,
  formatRelativeTime,
  useTheme,
  type SegmentedOption,
} from '@/ui';
import { resourceRepository } from '@/db/repositories/resourceRepository';
import { bleService } from '@/services/bleService';

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function getResourceIcon(type: string): keyof typeof Ionicons.glyphMap {
  const lower = type.toLowerCase();
  if (lower.includes('water')) return 'water-outline';
  if (lower.includes('med') || lower.includes('first')) return 'medkit-outline';
  if (lower.includes('food')) return 'restaurant-outline';
  if (lower.includes('power') || lower.includes('gen') || lower.includes('battery')) {
    return 'flash-outline';
  }
  return 'cube-outline';
}

export default function ResourcesScreen() {
  const theme = useTheme();
  const [resources, setResources] = useState<Resource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<ResourceKind>('offer');

  const [modalOpen, setModalOpen] = useState(false);
  const [formKind, setFormKind] = useState<ResourceKind>('offer');
  const [resourceType, setResourceType] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [location, setLocation] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await resourceRepository.getAllResources();
      setResources(list);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load resources');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const run = () => {
      if (mounted) void load();
    };
    run();
    const unsub = bleService.subscribe(run);
    return () => {
      mounted = false;
      unsub();
    };
  }, [load]);

  const tabOptions: readonly SegmentedOption<ResourceKind>[] = [
    { value: 'offer', label: 'Offered' },
    { value: 'request', label: 'Requested' },
  ];

  const filtered = resources.filter((r) => r.kind === tab);

  const handleOpenAdd = () => {
    setFormKind(tab);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async () => {
    setFormError(null);
    const localDevice = bleService.getLocalDevice();
    if (!localDevice) {
      setFormError('Device is still starting up. Try again shortly.');
      return;
    }
    if (!resourceType.trim()) {
      setFormError('Please enter what item or supply this is.');
      return;
    }
    if (!location.trim()) {
      setFormError('Please enter a pickup or drop-off location.');
      return;
    }
    const qty = parseInt(quantity, 10);
    if (Number.isNaN(qty) || qty < 1) {
      setFormError('Quantity must be at least 1.');
      return;
    }

    setSubmitting(true);
    try {
      const now = new Date().toISOString();
      const resource: Resource = {
        resourceId: makeUuid(),
        providerId: localDevice.deviceId,
        kind: formKind,
        resourceType: resourceType.trim(),
        quantity: qty,
        location: location.trim(),
        available: true,
        createdAt: now,
        updatedAt: now,
      };
      await resourceRepository.upsertResource(resource);
      await bleService.broadcastSyncPayload({ type: 'RESOURCE_UPSERT', resource }, 'normal');
      setResourceType('');
      setQuantity('1');
      setLocation('');
      setTab(formKind);
      setModalOpen(false);
      void load();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Could not save resource');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleAvailable = async (res: Resource) => {
    const updated: Resource = {
      ...res,
      available: !res.available,
      updatedAt: new Date().toISOString(),
    };
    await resourceRepository.upsertResource(updated);
    await bleService.broadcastSyncPayload({ type: 'RESOURCE_UPSERT', resource: updated }, 'normal');
    void load();
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <Screen>
        <ScreenHeader
          title="Resources"
          subtitle="Supplies offered and needed nearby"
        />

        <SegmentedControl options={tabOptions} value={tab} onChange={setTab} />

        {loading ? (
          <Card>
            <ActivityIndicator size="small" color={theme.primary} />
          </Card>
        ) : error ? (
          <EmptyState
            icon="alert-circle-outline"
            title="Could not load resources"
            description={error}
            actionLabel="Retry"
            onAction={() => void load()}
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="cube-outline"
            title={tab === 'offer' ? 'No supplies offered yet' : 'No supply requests yet'}
            description={
              tab === 'offer'
                ? 'Tap + to share water, food, medical kits, or power with people nearby.'
                : 'Tap + to request critical supplies from nearby responders.'
            }
            actionLabel={tab === 'offer' ? 'Offer supplies' : 'Request supplies'}
            onAction={handleOpenAdd}
          />
        ) : (
          <View style={styles.list}>
            {filtered.map((res) => (
              <Card key={res.resourceId}>
                <View style={styles.cardTop}>
                  <View style={styles.titleRow}>
                    <View style={[styles.iconBox, { backgroundColor: theme.surfaceElevated }]}>
                      <Ionicons
                        name={getResourceIcon(res.resourceType)}
                        size={22}
                        color={theme.primary}
                      />
                    </View>
                    <View style={styles.titleText}>
                      <Text style={[Typography.bodyBold, { color: theme.text }]}>
                        {res.resourceType} × {res.quantity}
                      </Text>
                      <Text style={[Typography.caption, { color: theme.mutedText }]}>
                        {res.location} · {formatRelativeTime(res.updatedAt)}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.cardBottom}>
                  <View
                    style={[
                      styles.availPill,
                      {
                        backgroundColor: res.available ? theme.successBg : theme.surfaceElevated,
                      },
                    ]}>
                    <Ionicons
                      name={res.available ? 'checkmark-circle' : 'close-circle'}
                      size={14}
                      color={res.available ? theme.success : theme.mutedText}
                    />
                    <Text
                      style={[
                        Typography.captionBold,
                        { color: res.available ? theme.success : theme.mutedText },
                      ]}>
                      {res.available ? 'Available' : 'Unavailable'}
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={() => void handleToggleAvailable(res)}
                    style={styles.toggleBtn}
                    accessibilityRole="button">
                    <Text style={[Typography.captionBold, { color: theme.primary }]}>
                      {res.available ? 'Mark used' : 'Mark available'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </Card>
            ))}
          </View>
        )}
      </Screen>

      <TouchableOpacity
        onPress={handleOpenAdd}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Add resource offer or request"
        style={[styles.fab, Elevation.md, { backgroundColor: theme.primary }]}>
        <Ionicons name="add" size={28} color={theme.onPrimary} />
      </TouchableOpacity>

      <Modal
        visible={modalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setModalOpen(false)}>
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}>
            <Text style={[Typography.section, { color: theme.text }]}>
              {formKind === 'offer' ? 'Offer supplies' : 'Request supplies'}
            </Text>

            <SegmentedControl options={tabOptions} value={formKind} onChange={setFormKind} />

            <TextInput
              style={[
                styles.input,
                Typography.body,
                { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
              ]}
              placeholder="Item (e.g. Drinking Water, First Aid)"
              placeholderTextColor={theme.mutedText}
              value={resourceType}
              onChangeText={setResourceType}
            />

            <View style={styles.row}>
              <TextInput
                style={[
                  styles.input,
                  styles.qtyInput,
                  Typography.body,
                  { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
                ]}
                placeholder="Qty"
                placeholderTextColor={theme.mutedText}
                keyboardType="numeric"
                value={quantity}
                onChangeText={setQuantity}
              />
              <TextInput
                style={[
                  styles.input,
                  styles.locInput,
                  Typography.body,
                  { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
                ]}
                placeholder="Location or landmark"
                placeholderTextColor={theme.mutedText}
                value={location}
                onChangeText={setLocation}
              />
            </View>

            {formError ? (
              <Text style={[Typography.captionBold, { color: theme.danger }]}>{formError}</Text>
            ) : null}

            <View style={styles.row}>
              <AppButton
                label="Cancel"
                variant="secondary"
                onPress={() => setModalOpen(false)}
                style={styles.flexBtn}
              />
              <AppButton
                label="Share"
                loading={submitting}
                onPress={() => void handleSubmit()}
                style={styles.flexBtn}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  list: { gap: Spacing.md },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, flex: 1 },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleText: { flex: 1, gap: 2 },
  cardBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  availPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.sm,
  },
  toggleBtn: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
  },
  fab: {
    position: 'absolute',
    right: Spacing.lg,
    bottom: Spacing.xl,
    width: 56,
    height: 56,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
  },
  row: { flexDirection: 'row', gap: Spacing.sm },
  qtyInput: { width: 88 },
  locInput: { flex: 1 },
  flexBtn: { flex: 1 },
});
