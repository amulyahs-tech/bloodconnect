import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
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
import { fetchCities, getLastSourceMode, searchBlood } from '../services/api';
import { dialPhone, getFreshnessInfo, getStockBadge } from '../utils/formatters';
import BloodGroupBadge from '../components/BloodGroupBadge';
import DisclaimerBanner from '../components/DisclaimerBanner';

const GROUP_OPTIONS = ['ALL', ...BLOOD_GROUPS];
const FEATURED_CITIES = ['All', 'Mysuru', 'Bengaluru', 'Mumbai', 'Delhi', 'Chennai', 'Hyderabad', 'Kolkata'];
const FRESHNESS_OPTIONS = [
  { key: 'all', label: 'All Freshness' },
  { key: 'green', label: '🟢 ≤ 2 Days' },
  { key: 'yellow', label: '🟡 2–4 Days' },
  { key: 'red', label: '🔴 > 4 Days' },
];

export default function SearchScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const [cityQuery, setCityQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('ALL');
  const [freshnessFilter, setFreshnessFilter] = useState('all');
  const [onlyAvailable, setOnlyAvailable] = useState(true);
  const [results, setResults] = useState([]);
  const [cities, setCities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sourceMode, setSourceMode] = useState('offline');

  const loadResults = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const data = await searchBlood({
        city: cityQuery === 'All' ? '' : cityQuery,
        group: selectedGroup,
        onlyAvailable,
        freshness: freshnessFilter,
      });
      setResults(data.results || []);
      setSourceMode(getLastSourceMode());
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cityQuery, selectedGroup, onlyAvailable, freshnessFilter]);

  useEffect(() => {
    fetchCities().then(setCities).catch(() => {});
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadResults(false);
    }, [loadResults])
  );

  const renderItem = ({ item }) => {
    const stockBadge = getStockBadge(item.available_units);
    const freshness = getFreshnessInfo(item.last_update_timestamp);

    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.85}
        onPress={() => navigation.navigate('BankDetail', { bankId: item.bank_id, bankName: item.bank_name })}
      >
        <View style={styles.cardTop}>
          <BloodGroupBadge group={item.blood_group} />
          <View style={styles.cardHeaderText}>
            <Text style={styles.bankName} numberOfLines={2}>
              {item.bank_name}
            </Text>
            <Text style={styles.cityText} numberOfLines={1}>
              {item.city}, {item.state}
            </Text>
          </View>
          <View style={[styles.unitBox, { backgroundColor: stockBadge.bg }]}>
            <Text style={[styles.unitNumber, { color: stockBadge.color }]}>{item.available_units}</Text>
            <Text style={[styles.unitLabel, { color: stockBadge.color }]}>units</Text>
          </View>
        </View>

        <View style={styles.metaRow}>
          <View style={[styles.pill, { backgroundColor: stockBadge.bg }]}>
            <Text style={[styles.pillText, { color: stockBadge.color }]}>{stockBadge.label}</Text>
          </View>
          <View style={[styles.pill, { backgroundColor: freshness.bg }]}>
            <Text style={[styles.pillText, { color: freshness.color }]}>{freshness.label}</Text>
          </View>
        </View>

        <View style={styles.cardActions}>
          <TouchableOpacity
            style={styles.callBtn}
            onPress={() => dialPhone(item.phone)}
          >
            <Ionicons name="call" size={15} color="#FFF" />
            <Text style={styles.callBtnText}>{item.phone}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.detailsBtn}
            onPress={() => navigation.navigate('BankDetail', { bankId: item.bank_id, bankName: item.bank_name })}
          >
            <Text style={styles.detailsBtnText}>View Bank</Text>
            <Ionicons name="chevron-forward" size={15} color={COLORS.primary} />
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 8) + 4 }]}>
        <View style={styles.headerTitleRow}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={styles.appTitle}>BloodConnect</Text>
            <Text style={styles.appSubtitle} numberOfLines={1}>Zero-Login Blood Availability</Text>
          </View>
          <View style={[styles.modeBadge, sourceMode === 'live' ? styles.modeLive : styles.modeOffline]}>
            <View style={[styles.dot, { backgroundColor: sourceMode === 'live' ? COLORS.success : COLORS.info }]} />
            <Text style={styles.modeText}>{sourceMode === 'live' ? 'Live API' : 'Local Seed'}</Text>
          </View>
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={COLORS.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Filter by city, state, or blood bank..."
            placeholderTextColor={COLORS.textMuted}
            value={cityQuery}
            onChangeText={setCityQuery}
            returnKeyType="search"
          />
          {cityQuery.length > 0 && (
            <TouchableOpacity onPress={() => setCityQuery('')}>
              <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.loadingText}>Searching blood inventory...</Text>
        </View>
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item) => `${item.bank_id}-${item.blood_group}`}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={
            <View style={styles.filtersContainer}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
                {FEATURED_CITIES.map((c) => {
                  const active = (c === 'All' && !cityQuery) || cityQuery.toLowerCase() === c.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={c}
                      style={[styles.cityChip, active && styles.cityChipActive]}
                      onPress={() => setCityQuery(c === 'All' ? '' : c)}
                    >
                      <Text style={[styles.cityChipText, active && styles.cityChipTextActive]}>{c}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.groupsRow}>
                {GROUP_OPTIONS.map((grp) => {
                  const active = selectedGroup === grp;
                  return (
                    <TouchableOpacity
                      key={grp}
                      style={[styles.groupChip, active && styles.groupChipActive]}
                      onPress={() => setSelectedGroup(grp)}
                    >
                      <Text style={[styles.groupChipText, active && styles.groupChipTextActive]}>
                        {grp === 'ALL' ? 'All Groups' : grp}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.groupsRow}>
                {FRESHNESS_OPTIONS.map((opt) => {
                  const active = freshnessFilter === opt.key;
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      style={[styles.freshChip, active && styles.freshChipActive]}
                      onPress={() => setFreshnessFilter(opt.key)}
                    >
                      <Text style={[styles.freshChipText, active && styles.freshChipTextActive]}>{opt.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <View style={styles.filterFooter}>
                <Text style={styles.countText}>
                  {results.length} {results.length === 1 ? 'record' : 'records'} across {cities.length || 45} cities
                </Text>
                <View style={styles.switchWrap}>
                  <Text style={styles.switchLabel}>In stock only</Text>
                  <Switch
                    value={onlyAvailable}
                    onValueChange={setOnlyAvailable}
                    trackColor={{ false: COLORS.border, true: COLORS.primaryLight }}
                    thumbColor={onlyAvailable ? COLORS.primary : '#CBD5E1'}
                  />
                </View>
              </View>

              <DisclaimerBanner compact />
            </View>
          }
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => loadResults(true)} colors={[COLORS.primary]} />
          }
          ListEmptyComponent={
            <View style={styles.centerState}>
              <Ionicons name="water-outline" size={44} color={COLORS.textMuted} />
              <Text style={styles.emptyTitle}>No matching inventory found</Text>
              <Text style={styles.emptySub}>Try clearing the city filter or turning off "In stock only".</Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, minHeight: 0, backgroundColor: COLORS.background },
  header: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  filtersContainer: {
    paddingTop: 8,
    paddingBottom: 4,
  },
  headerTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  appTitle: { fontSize: 22, fontWeight: '800', color: COLORS.primary },
  appSubtitle: { fontSize: 12, color: COLORS.textSecondary, marginTop: 1 },
  modeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  modeLive: { backgroundColor: COLORS.successBg },
  modeOffline: { backgroundColor: COLORS.infoBg },
  dot: { width: 7, height: 7, borderRadius: 4, marginRight: 6 },
  modeText: { fontSize: 11, fontWeight: '700', color: COLORS.text },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  searchInput: { flex: 1, marginLeft: 8, fontSize: 14, color: COLORS.text },
  chipsRow: { paddingVertical: 8, gap: 8 },
  cityChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceMuted,
    marginRight: 8,
  },
  cityChipActive: { backgroundColor: COLORS.text },
  cityChipText: { fontSize: 12, fontWeight: '600', color: COLORS.textSecondary },
  cityChipTextActive: { color: '#FFF' },
  groupsRow: { paddingBottom: 6, gap: 8 },
  groupChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    marginRight: 8,
  },
  groupChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  groupChipText: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  groupChipTextActive: { color: '#FFF' },
  freshChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
    marginRight: 8,
  },
  freshChipActive: { backgroundColor: COLORS.text, borderColor: COLORS.text },
  freshChipText: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  freshChipTextActive: { color: '#FFF' },
  filterFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  countText: { fontSize: 12, color: COLORS.textMuted, fontWeight: '600' },
  switchWrap: { flexDirection: 'row', alignItems: 'center' },
  switchLabel: { fontSize: 12, color: COLORS.textSecondary, marginRight: 6, fontWeight: '600' },
  listContent: { paddingHorizontal: 16, paddingBottom: 24 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.card,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center' },
  cardHeaderText: { flex: 1, marginHorizontal: 12 },
  bankName: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  cityText: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  unitBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    minWidth: 56,
  },
  unitNumber: { fontSize: 18, fontWeight: '800' },
  unitLabel: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  pillText: { fontSize: 11, fontWeight: '700' },
  freshnessWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  freshnessText: { fontSize: 11, fontWeight: '600', marginLeft: 4 },
  cardActions: { flexDirection: 'row', marginTop: 10, gap: 10 },
  callBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingVertical: 9,
    gap: 6,
  },
  callBtnText: { color: '#FFF', fontWeight: '700', fontSize: 13 },
  detailsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primarySoft,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
    gap: 4,
  },
  detailsBtnText: { color: COLORS.primary, fontWeight: '700', fontSize: 13 },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  loadingText: { marginTop: 10, color: COLORS.textSecondary, fontSize: 14 },
  emptyTitle: { marginTop: 12, fontSize: 16, fontWeight: '700', color: COLORS.text },
  emptySub: { marginTop: 4, fontSize: 13, color: COLORS.textMuted, textAlign: 'center' },
});
