import unittest
from registry.quota_rules import Limit, resolve_limit, refill, metric_key


class QuotaRules(unittest.TestCase):
    def test_exact_capacity(self):
        self.assertFalse(Limit(5).exceeded(4))
        self.assertTrue(Limit(5).exceeded(5))
        self.assertTrue(Limit(5).exceeded(4, 2))
        self.assertTrue(Limit(0).exceeded(0))
        self.assertFalse(Limit(-1).exceeded(10**12))

    def test_override_retains_window(self):
        self.assertEqual(resolve_limit(Limit(10, 60), 3), Limit(3, 60, True))
        self.assertEqual(resolve_limit(Limit(10, 60), -1), Limit(-1, 60, True))
        self.assertEqual(resolve_limit(Limit(10, 60), None), Limit(10, 60))
        self.assertEqual(resolve_limit(Limit(), 8), Limit(8, None, True))

    def test_bucket_refill_and_clock_regression(self):
        self.assertEqual(refill(1, 4, 4, 3, 9), 1)
        self.assertEqual(refill(1, 4, 5, 3, 9), 4)
        self.assertEqual(refill(1, 4, 15, 3, 9), 9)
        self.assertEqual(refill(8, 4, 4, 3, 3), 3)
        self.assertEqual(refill(1, 4, 3, 3, 9), 1)

    def test_metric_normalization(self):
        self.assertEqual(metric_key(' Quota:EVENT_create '), 'quota:event_create')
        for bad in (None, '', 'contains spaces', 'x'*129, 'bad/key'):
            with self.assertRaises(ValueError):
                metric_key(bad)
