const MS_PER_HOUR = 1000 * 60 * 60;

/**
 * Evaluates inventory data freshness:
 * - green: updated within 2 days (<= 48 hours)
 * - yellow: 2 to 4 days old (> 48 hours and <= 96 hours)
 * - red: more than 4 days old (> 96 hours)
 */
function getFreshnessStatus(isoTimestamp, nowMs = Date.now()) {
  if (!isoTimestamp) {
    return {
      level: 'red',
      color: 'red',
      label: 'More than 4 days old',
      ageHours: 9999,
      ageDays: 999,
      isStale: true,
    };
  }

  const parsedMs = new Date(isoTimestamp).getTime();
  if (Number.isNaN(parsedMs)) {
    return {
      level: 'red',
      color: 'red',
      label: 'More than 4 days old',
      ageHours: 9999,
      ageDays: 999,
      isStale: true,
    };
  }

  const ageHours = Math.max(0, (nowMs - parsedMs) / MS_PER_HOUR);
  const ageDays = Number((ageHours / 24).toFixed(2));
  const roundedHours = Number(ageHours.toFixed(1));

  if (ageHours <= 48) {
    return {
      level: 'green',
      color: 'green',
      label: 'Updated within 2 days',
      ageHours: roundedHours,
      ageDays,
      isStale: false,
    };
  }

  if (ageHours <= 96) {
    return {
      level: 'yellow',
      color: 'yellow',
      label: '2–4 days old',
      ageHours: roundedHours,
      ageDays,
      isStale: true,
    };
  }

  return {
    level: 'red',
    color: 'red',
    label: 'More than 4 days old',
    ageHours: roundedHours,
    ageDays,
    isStale: true,
  };
}

module.exports = {
  getFreshnessStatus,
};
