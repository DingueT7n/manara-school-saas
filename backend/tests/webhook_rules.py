import unittest
from unittest.mock import patch
from events.webhook_rules import destination, public_address, encode, signature, verify, decode_inbox
from events.webhook_transport import send


class WebhookRules(unittest.TestCase):
    def test_destination(self):
        allowed = {'hooks.example.test'}
        self.assertEqual(destination('https://hooks.example.test:443/receive', allowed), ('hooks.example.test', '/receive'))
        for url in ('http://hooks.example.test', 'https://hooks.example.test:8443', 'https://hooks.example.test@evil.test',
                    'https://evil.test', 'https://hooks.example.test?secret=x', 'https://hooks.example.test/#x',
                    'https://hooks.example.test\\@evil.test', 'https://hooks.example.test/\r\n', 'https://127.0.0.1'):
            with self.subTest(url=url), self.assertRaises(ValueError):
                destination(url, allowed)

    def test_public_dns(self):
        for address in ('127.0.0.1', '10.0.0.1', '169.254.169.254', '100.64.0.1', '::1', 'fc00::1', '::ffff:8.8.8.8', '224.0.0.1', '2002:0808:0808::1', '64:ff9b::a00:1'):
            self.assertFalse(public_address(address), address)
        self.assertTrue(public_address('8.8.8.8'))
        self.assertTrue(public_address('2606:4700:4700::1111'))

    def test_signed_id_timestamp_and_body(self):
        body = encode({'eventType': 'webhook.test'})
        key = 'synthetic-only-secret'
        signed = signature(key, '1000', 'event-1', body)
        self.assertTrue(verify(key, '1000', 'event-1', body, signed, 1000, 300))
        for ts, msg, data, now in [('1001','event-1',body,1000), ('1000','event-2',body,1000),
                                  ('1000','event-1',b'{}',1000), ('1000','event-1',body,1301), ('1000','event-1',body,699)]:
            self.assertFalse(verify(key, ts, msg, data, signed, now, 300))

    def test_body_bounds(self):
        with self.assertRaises(ValueError):
            encode({'x': 'x' * 65536})
        with self.assertRaises(ValueError):
            encode({'x': float('nan')})

    def test_inbox_json_bounds(self):
        self.assertEqual(decode_inbox(b'{"a":[1,true]}'), {'a':[1,True]})
        for raw in (b'[]', b'{"a":1e999}', b'{"a":NaN}', br'{"a":"\u0000"}', br'{"a":"\ud800"}'):
            with self.assertRaises((ValueError, UnicodeError)):
                decode_inbox(raw)

    @patch('events.webhook_transport.PinnedHTTPS')
    @patch('events.webhook_transport.socket.getaddrinfo')
    def test_dns_rejection_and_no_redirect(self, lookup, client):
        import socket
        good = (socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP, '', ('8.8.8.8',443))
        bad = (socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP, '', ('127.0.0.1',443))
        lookup.return_value = [good, bad]
        with self.assertRaises(ValueError):
            send('https://hooks.example.test/', {'hooks.example.test'}, b'{}', {})
        client.assert_not_called()
        lookup.return_value = [good]
        connection = client.return_value
        connection.getresponse.return_value.__enter__.return_value.status = 302
        self.assertEqual(send('https://hooks.example.test/receive', {'hooks.example.test'}, b'{}', {}), 302)
        client.assert_called_once_with('hooks.example.test', (socket.AF_INET, ('8.8.8.8',443)))
        connection.request.assert_called_once()
        connection.close.assert_called_once()
