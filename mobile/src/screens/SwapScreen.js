import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BLOOD_GROUPS, COLORS, SHADOWS } from '../constants/theme';
import { executeBloodSwap, fetchBankDetail, fetchBloodBanks, fetchSwaps } from '../services/api';
import { formatReadableDate } from '../utils/formatters';
import BloodGroupBadge from '../components/BloodGroupBadge';

function notifyUser(title, msg) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(`${title}: ${msg}`);
  } else {
    Alert.alert(title, msg);
  }
}

export default function SwapScreen() {
  const insets = useSafeAreaInsets();
  const [banks, setBanks] = useState([]);
  const [fromBankId, setFromBankId] = useState(1);
  const [toBankId, setToBankId] = useState(2);
  const [fromDetail, setFromDetail] = useState(null);
  const [toDetail, setToDetail] = useState(null);
  const [giveGroup, setGiveGroup] = useState('B+');
  const [giveUnits, setGiveUnits] = useState('2');
  const [mutualSwap, setMutualSwap] = useState(true);
  const [receiveGroup, setReceiveGroup] = useState('A+');
  const [receiveUnits, setReceiveUnits] = useState('2');
  const [notes, setNotes] = useState('');
  const [swaps, setSwaps] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [bannerMsg, setBannerMsg] = useState('');
  const [pickerTarget, setPickerTarget] = useState(null);
  const [bankFilter, setBankFilter] = useState('');

  useEffect(() => {
    fetchBloodBanks()
      .then((res) => setBanks(res.bloodBanks || []))
      .catch(() => {});
  }, []);

  const loadData = useCallback(async () => {
    try {
      const [fromRes, toRes, swapsRes] = await Promise.all([
        fetchBankDetail(fromBankId),
        fetchBankDetail(toBankId),
        fetchSwaps(25),
      ]);
      setFromDetail(fromRes);
      setToDetail(toRes);
      setSwaps(swapsRes.swaps || []);
    } catch {
      // ignore initial error
    }
  }, [fromBankId, toBankId]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const getAvailable = (detail, group) => {
    const row = (detail?.inventory || []).find((i) => i.blood_group === group);
    return Number(row?.available_units || 0);
  };

  const handleSwap = async () => {
    const gUnits = parseInt(giveUnits || '0', 10);
    const rUnits = mutualSwap ? parseInt(receiveUnits || '0', 10) : 0;

    if (fromBankId === toBankId) {
      notifyUser('Invalid Selection', 'Source and partner blood banks must be different.');
      return;
    }
    if (Number.isNaN(gUnits) || gUnits < 1) {
      notifyUser('Invalid Units', 'Enter at least 1 unit to send.');
      return;
    }
    if (mutualSwap && (Number.isNaN(rUnits) || rUnits < 1)) {
      notifyUser('Invalid Units', 'Enter at least 1 unit to receive for a mutual swap.');
      return;
    }

    setSubmitting(true);
    setBannerMsg('');
    try {
      const res = await executeBloodSwap({
        fromBankId,
        toBankId,
        giveBloodGroup: giveGroup,
        giveUnits: gUnits,
        receiveBloodGroup: mutualSwap ? receiveGroup : null,
        receiveUnits: rUnits,
        notes: notes.trim(),
      });
      setNotes('');
      await loadData();
      setBannerMsg(res.message || 'Blood swap completed and synced.');
    } catch (err) {
      notifyUser('Swap Failed', err.message || 'Could not complete swap.');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredBanks = banks.filter((b) => {
    if (!bankFilter.trim()) return true;
    const q = bankFilter.trim().toLowerCase();
    return b.name.toLowerCase().includes(q) || b.city.toLowerCase().includes(q);
  });

  const fromAvail = getAvailable(fromDetail, giveGroup);
  const toAvail = getAvailable(toDetail, receiveGroup);

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 8) + 4 }]}>
        <Text style={styles.title}>Blood Bank Swap</Text>
        <Text style={styles.subtitle}>Zero-login mutual blood exchange &amp; unit transfers</Text>
      </View>

      {!!bannerMsg && (
        <View style={styles.successBanner}>
          <Ionicons name="checkmark-circle" size={18} color={COLORS.success} />
          <Text style={styles.successText}>{bannerMsg}</Text>
        </View>
      )}

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.label}>1. SOURCE BLOOD BANK (SENDING)</Text>
          <TouchableOpacity style={styles.pickerBtn} onPress={() => setPickerTarget('from')}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={styles.bankName} numberOfLines={1}>
                {fromDetail?.bank?.name || 'Select source bank...'}
              </Text>
              {fromDetail?.bank && (
                <Text style={styles.bankCity}>{fromDetail.bank.city}, {fromDetail.bank.state}</Text>
              )}
            </View>
            <Ionicons name="chevron-down" size={18} color={COLORS.primary} />
          </TouchableOpacity>

          <Text style={styles.subLabel}>Blood Group to Send ({fromAvail} units available)</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.groupStrip}>
            {BLOOD_GROUPS.map((g) => (
              <TouchableOpacity
                key={g}
                style={[styles.groupPill, giveGroup === g && styles.groupPillActive]}
                onPress={() => setGiveGroup(g)}
              >
                <Text style={[styles.groupPillText, giveGroup === g && styles.groupPillTextActive]}>{g}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <View style={styles.inlineRow}>
            <Text style={styles.inlineLabel}>Units to Send:</Text>
            <TextInput
              style={styles.numInput}
              keyboardType="number-pad"
              value={giveUnits}
              onChangeText={(t) => setGiveUnits(t.replace(/[^0-9]/g, ''))}
            />
          </View>

          <View style={styles.divider} />

          <Text style={styles.label}>2. PARTNER BLOOD BANK (RECEIVING)</Text>
          <TouchableOpacity style={styles.pickerBtn} onPress={() => setPickerTarget('to')}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={styles.bankName} numberOfLines={1}>
                {toDetail?.bank?.name || 'Select partner bank...'}
              </Text>
              {toDetail?.bank && (
                <Text style={styles.bankCity}>{toDetail.bank.city}, {toDetail.bank.state}</Text>
              )}
            </View>
            <Ionicons name="chevron-down" size={18} color={COLORS.primary} />
          </TouchableOpacity>

          <View style={styles.switchRow}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={styles.switchTitle}>Mutual Swap (Exchange Units)</Text>
              <Text style={styles.switchSub}>Turn off for a one-way emergency transfer</Text>
            </View>
            <Switch
              value={mutualSwap}
              onValueChange={setMutualSwap}
              trackColor={{ false: COLORS.border, true: COLORS.primaryLight }}
              thumbColor={mutualSwap ? COLORS.primary : '#CBD5E1'}
            />
          </View>

          {mutualSwap && (
            <>
              <Text style={styles.subLabel}>Blood Group to Receive Back ({toAvail} units available)</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.groupStrip}>
                {BLOOD_GROUPS.map((g) => (
                  <TouchableOpacity
                    key={g}
                    style={[styles.groupPill, receiveGroup === g && styles.groupPillActive]}
                    onPress={() => setReceiveGroup(g)}
                  >
                    <Text style={[styles.groupPillText, receiveGroup === g && styles.groupPillTextActive]}>{g}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <View style={styles.inlineRow}>
                <Text style={styles.inlineLabel}>Units to Receive:</Text>
                <TextInput
                  style={styles.numInput}
                  keyboardType="number-pad"
                  value={receiveUnits}
                  onChangeText={(t) => setReceiveUnits(t.replace(/[^0-9]/g, ''))}
                />
              </View>
            </>
          )}

          <TextInput
            style={styles.noteInput}
            placeholder="Optional note (e.g. Emergency surgery exchange)"
            placeholderTextColor={COLORS.textMuted}
            value={notes}
            onChangeText={setNotes}
          />

          <TouchableOpacity
            style={[styles.submitBtn, submitting && { opacity: 0.65 }]}
            disabled={submitting}
            onPress={handleSwap}
          >
            {submitting ? (
              <ActivityIndicator size="small" color="#FFF" />
            ) : (
              <>
                <Ionicons name="swap-horizontal" size={18} color="#FFF" />
                <Text style={styles.submitBtnText}>
                  {mutualSwap ? 'Execute Blood Swap' : 'Send Blood Transfer'}
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.historyTitle}>Recent Blood Swaps ({swaps.length})</Text>
          {swaps.length === 0 ? (
            <Text style={styles.emptyText}>No swaps recorded yet. Execute a swap above to update both banks atomically.</Text>
          ) : (
            swaps.map((s) => (
              <View key={s.swap_id} style={styles.swapRow}>
                <View style={styles.swapBadges}>
                  <BloodGroupBadge group={s.give_blood_group} size="sm" />
                  <Text style={styles.arrowText}>{s.swap_type === 'swap' ? '⇄' : '→'}</Text>
                  {s.receive_blood_group && <BloodGroupBadge group={s.receive_blood_group} size="sm" />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.swapBanks}>
                    {s.from_bank_name} ({s.from_city}) {s.swap_type === 'swap' ? '⇄' : '→'} {s.to_bank_name} ({s.to_city})
                  </Text>
                  <Text style={styles.swapUnits}>
                    Sent {s.give_units}× {s.give_blood_group}
                    {s.receive_units > 0 ? ` • Received ${s.receive_units}× ${s.receive_blood_group}` : ' • One-way transfer'}
                  </Text>
                  {!!s.notes && <Text style={styles.swapNote}>{s.notes}</Text>}
                  <Text style={styles.swapTime}>{formatReadableDate(s.created_at)}</Text>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      <Modal visible={pickerTarget !== null} animationType="slide" onRequestClose={() => setPickerTarget(null)}>
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>
              {pickerTarget === 'from' ? 'Select Source Bank' : 'Select Partner Bank'}
            </Text>
            <TouchableOpacity onPress={() => setPickerTarget(null)}>
              <Ionicons name="close" size={26} color={COLORS.text} />
            </TouchableOpacity>
          </View>
          <View style={styles.modalSearchBox}>
            <Ionicons name="search" size={18} color={COLORS.textMuted} />
            <TextInput
              style={styles.modalSearchInput}
              placeholder="Search by bank name or city..."
              placeholderTextColor={COLORS.textMuted}
              value={bankFilter}
              onChangeText={setBankFilter}
            />
          </View>
          <FlatList
            data={filteredBanks}
            keyExtractor={(b) => String(b.bank_id)}
            renderItem={({ item }) => {
              const activeId = pickerTarget === 'from' ? fromBankId : toBankId;
              const selected = item.bank_id === activeId;
              return (
                <TouchableOpacity
                  style={[styles.pickerRow, selected && styles.pickerRowActive]}
                  onPress={() => {
                    if (pickerTarget === 'from') setFromBankId(item.bank_id);
                    else setToBankId(item.bank_id);
                    setPickerTarget(null);
                    setBannerMsg('');
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pickerName}>{item.name}</Text>
                    <Text style={styles.pickerCity}>{item.city}, {item.state}</Text>
                  </View>
                  {selected && <Ionicons name="checkmark-circle" size={22} color={COLORS.primary} />}
                </TouchableOpacity>
              );
            }}
          />
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, minHeight: 0, backgroundColor: COLORS.background },
  header: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  title: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  subtitle: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.successBg,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  successText: { flex: 1, fontSize: 13, fontWeight: '600', color: COLORS.success },
  content: { padding: 14, paddingBottom: 32 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.card,
  },
  label: { fontSize: 11, fontWeight: '800', color: COLORS.primary, letterSpacing: 0.5 },
  pickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    padding: 12,
    borderRadius: 12,
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.primaryLight,
  },
  bankName: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  bankCity: { fontSize: 12, color: COLORS.textSecondary, marginTop: 1 },
  subLabel: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary, marginTop: 12, marginBottom: 6 },
  groupStrip: { flexGrow: 0, marginBottom: 10 },
  groupPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    marginRight: 8,
  },
  groupPillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  groupPillText: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  groupPillTextActive: { color: '#FFF' },
  inlineRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  inlineLabel: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  numInput: {
    width: 84,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.text,
  },
  divider: { height: 1, backgroundColor: COLORS.border, marginVertical: 14 },
  switchRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  switchTitle: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  switchSub: { fontSize: 11, color: COLORS.textMuted },
  noteInput: {
    marginTop: 12,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 12,
    fontSize: 13,
    color: COLORS.text,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 13,
    marginTop: 14,
    gap: 8,
  },
  submitBtnText: { color: '#FFF', fontSize: 15, fontWeight: '800' },
  historyTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text, marginBottom: 8 },
  emptyText: { fontSize: 13, color: COLORS.textMuted, lineHeight: 19 },
  swapRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
    gap: 10,
  },
  swapBadges: { alignItems: 'center', gap: 2 },
  arrowText: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
  swapBanks: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  swapUnits: { fontSize: 12, fontWeight: '600', color: COLORS.primary, marginTop: 2 },
  swapNote: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  swapTime: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  modalContainer: { flex: 1, backgroundColor: COLORS.background, paddingTop: 42 },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  modalSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    margin: 14,
    paddingHorizontal: 12,
    height: 44,
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modalSearchInput: { flex: 1, minWidth: 0, marginLeft: 8, fontSize: 14, color: COLORS.text },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  pickerRowActive: { backgroundColor: COLORS.primarySoft },
  pickerName: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  pickerCity: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
});
