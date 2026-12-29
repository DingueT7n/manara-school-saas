import unittest
from uuid import uuid4
from events.rules import cursor_values, retry_delay, exhausted


class OutboxRules(unittest.TestCase):
    def test_retry_cap(self):
        self.assertEqual([retry_delay(n) for n in range(1,5)], [5,10,20,40])
        self.assertEqual(retry_delay(10000),3600)
        for n in (0,-1,True,1.5):
            with self.assertRaises(ValueError):
                retry_delay(n)

    def test_retry_budget(self):
        self.assertTrue(exhausted(1,0))
        self.assertFalse(exhausted(2,2))
        self.assertTrue(exhausted(3,2))

    def test_cursor_shape(self):
        tenant, subject, event = uuid4(), uuid4(), uuid4()
        data = {'tenant':str(tenant),'subject':str(subject),'id':str(event),'created':'2026-01-01T00:00:00+00:00'}
        self.assertEqual(cursor_values(data)[:2], (tenant,subject))
        for bad in (None, {}, data | {'created':'2026-01-01'}, data | {'id':'invalid'}, data | {'extra':1}):
            with self.assertRaises(ValueError):
                cursor_values(bad)
