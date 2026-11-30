import { Linking } from 'react-native';
import { COLORS } from '../constants/theme';

export function getStockBadge(units) {
  const count = Number(units) || 0;
  if (count <= 0) {
    return { label: '0 Units', color: COLORS.textMuted, bg: COLORS.surfaceMuted };
  }
  if (count <= 4) {
    return { label: 'Limited', color: COLORS.primary, bg: COLORS.primarySoft };
  }
  return { label: 'In Stock', color: COLORS.text, bg: COLORS.surfaceMuted };
}

export function getFreshnessInfo(isoTimestamp) {
  if (!isoTimestamp) {
    return {
      level: 'red',
      dot: '🔴',
      label: '🔴 > 4 days old',
      shortLabel: '> 4 days old',
      hoursAgo: 9999,
      color: COLORS.danger,
      bg: COLORS.dangerBg,
      border: COLORS.dangerBorder,
      isStale: true,
    };
  }
  const diffMs = Date.now() - new Date(isoTimestamp).getTime();
  const hoursAgo = Math.max(0, diffMs / (1000 * 60 * 60));

  let relative;
  if (hoursAgo < 1) {
    const mins = Math.max(1, Math.round(diffMs / (1000 * 60)));
    relative = `${mins}m ago`;
  } else if (hoursAgo < 24) {
    relative = `${Math.round(hoursAgo)}h ago`;
  } else {
    const days = Math.round(hoursAgo / 24);
    relative = `${days}d ago`;
  }

  if (hoursAgo <= 48) {
    return {
      level: 'green',
      dot: '🟢',
      label: `🟢 Within 2d (${relative})`,
      shortLabel: 'Within 2 days',
      hoursAgo,
      color: COLORS.success,
      bg: COLORS.successBg,
      border: COLORS.successBorder,
      isStale: false,
    };
  }
  if (hoursAgo <= 96) {
    return {
      level: 'yellow',
      dot: '🟡',
      label: `🟡 2–4d old (${relative})`,
      shortLabel: '2–4 days old',
      hoursAgo,
      color: COLORS.warning,
      bg: COLORS.warningBg,
      border: COLORS.warningBorder,
      isStale: true,
    };
  }
  return {
    level: 'red',
    dot: '🔴',
    label: `🔴 > 4d old (${relative})`,
    shortLabel: '> 4 days old',
    hoursAgo,
    color: COLORS.danger,
    bg: COLORS.dangerBg,
    border: COLORS.dangerBorder,
    isStale: true,
  };
}

export function formatReadableDate(isoTimestamp) {
  if (!isoTimestamp) return 'N/A';
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return isoTimestamp;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function dialPhone(phone) {
  if (!phone) return;
  const cleaned = String(phone).replace(/[^0-9+]/g, '');
  Linking.openURL(`tel:${cleaned}`).catch(() => {});
}

export function sendEmail(email, bankName) {
  if (!email) return;
  const subject = encodeURIComponent(`Blood Availability Inquiry - ${bankName || 'Blood Bank'}`);
  Linking.openURL(`mailto:${email}?subject=${subject}`).catch(() => {});
}
