import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../constants/theme';

export default function DisclaimerBanner({ compact = false }) {
  return (
    <View style={[styles.container, compact && styles.compact]}>
      <Ionicons name="information-circle-outline" size={16} color={COLORS.textSecondary} style={styles.icon} />
      <Text style={styles.text}>
        Recorded inventory only. Call the blood bank to confirm physical availability before visiting.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: COLORS.surfaceMuted,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginVertical: 6,
  },
  compact: {
    padding: 8,
    marginVertical: 4,
  },
  icon: {
    marginRight: 7,
    marginTop: 1,
  },
  text: {
    flex: 1,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.textSecondary,
    fontWeight: '500',
  },
});
