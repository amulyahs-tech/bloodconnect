import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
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
import { fetchCities, getCitiesInstant, getLastSourceMode, searchBlood, searchBloodInstant } from '../services/api';
import { dialPhone, getFreshnessInfo } from '../utils/formatters';
import BloodGroupBadge from '../components/BloodGroupBadge';
import DisclaimerBanner from '../components/DisclaimerBanner';

const GROUP_OPTIONS = ['ALL', ...BLOOD_GROUPS];
const FRESHNESS_OPTIONS = [
  { key: 'all', label: 'All' },
  { key: 'green', label: '🟢 ≤2d' },
  { key: 'yellow', label: '🟡 2–4d' },
  { key: 'red', label: '🔴 >4d' },
];

export default function SearchScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const [cityQuery, setCityQuery] = useState('');
  const [selectedCity, setSelectedCity] = useState('');
  const [cities, setCities] = useState(() => getCitiesInstant());
  const [cityModalVisible, setCityModalVisible] = useState(false);
  const [citySearch, setCitySearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('ALL');
  const [freshnessFilter, setFreshnessFilter] = useState('all');
  const [onlyAvailable, setOnlyAvailable] = useState(true);
  const [results, setResults] = useState(() =>
    searchBloodInstant({ onlyAvailable: true })
  );
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const hasLiveDataRef = useRef(false);

  useEffect(() => {
    fetchCities().then((list) => setCities(list || [])).catch(() => {});
  }, []);

  const loadResults = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);

    try {
      const effectiveCity = selectedCity || cityQuery;
      if (!hasLiveDataRef.current) {
        const instant = searchBloodInstant({
          city: effectiveCity,
          group: selectedGroup,
          onlyAvailable,
          freshness: freshnessFilter,
        });
        const instantFiltered =
          selectedCity && cityQuery.trim()
            ? instant.filter((r) =>
                r.bank_name.toLowerCase().includes(cityQuery.trim().toLowerCase()) ||
                r.city.toLowerCase().includes(cityQuery.trim().toLowerCase())
              )
            : instant;
        setResults(instantFiltered);
      }

      const data = await searchBlood({
        city: effectiveCity,
        group: selectedGroup,
        onlyAvailable,
        freshness: freshnessFilter,
      });
      hasLiveDataRef.current = getLastSourceMode() === 'live';
      const rawResults = data.results || [];
      const filtered =
        selectedCity && cityQuery.trim()
          ? rawResults.filter((r) =>
              r.bank_name.toLowerCase().includes(cityQuery.trim().toLowerCase()) ||
              r.city.toLowerCase().includes(cityQuery.trim().toLowerCase())
            )
          : rawResults;
      setResults(filtered);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cityQuery, selectedCity, selectedGroup, onlyAvailable, freshnessFilter]);

  useFocusEffect(
    useCallback(() => {
      loadResults(false);
    }, [loadResults])
  );

  useEffect(() => {
    const timer = setInterval(() => {
      loadResults(false);
    }, 30 * 60 * 1000);
    return () => clearInterval(timer);
  }, [loadResults]);

  const renderItem = ({ item }) => {
    const freshness = getFreshnessInfo(item.last_update_timestamp);
    const outOfStock = Number(item.available_units) <= 0;

    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.85}
        onPress={() => navigation.navigate('BankDetail', { bankId: item.bank_id, bankName: item.bank_name })}
      >
        <View style={styles.cardTop}>
          <BloodGroupBadge group={item.blood_group} />
          <View style={styles.cardHeaderText}>
            <Text style={styles.bankName} numberOfLines={1}>
              {item.bank_name}
            </Text>
            <Text style={styles.cityText} numberOfLines={1}>
              {item.city}, {item.state}
            </Text>
          </View>
          <View style={[styles.unitBox, outOfStock ? styles.unitBoxEmpty : styles.unitBoxAvail]}>
            <Text style={[styles.unitNumber, { color: outOfStock ? COLORS.textMuted : COLORS.primary }]}>
              {item.available_units}
            </Text>
            <Text style={[styles.unitLabel, { color: outOfStock ? COLORS.textMuted : COLORS.primary }]}>
              units
            </Text>
          </View>
        </View>

        <View style={styles.cardFooter}>
          <View style={[styles.pill, { backgroundColor: freshness.bg, borderColor: freshness.border }]}>
            <Text style={[styles.pillText, { color: freshness.color }]}>{freshness.label}</Text>
          </View>
          <TouchableOpacity style={styles.callBtn} onPress={() => dialPhone(item.phone)}>
            <Ionicons name="call" size={14} color="#FFF" />
            <Text style={styles.callBtnText}>Call</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 8) + 4 }]}>
        <View style={styles.headerTop}>
          <Text style={styles.appTitle}>BloodConnect</Text>
          <Text style={styles.countText}>{results.length} matches</Text>
        </View>

        <View style={styles.searchRow}>
          <TouchableOpacity
            style={[styles.citySelectBtn, selectedCity && styles.citySelectBtnActive]}
            onPress={() => setCityModalVisible(true)}
          >
            <Ionicons
              name="location-outline"
              size={15}
              color={selectedCity ? '#FFF' : COLORS.primary}
            />
            <Text
              style={[styles.citySelectText, selectedCity && styles.citySelectTextActive]}
              numberOfLines={1}
            >
              {selectedCity || 'All Cities'}
            </Text>
            <Ionicons
              name="chevron-down"
              size={14}
              color={selectedCity ? '#FFF' : COLORS.textSecondary}
            />
          </TouchableOpacity>

          <View style={styles.searchBox}>
            <Ionicons name="search" size={16} color={COLORS.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search bank..."
              placeholderTextColor={COLORS.textMuted}
              value={cityQuery}
              onChangeText={setCityQuery}
              returnKeyType="search"
            />
            {cityQuery.length > 0 && (
              <TouchableOpacity onPress={() => setCityQuery('')}>
                <Ionicons name="close-circle" size={17} color={COLORS.textMuted} />
              </TouchableOpacity>
            )}
          </View>
        </View>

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
                  {grp === 'ALL' ? 'All' : grp}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.loadingText}>Loading blood availability...</Text>
        </View>
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item) => `${item.bank_id}-${item.blood_group}`}
          renderItem={renderItem}
          initialNumToRender={12}
          maxToRenderPerBatch={15}
          windowSize={7}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={
            <View style={styles.filtersContainer}>
              <View style={styles.filterRow}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1, minWidth: 0 }}>
                  {FRESHNESS_OPTIONS.map((opt) => {
                    const active = freshnessFilter === opt.key;
                    const activeBg =
                      opt.key === 'green'
                        ? COLORS.success
                        : opt.key === 'yellow'
                          ? COLORS.warningBorder
                          : opt.key === 'red'
                            ? COLORS.danger
                            : COLORS.text;
                    const activeTxt = opt.key === 'yellow' ? '#422006' : '#FFF';
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        style={[
                          styles.freshChip,
                          active && { backgroundColor: activeBg, borderColor: activeBg },
                        ]}
                        onPress={() => setFreshnessFilter(opt.key)}
                      >
                        <Text style={[styles.freshChipText, active && { color: activeTxt }]}>
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
                <View style={styles.switchWrap}>
                  <Text style={styles.switchLabel}>In stock</Text>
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
              <Ionicons name="search-outline" size={40} color={COLORS.textMuted} />
              <Text style={styles.emptyTitle}>No matching records</Text>
              <Text style={styles.emptySub}>Try another city or turn off "In stock".</Text>
            </View>
          }
        />
      )}

      <Modal
        visible={cityModalVisible}
        animationType="slide"
        onRequestClose={() => setCityModalVisible(false)}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Select City ({cities.length})</Text>
            <TouchableOpacity onPress={() => setCityModalVisible(false)}>
              <Ionicons name="close" size={24} color={COLORS.text} />
            </TouchableOpacity>
          </View>
          <View style={styles.modalSearchBox}>
            <Ionicons name="search" size={17} color={COLORS.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Filter city or state..."
              placeholderTextColor={COLORS.textMuted}
              value={citySearch}
              onChangeText={setCitySearch}
            />
          </View>
          <FlatList
            data={[
              { city: '', state: 'Show blood banks across all cities', bankCount: null },
              ...cities.filter((c) => {
                if (!citySearch.trim()) return true;
                const q = citySearch.trim().toLowerCase();
                return c.city.toLowerCase().includes(q) || c.state.toLowerCase().includes(q);
              }),
            ]}
            keyExtractor={(item) => item.city || 'ALL_CITIES'}
            renderItem={({ item }) => {
              const active = selectedCity === item.city;
              return (
                <TouchableOpacity
                  style={[styles.cityOptionRow, active && styles.cityOptionRowActive]}
                  onPress={() => {
                    setSelectedCity(item.city);
                    setCityModalVisible(false);
                  }}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.cityOptionName}>{item.city || 'All Cities'}</Text>
                    <Text style={styles.cityOptionSub}>
                      {item.state}
                      {item.bankCount ? ` • ${item.bankCount} bank${item.bankCount > 1 ? 's' : ''}` : ''}
                    </Text>
                  </View>
                  {active && <Ionicons name="checkmark-circle" size={20} color={COLORS.primary} />}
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
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 8,
  },
  appTitle: { fontSize: 21, fontWeight: '800', color: COLORS.text },
  countText: { fontSize: 12, color: COLORS.textMuted, fontWeight: '600' },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  citySelectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primarySoft,
    borderColor: COLORS.primaryLight,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    height: 42,
    maxWidth: 150,
    gap: 5,
  },
  citySelectBtnActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  citySelectText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primary,
    flexShrink: 1,
  },
  citySelectTextActive: {
    color: '#FFF',
  },
  searchBox: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 12,
    paddingHorizontal: 10,
    height: 42,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  searchInput: { flex: 1, minWidth: 0, marginLeft: 8, fontSize: 14, color: COLORS.text },
  groupsRow: { paddingTop: 10, gap: 6 },
  groupChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    marginRight: 6,
  },
  groupChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  groupChipText: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  groupChipTextActive: { color: '#FFF' },
  filtersContainer: { paddingTop: 8, paddingBottom: 4 },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 4,
  },
  freshChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    marginRight: 6,
  },
  freshChipText: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  switchWrap: { flexDirection: 'row', alignItems: 'center' },
  switchLabel: { fontSize: 12, color: COLORS.textSecondary, marginRight: 4, fontWeight: '600' },
  listContent: { paddingHorizontal: 14, paddingBottom: 24 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.card,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center' },
  cardHeaderText: { flex: 1, minWidth: 0, marginHorizontal: 10 },
  bankName: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  cityText: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  unitBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    minWidth: 52,
  },
  unitBoxAvail: { backgroundColor: COLORS.primarySoft },
  unitBoxEmpty: { backgroundColor: COLORS.surfaceMuted },
  unitNumber: { fontSize: 17, fontWeight: '800' },
  unitLabel: { fontSize: 10, fontWeight: '700' },
  cardFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  pill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1 },
  pillText: { fontSize: 11, fontWeight: '700' },
  callBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    gap: 5,
  },
  callBtnText: { color: '#FFF', fontWeight: '700', fontSize: 12 },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  loadingText: { marginTop: 10, color: COLORS.textSecondary, fontSize: 14 },
  emptyTitle: { marginTop: 12, fontSize: 16, fontWeight: '700', color: COLORS.text },
  emptySub: { marginTop: 4, fontSize: 13, color: COLORS.textMuted, textAlign: 'center' },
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
    height: 42,
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cityOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  cityOptionRowActive: { backgroundColor: COLORS.primarySoft },
  cityOptionName: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  cityOptionSub: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
});
