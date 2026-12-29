"""Direct HTTPS with validated DNS answers pinned to the socket, no redirect/proxy."""
import http.client
import socket
import ssl
from .webhook_rules import destination, public_address


class PinnedHTTPS(http.client.HTTPSConnection):
    def __init__(self, host, address):
        super().__init__(host, port=443, timeout=5, context=ssl.create_default_context())
        self.address = address

    def connect(self):
        family, sockaddr = self.address
        sock = socket.socket(family, socket.SOCK_STREAM)
        sock.settimeout(self.timeout)
        try:
            sock.connect(sockaddr)
            self.sock = self._context.wrap_socket(sock, server_hostname=self.host)
        except BaseException:
            sock.close()
            raise


def send(url, allowed_hosts, body, headers):
    host, path = destination(url, allowed_hosts)
    answers = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM, proto=socket.IPPROTO_TCP)
    if not answers or any(a[0] not in (socket.AF_INET, socket.AF_INET6) or not public_address(a[4][0]) for a in answers):
        raise ValueError('Unsafe DNS answer.')
    connection = PinnedHTTPS(host, (answers[0][0], answers[0][4]))
    try:
        connection.request('POST', path, body=body, headers=headers)
        # Do not follow redirects, store remote response bodies or log remote errors.
        with connection.getresponse() as response:
            return response.status
    finally:
        connection.close()
