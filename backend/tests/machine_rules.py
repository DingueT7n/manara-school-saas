import unittest
from uuid import uuid4
from identity.machine_rules import SCOPES, issue, parse, fingerprint, matches, scopes
from registry.alert_rules import DEFAULT_ALERTS, validate_alerts


class MachineRules(unittest.TestCase):
    def test_roundtrip(self):
        tenant, key = uuid4(), uuid4()
        raw = issue(tenant, key)
        self.assertEqual(parse(raw), (tenant, key))
        self.assertTrue(matches(raw, fingerprint(raw)))
        self.assertFalse(matches(issue(tenant, key), fingerprint(raw)))
        self.assertNotIn(raw, fingerprint(raw))

    def test_malformed(self):
        for raw in (None, '', 'inst_abcd', 'sk1.' + 'x'*200, 'sk1.é', issue(uuid4(), uuid4()) + ' '):
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                parse(raw)

    def test_allowlist_and_attenuation(self):
        self.assertEqual(scopes(list(SCOPES)), sorted(SCOPES))
        for values in ([], ['*'], ['tenant:api_keys:manage'], ['feature_flags:read', 'unknown'], 'feature_flags:read', [1]):
            with self.subTest(values=values), self.assertRaises(ValueError):
                scopes(values)
        with self.assertRaises(ValueError):
            scopes(['feature_flags:read'], {'tenant:metering:read'})

    def test_alert_contract(self):
        self.assertEqual(validate_alerts(DEFAULT_ALERTS), DEFAULT_ALERTS)
        for change in ({'warningThresholdPercent': 0}, {'criticalThresholdPercent': 201}, {'criticalThresholdPercent': 60}, {'enabled': 1}, {'warningThresholdPercent': True}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                validate_alerts(DEFAULT_ALERTS | change)
