"""Pure threshold rules. Integer comparisons avoid rounding at boundaries."""

QUOTA_THRESHOLD = 'quota.threshold.v1'
LEVELS = {'normal': 0, 'warning': 1, 'critical': 2}


def severity(usage, limit, warning, critical):
    if limit < 0 or (limit == 0 and usage == 0):
        return 'normal'
    if limit == 0 or usage * 100 >= limit * critical:
        return 'critical'
    if usage * 100 >= limit * warning:
        return 'warning'
    return 'normal'


def transitions(rows, previous, settings):
    """Return current non-normal levels and rising transitions, in metric order.

    Disabled settings or removed/unlimited metrics clear observations. Falling
    levels re-arm the corresponding higher threshold; equal levels do not emit.
    """
    if not settings['enabled']:
        return {}, []
    current, alerts = {}, []
    for row in sorted(rows, key=lambda row: row['metricKey']):
        metric = row['metricKey']
        level = severity(row['currentUsage'], row['limit'], settings['warningThresholdPercent'], settings['criticalThresholdPercent'])
        if level != 'normal':
            current[metric] = level
        if LEVELS[level] > LEVELS.get(previous.get(metric), 0):
            alerts.append({'eventType': QUOTA_THRESHOLD, 'metricKey': metric,
                           'currentUsage': row['currentUsage'], 'limit': row['limit'], 'severity': level})
    return current, alerts
