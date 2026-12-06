import React, { useCallback, useEffect, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Modal,
  Alert,
  useColorScheme,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  INCIDENT_LIFECYCLE_STATUSES,
  type HelpRequest,
  type Incident,
  type IncidentCategory,
  type IncidentSeverity,
  type IncidentStatus,
} from '@sync/shared';
import { Colors } from '@/constants/theme';
import { incidentRepository } from '@/db/repositories/incidentRepository';
import { bleService } from '@/services/bleService';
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

const SEVERITIES: readonly IncidentSeverity[] = ['low', 'medium', 'high', 'critical'];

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

export default function IncidentsScreen() {
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];

  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [severityFilter, setSeverityFilter] = useState<IncidentSeverity | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<IncidentStatus | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<IncidentCategory | 'all'>('all');

  // Report modal state
  const [showReportModal, setShowReportModal] = useState(false);
  const [category, setCategory] = useState<IncidentCategory>('medical');
  const [severity, setSeverity] = useState<IncidentSeverity>('high');
  const [description, setDescription] = useState('');
  const [latText, setLatText] = useState('');
  const [lonText, setLonText] = useState('');
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Detail modal state
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null);
  const [helpRequests, setHelpRequests] = useState<HelpRequest[]>([]);
  const [helpType, setHelpType] = useState('Medical Supplies');
  const [helpDesc, setHelpDesc] = useState('');

  const loadIncidents = useCallback(async () => {
    const list = await incidentRepository.getIncidents({
      severity: severityFilter,
      status: statusFilter,
      category: categoryFilter,
    });
    setIncidents(list);
    if (selectedIncident) {
      const updated = await incidentRepository.getIncidentById(selectedIncident.incidentId);
      if (updated) {
        setSelectedIncident(updated);
        const hrs = await incidentRepository.getHelpRequestsForIncident(updated.incidentId);
        setHelpRequests(hrs);
      }
    }
  }, [severityFilter, statusFilter, categoryFilter, selectedIncident]);

  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      incidentRepository
        .getIncidents({
          severity: severityFilter,
          status: statusFilter,
          category: categoryFilter,
        })
        .then((list) => {
          if (mounted) setIncidents(list);
        });
    };
    refresh();
    const unsub = bleService.subscribe(refresh);
    return () => {
      mounted = false;
      unsub();
    };
  }, [severityFilter, statusFilter, categoryFilter]);

  const handleFetchGps = async () => {
    setGpsStatus('Acquiring GPS...');
    const reading = await acquireGpsLocation();
    if (reading) {
      setLatText(String(reading.latitude));
      setLonText(String(reading.longitude));
      setGpsStatus(reading.source === 'gps' ? 'GPS locked' : 'Last-known GPS used');
    } else {
      setGpsStatus('GPS unavailable — enter manually if known');
    }
  };

  const handleSubmitIncident = async () => {
    const localDevice = bleService.getLocalDevice();
    if (!localDevice) {
      Alert.alert('Not Ready', 'Local device identity is still initializing.');
      return;
    }
    if (!description.trim()) {
      Alert.alert('Validation', 'Please enter an incident description.');
      return;
    }

    const lat = latText.trim() ? Number(latText.trim()) : undefined;
    const lon = lonText.trim() ? Number(lonText.trim()) : undefined;
    if ((lat !== undefined && (Number.isNaN(lat) || lat < -90 || lat > 90)) ||
        (lon !== undefined && (Number.isNaN(lon) || lon < -180 || lon > 180))) {
      Alert.alert('Invalid GPS', 'Latitude must be -90..90 and Longitude -180..180.');
      return;
    }

    setSubmitting(true);
    try {
      const now = new Date().toISOString();
      const incident: Incident = {
        incidentId: makeUuid(),
        category,
        severity,
        description: description.trim(),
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

      setDescription('');
      setLatText('');
      setLonText('');
      setGpsStatus(null);
      setShowReportModal(false);
      await loadIncidents();
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenDetail = async (inc: Incident) => {
    setSelectedIncident(inc);
    const hrs = await incidentRepository.getHelpRequestsForIncident(inc.incidentId);
    setHelpRequests(hrs);
  };

  const handleUpdateStatus = async (newStatus: IncidentStatus) => {
    const localDevice = bleService.getLocalDevice();
    if (!selectedIncident || !localDevice) return;
    const now = new Date().toISOString();

    const { incident } = await incidentRepository.applyStatusUpdateLww(
      selectedIncident.incidentId,
      newStatus,
      now,
      localDevice.deviceId
    );
    if (incident) {
      setSelectedIncident(incident);
      await bleService.broadcastSyncPayload(
        {
          type: 'INCIDENT_STATUS_UPDATE',
          incidentId: incident.incidentId,
          status: newStatus,
          updatedAt: now,
          updatedBy: localDevice.deviceId,
        },
        'high',
        incident.incidentId
      );
      await loadIncidents();
    }
  };

  const handleAddHelpRequest = async () => {
    const localDevice = bleService.getLocalDevice();
    if (!selectedIncident || !localDevice || !helpDesc.trim()) return;
    const now = new Date().toISOString();
    const hr: HelpRequest = {
      helpRequestId: makeUuid(),
      incidentId: selectedIncident.incidentId,
      requesterId: localDevice.deviceId,
      helpType: helpType.trim() || 'Assistance',
      urgency: selectedIncident.severity,
      description: helpDesc.trim(),
      status: 'open',
      createdAt: now,
      updatedAt: now,
    };

    await incidentRepository.upsertHelpRequest(hr);
    await bleService.broadcastSyncPayload(
      { type: 'HELP_REQUEST_UPSERT', helpRequest: hr },
      'high',
      selectedIncident.incidentId
    );
    setHelpDesc('');
    setHelpRequests(await incidentRepository.getHelpRequestsForIncident(selectedIncident.incidentId));
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.headerRow}>
          <View>
            <Text style={[styles.title, { color: colors.text }]}>SYNC Incidents</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              Multi-Hop Incident &amp; Status Mesh
            </Text>
          </View>
          <TouchableOpacity
            style={styles.reportBtn}
            onPress={() => setShowReportModal(true)}>
            <Text style={styles.reportBtnText}>+ Report</Text>
          </TouchableOpacity>
        </View>

        {/* Filters */}
        <View style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
          <Text style={[styles.filterLabel, { color: colors.textSecondary }]}>Severity</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.pillRow}>
              {(['all', ...SEVERITIES] as const).map((s) => (
                <TouchableOpacity
                  key={s}
                  style={[styles.pill, severityFilter === s && styles.pillActive]}
                  onPress={() => setSeverityFilter(s)}>
                  <Text style={[styles.pillText, severityFilter === s && styles.pillTextActive]}>
                    {s.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>

          <Text style={[styles.filterLabel, { color: colors.textSecondary }]}>Status</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.pillRow}>
              {(['all', ...INCIDENT_LIFECYCLE_STATUSES] as const).map((st) => (
                <TouchableOpacity
                  key={st}
                  style={[styles.pill, statusFilter === st && styles.pillActive]}
                  onPress={() => setStatusFilter(st)}>
                  <Text style={[styles.pillText, statusFilter === st && styles.pillTextActive]}>
                    {st.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>

          <Text style={[styles.filterLabel, { color: colors.textSecondary }]}>Type</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.pillRow}>
              {(['all', ...CATEGORIES] as const).map((cat) => (
                <TouchableOpacity
                  key={cat}
                  style={[styles.pill, categoryFilter === cat && styles.pillActive]}
                  onPress={() => setCategoryFilter(cat)}>
                  <Text style={[styles.pillText, categoryFilter === cat && styles.pillTextActive]}>
                    {cat.replace('_', ' ').toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>
        </View>

        {/* Incident List */}
        {incidents.length === 0 ? (
          <View style={[styles.emptyBox, { backgroundColor: colors.backgroundElement }]}>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              No incidents matching filters. Tap &quot;+ Report&quot; or Quick SOS.
            </Text>
          </View>
        ) : (
          incidents.map((inc) => (
            <TouchableOpacity
              key={inc.incidentId}
              style={[styles.incidentCard, { backgroundColor: colors.backgroundElement }]}
              onPress={() => void handleOpenDetail(inc)}>
              <View style={styles.cardTopRow}>
                <Text style={[styles.sevBadge, inc.severity === 'critical' ? styles.sevCritical : inc.severity === 'high' ? styles.sevHigh : styles.sevNormal]}>
                  {inc.severity.toUpperCase()}
                </Text>
                <Text style={[styles.statusChip, { color: colors.tint }]}>
                  {inc.status.toUpperCase()}
                </Text>
              </View>
              <Text style={[styles.catTitle, { color: colors.text }]}>
                {inc.category.replace('_', ' ').toUpperCase()}
              </Text>
              <Text style={[styles.incDesc, { color: colors.text }]} numberOfLines={2}>
                {inc.description}
              </Text>
              <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                {inc.latitude !== undefined && inc.longitude !== undefined
                  ? `GPS: ${inc.latitude.toFixed(4)}, ${inc.longitude.toFixed(4)} · `
                  : 'No GPS · '}
                Updated {new Date(inc.updatedAt).toLocaleTimeString()}
              </Text>
            </TouchableOpacity>
          ))
        )}
      </ScrollView>

      {/* Report Incident Modal */}
      <Modal visible={showReportModal} animationType="slide" onRequestClose={() => setShowReportModal(false)}>
        <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
          <ScrollView contentContainerStyle={styles.scrollContent}>
            <View style={styles.headerRow}>
              <Text style={[styles.title, { color: colors.text }]}>Report Incident</Text>
              <TouchableOpacity onPress={() => setShowReportModal(false)}>
                <Text style={[styles.closeLink, { color: colors.tint }]}>Cancel</Text>
              </TouchableOpacity>
            </View>

            <Text style={[styles.filterLabel, { color: colors.textSecondary }]}>Category</Text>
            <View style={styles.wrapRow}>
              {CATEGORIES.map((c) => (
                <TouchableOpacity
                  key={c}
                  style={[styles.pill, category === c && styles.pillActive]}
                  onPress={() => setCategory(c)}>
                  <Text style={[styles.pillText, category === c && styles.pillTextActive]}>
                    {c.replace('_', ' ').toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={[styles.filterLabel, { color: colors.textSecondary }]}>Severity</Text>
            <View style={styles.wrapRow}>
              {SEVERITIES.map((s) => (
                <TouchableOpacity
                  key={s}
                  style={[styles.pill, severity === s && styles.pillActive]}
                  onPress={() => setSeverity(s)}>
                  <Text style={[styles.pillText, severity === s && styles.pillTextActive]}>
                    {s.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={[styles.filterLabel, { color: colors.textSecondary }]}>Description</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border }]}
              placeholder="Describe casualties, hazards, or access..."
              placeholderTextColor={colors.textSecondary}
              multiline
              value={description}
              onChangeText={setDescription}
            />

            <View style={styles.gpsHeader}>
              <Text style={[styles.filterLabel, { color: colors.textSecondary }]}>GPS Coordinates (Optional)</Text>
              <TouchableOpacity onPress={() => void handleFetchGps()}>
                <Text style={[styles.closeLink, { color: colors.tint }]}>Use Device GPS</Text>
              </TouchableOpacity>
            </View>
            {gpsStatus && <Text style={[styles.metaText, { color: colors.tint }]}>{gpsStatus}</Text>}
            <View style={styles.coordRow}>
              <TextInput
                style={[styles.coordInput, { color: colors.text, borderColor: colors.border }]}
                placeholder="Latitude"
                placeholderTextColor={colors.textSecondary}
                keyboardType="numeric"
                value={latText}
                onChangeText={setLatText}
              />
              <TextInput
                style={[styles.coordInput, { color: colors.text, borderColor: colors.border }]}
                placeholder="Longitude"
                placeholderTextColor={colors.textSecondary}
                keyboardType="numeric"
                value={lonText}
                onChangeText={setLonText}
              />
            </View>

            <TouchableOpacity
              style={[styles.submitBtn, submitting && { opacity: 0.6 }]}
              disabled={submitting}
              onPress={() => void handleSubmitIncident()}>
              <Text style={styles.submitBtnText}>
                {submitting ? 'Broadcasting...' : 'Create & Broadcast Incident'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Incident Detail Modal */}
      <Modal
        visible={selectedIncident !== null}
        animationType="slide"
        onRequestClose={() => setSelectedIncident(null)}>
        <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
          <ScrollView contentContainerStyle={styles.scrollContent}>
            <View style={styles.headerRow}>
              <Text style={[styles.title, { color: colors.text }]}>Incident Detail</Text>
              <TouchableOpacity onPress={() => setSelectedIncident(null)}>
                <Text style={[styles.closeLink, { color: colors.tint }]}>Close</Text>
              </TouchableOpacity>
            </View>

            {selectedIncident && (
              <>
                <View style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
                  <Text style={[styles.catTitle, { color: colors.text }]}>
                    {selectedIncident.category.replace('_', ' ').toUpperCase()} · {selectedIncident.severity.toUpperCase()}
                  </Text>
                  <Text style={[styles.incDesc, { color: colors.text }]}>{selectedIncident.description}</Text>
                  <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                    Status: {selectedIncident.status.toUpperCase()}
                  </Text>
                  <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                    Reporter: {selectedIncident.reporterId.substring(0, 8)}...
                  </Text>
                  {selectedIncident.latitude !== undefined && selectedIncident.longitude !== undefined && (
                    <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                      GPS: {selectedIncident.latitude}, {selectedIncident.longitude}
                    </Text>
                  )}
                </View>

                <View style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
                  <Text style={[styles.catTitle, { color: colors.text }]}>Update Status (LWW Sync)</Text>
                  <View style={styles.wrapRow}>
                    {INCIDENT_LIFECYCLE_STATUSES.map((st) => (
                      <TouchableOpacity
                        key={st}
                        style={[styles.pill, selectedIncident.status === st && styles.pillActive]}
                        onPress={() => void handleUpdateStatus(st)}>
                        <Text style={[styles.pillText, selectedIncident.status === st && styles.pillTextActive]}>
                          {st.toUpperCase()}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                <View style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
                  <Text style={[styles.catTitle, { color: colors.text }]}>
                    Linked Help Requests ({helpRequests.length})
                  </Text>
                  <TextInput
                    style={[styles.smallInput, { color: colors.text, borderColor: colors.border }]}
                    placeholder="Help type (e.g. Ambulance, Water)"
                    placeholderTextColor={colors.textSecondary}
                    value={helpType}
                    onChangeText={setHelpType}
                  />
                  <TextInput
                    style={[styles.smallInput, { color: colors.text, borderColor: colors.border }]}
                    placeholder="Details for help request..."
                    placeholderTextColor={colors.textSecondary}
                    value={helpDesc}
                    onChangeText={setHelpDesc}
                  />
                  <TouchableOpacity style={styles.submitBtn} onPress={() => void handleAddHelpRequest()}>
                    <Text style={styles.submitBtnText}>Broadcast Help Request</Text>
                  </TouchableOpacity>

                  {helpRequests.map((hr) => (
                    <View key={hr.helpRequestId} style={styles.helpRow}>
                      <Text style={[styles.catTitle, { color: colors.text }]}>{hr.helpType}</Text>
                      <Text style={[styles.incDesc, { color: colors.textSecondary }]}>{hr.description}</Text>
                    </View>
                  ))}
                </View>
              </>
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 40, gap: 14 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 24, fontWeight: '800' },
  subtitle: { fontSize: 13, marginTop: 2 },
  reportBtn: { backgroundColor: '#c0392b', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  reportBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  closeLink: { fontSize: 15, fontWeight: '700' },
  card: { borderRadius: 12, padding: 14, gap: 8 },
  filterLabel: { fontSize: 12, fontWeight: '700', marginTop: 4 },
  pillRow: { flexDirection: 'row', gap: 6 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: 'rgba(128,128,128,0.16)',
  },
  pillActive: { backgroundColor: '#2980b9' },
  pillText: { fontSize: 11, fontWeight: '700', color: '#7f8c8d' },
  pillTextActive: { color: '#fff' },
  emptyBox: { padding: 24, borderRadius: 12, alignItems: 'center' },
  emptyText: { fontSize: 13, textAlign: 'center' },
  incidentCard: { borderRadius: 12, padding: 14, gap: 6 },
  cardTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sevBadge: { fontSize: 10, fontWeight: '800', color: '#fff', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' },
  sevCritical: { backgroundColor: '#c0392b' },
  sevHigh: { backgroundColor: '#d35400' },
  sevNormal: { backgroundColor: '#2980b9' },
  statusChip: { fontSize: 11, fontWeight: '800' },
  catTitle: { fontSize: 14, fontWeight: '700' },
  incDesc: { fontSize: 13, lineHeight: 18 },
  metaText: { fontSize: 11 },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, minHeight: 80, textAlignVertical: 'top' },
  smallInput: { borderWidth: 1, borderRadius: 8, padding: 8, fontSize: 13 },
  gpsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  coordRow: { flexDirection: 'row', gap: 10 },
  coordInput: { flex: 1, borderWidth: 1, borderRadius: 8, padding: 10 },
  submitBtn: { backgroundColor: '#c0392b', paddingVertical: 12, borderRadius: 10, alignItems: 'center', marginTop: 6 },
  submitBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  helpRow: { borderTopWidth: 1, borderTopColor: 'rgba(128,128,128,0.2)', paddingTop: 8, gap: 2 },
});
