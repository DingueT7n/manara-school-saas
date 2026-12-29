"""Legacy quota-alert settings and validation."""
DEFAULT_ALERTS = {'enabled': False, 'warningThresholdPercent': 80, 'criticalThresholdPercent': 100,
                  'sendEmail': True, 'sendWebhook': False}


def validate_alerts(data):
    if not isinstance(data, dict) or any(type(data.get(k)) is not type(v) for k, v in DEFAULT_ALERTS.items()):
        raise ValueError('All five quota-alert settings are required with their correct types.')
    warning, critical = data['warningThresholdPercent'], data['criticalThresholdPercent']
    if not (1 <= warning <= 100 and 1 <= critical <= 200 and warning <= critical):
        raise ValueError('Warning must be 1–100, critical 1–200, and warning must not exceed critical.')
    return {k: data[k] for k in DEFAULT_ALERTS}
