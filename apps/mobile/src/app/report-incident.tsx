import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { Incident, IncidentCategory, IncidentSeverity } from '@sync/shared';
import {
  AppButton,
  CATEGORY_META,
  Card,
  IconTile,
  Radius,
  Screen,
  ScreenHeader,
  SegmentedControl,
  Spacing,
  Typography,
  useTheme,
  type SegmentedOption,
} from '@/ui';
import { bleService } from '@/services/bleService';
import { incidentRepository } from '@/db/repositories/incidentRepository';
import { acquireGpsLocation } from '@/services/locationService';

const CATEGORIES: readonly IncidentCategory[] = [
  'medical',
  'fire',
  'flood',
  'structural_collapse',
  'missing_person',
  'resource_request',
  'security',
  'other',
];

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export default function ReportIncidentScreen() {
  const theme = useTheme();

  const [category, setCategory] = useState<IncidentCategory>('medical');
  const [severity, setSeverity] = useState<IncidentSeverity>('high');
  const [note, setNote] = useState('');
  const [latText, setLatText] = useState('');
  const [lonText, setLonText] = useState('');
  const [editingLocation, setEditingLocation] = useState(false);
  const [locationLabel, setLocationLabel] = useState('Checking GPS...');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let mounted = true;
    void acquireGpsLocation().then((reading) => {
      if (!mounted) return;
      if (reading) {
        setLatText(String(reading.latitude));
        setLonText(String(reading.longitude));
        setLocationLabel(
          reading.source === 'gps'
            ? `GPS locked (${reading.latitude.toFixed(4)}, ${reading.longitude.toFixed(4)})`
            : `Last known (${reading.latitude.toFixed(4)}, ${reading.longitude.toFixed(4)})`
        );
      } else {
        setLocationLabel('Location unavailable');
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const severityOptions: readonly SegmentedOption<IncidentSeverity>[] = [
    { value: 'low', label: 'Low', activeColor: theme.severity.low.fg },
    { value: 'medium', label: 'Medium', activeColor: theme.severity.medium.fg },
    { value: 'high', label: 'High', activeColor: theme.severity.high.fg },
    { value: 'critical', label: 'Critical', activeColor: theme.severity.critical.fg },
  ];

  const handleSubmit = async () => {
    setValidationError(null);
    const trimmed = note.trim();
    if (!trimmed) {
      setValidationError('Please add a short note describing what happened.');
      return;
    }

    const lat = latText.trim() ? Number(latText.trim()) : undefined;
    const lon = lonText.trim() ? Number(lonText.trim()) : undefined;
    if (
      (lat !== undefined && (Number.isNaN(lat) || lat < -90 || lat > 90)) ||
      (lon !== undefined && (Number.isNaN(lon) || lon < -180 || lon > 180))
    ) {
      setValidationError('Latitude must be -90 to 90 and Longitude -180 to 180.');
      return;
    }

    const localDevice = bleService.getLocalDevice();
    if (!localDevice) {
      setValidationError('Device identity is still starting up. Try again in a moment.');
      return;
    }

    setSubmitting(true);
    try {
      const now = new Date().toISOString();
      const incident: Incident = {
        incidentId: makeUuid(),
        category,
        severity,
        description: trimmed,
        latitude: lat,
        longitude: lon,
        createdAt: now,
        updatedAt: now,
        status: 'reported',
        reporterId: localDevice.deviceId,
        updatedBy: localDevice.deviceId,
      };

      await incidentRepository.upsertIncidentLww(incident);
      await bleService.broadcastSyncPayload(
        { type: 'INCIDENT_UPSERT', incident },
        severity === 'critical' ? 'critical' : 'high',
        incident.incidentId
      );
      router.back();
    } catch (err: unknown) {
      setValidationError(err instanceof Error ? err.message : 'Failed to save incident.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Screen keyboardAware>
      <ScreenHeader
        title="Report Incident"
        subtitle="Shared with nearby phones automatically"
        onBack={() => router.back()}
      />

      <View style={styles.section}>
        <Text style={[Typography.bodyBold, { color: theme.text }]}>What kind of emergency?</Text>
        <View style={styles.grid}>
          {CATEGORIES.map((cat) => {
            const meta = CATEGORY_META[cat];
            return (
              <IconTile
                key={cat}
                label={meta.label}
                icon={meta.icon}
                selected={category === cat}
                onPress={() => setCategory(cat)}
              />
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={[Typography.bodyBold, { color: theme.text }]}>Severity</Text>
        <SegmentedControl
          options={severityOptions}
          value={severity}
          onChange={setSeverity}
        />
      </View>

      <Card>
        <View style={styles.locHeader}>
          <View style={styles.locTitleRow}>
            <Ionicons name="location-outline" size={20} color={theme.primary} />
            <Text style={[Typography.bodyBold, { color: theme.text }]}>Location</Text>
          </View>
          <TouchableOpacity
            onPress={() => setEditingLocation((v) => !v)}
            style={styles.editLink}
            accessibilityRole="button">
            <Text style={[Typography.captionBold, { color: theme.primary }]}>
              {editingLocation ? 'Done' : 'Edit'}
            </Text>
          </TouchableOpacity>
        </View>

        <Text style={[Typography.caption, { color: theme.mutedText }]}>{locationLabel}</Text>

        {editingLocation ? (
          <View style={styles.coordRow}>
            <TextInput
              style={[
                styles.coordInput,
                Typography.body,
                { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
              ]}
              placeholder="Latitude"
              placeholderTextColor={theme.mutedText}
              keyboardType="numeric"
              value={latText}
              onChangeText={setLatText}
            />
            <TextInput
              style={[
                styles.coordInput,
                Typography.body,
                { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
              ]}
              placeholder="Longitude"
              placeholderTextColor={theme.mutedText}
              keyboardType="numeric"
              value={lonText}
              onChangeText={setLonText}
            />
          </View>
        ) : null}
      </Card>

      <View style={styles.section}>
        <Text style={[Typography.bodyBold, { color: theme.text }]}>Short note</Text>
        <TextInput
          style={[
            styles.noteInput,
            Typography.body,
            {
              color: theme.text,
              borderColor: validationError ? theme.danger : theme.border,
              backgroundColor: theme.surface,
            },
          ]}
          placeholder="Describe people affected, hazards, or access..."
          placeholderTextColor={theme.mutedText}
          multiline
          value={note}
          onChangeText={(val) => {
            setNote(val);
            if (validationError) setValidationError(null);
          }}
        />
        {validationError ? (
          <Text style={[Typography.captionBold, { color: theme.danger }]}>
            {validationError}
          </Text>
        ) : null}
      </View>

      <AppButton
        label="Submit Report"
        variant="danger"
        icon="send"
        loading={submitting}
        onPress={() => void handleSubmit()}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.sm,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  locHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  locTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  editLink: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
  },
  coordRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  coordInput: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
  },
  noteInput: {
    minHeight: 96,
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
    textAlignVertical: 'top',
  },
});
