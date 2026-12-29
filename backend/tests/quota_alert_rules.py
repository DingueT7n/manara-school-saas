import unittest
from events.quota_alert_rules import severity, transitions, QUOTA_THRESHOLD
from registry.alert_rules import DEFAULT_ALERTS

POLICY = DEFAULT_ALERTS | {'enabled': True}


def row(used, limit=100, metric='quota:example'):
    return {'metricKey': metric, 'currentUsage': used, 'limit': limit}


class QuotaAlertRules(unittest.TestCase):
    def test_exact_thresholds(self):
        for used, expected in [(0,'normal'), (79,'normal'), (80,'warning'), (99,'warning'), (100,'critical'), (101,'critical')]:
            self.assertEqual(severity(used, 100, 80, 100), expected)
        self.assertEqual(severity(2, 3, 67, 100), 'normal')
        self.assertEqual(severity(80, 100, 80, 80), 'critical')

    def test_unlimited_and_zero(self):
        self.assertEqual(severity(10, -1, 80, 100), 'normal')
        self.assertEqual(severity(0, 0, 80, 100), 'normal')
        self.assertEqual(severity(1, 0, 80, 100), 'critical')

    def test_escalation_and_rearm(self):
        state, alerts = transitions([row(80)], {}, POLICY)
        self.assertEqual(alerts, [row(80) | {'eventType': QUOTA_THRESHOLD, 'severity': 'warning'}])
        self.assertEqual(transitions([row(90)], state, POLICY), (state, []))
        critical, alerts = transitions([row(100)], state, POLICY)
        self.assertEqual(alerts[0]['severity'], 'critical')
        self.assertEqual(transitions([row(90)], critical, POLICY), (state, []))
        self.assertEqual(transitions([row(100)], state, POLICY)[1][0]['severity'], 'critical')
        self.assertEqual(transitions([row(70)], critical, POLICY), ({}, []))
        self.assertEqual(transitions([row(80)], {}, POLICY)[1][0]['severity'], 'warning')

    def test_disabled_removed_and_sorted_metrics(self):
        old = {'removed':'critical'}
        self.assertEqual(transitions([row(100)], old, DEFAULT_ALERTS), ({}, []))
        state, alerts = transitions([row(80, metric='z'), row(100, metric='a')], old, POLICY)
        self.assertEqual(list(state), ['a','z'])
        self.assertEqual([x['metricKey'] for x in alerts], ['a','z'])
        self.assertEqual(transitions([], state, POLICY), ({}, []))
