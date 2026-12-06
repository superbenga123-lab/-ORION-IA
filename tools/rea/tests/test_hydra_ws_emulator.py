"""RFC 6455 and Hydra bridge message contract tests."""
import base64
import json
import socket
import struct
import threading
import time
import unittest

from tools.rea.devices.hydra_ws_emulator import GUID, WsHub, WsServer


class WsClient:
    def __init__(self, address, role="auto", origin="http://localhost"):
        self.sock = socket.create_connection(address, timeout=2)
        self.buffer = bytearray()
        key = base64.b64encode(b"0123456789abcdef").decode()
        request = (
            f"GET /ws?role={role}&adapter=test HTTP/1.1\r\n"
            f"Host: 127.0.0.1:{address[1]}\r\nUpgrade: websocket\r\n"
            "Connection: keep-alive, Upgrade\r\nSec-WebSocket-Version: 13\r\n"
            f"Sec-WebSocket-Key: {key}\r\nOrigin: {origin}\r\n\r\n"
        )
        self.sock.sendall(request.encode())
        response = bytearray()
        while not response.endswith(b"\r\n\r\n"):
            response.extend(self.sock.recv(1))
        self.handshake = response.decode()
        if "101 Switching Protocols" not in self.handshake:
            self.sock.close()
            raise RuntimeError(self.handshake)

    def read_exact(self, n):
        while len(self.buffer) < n:
            chunk = self.sock.recv(max(4096, n - len(self.buffer)))
            if not chunk:
                raise ConnectionError("server closed")
            self.buffer.extend(chunk)
        out = bytes(self.buffer[:n])
        del self.buffer[:n]
        return out

    def recv_frame(self):
        a, b = self.read_exact(2)
        opcode, length = a & 0x0F, b & 0x7F
        if length == 126:
            length = struct.unpack("!H", self.read_exact(2))[0]
        elif length == 127:
            length = struct.unpack("!Q", self.read_exact(8))[0]
        return opcode, self.read_exact(length)

    def recv_json(self):
        opcode, payload = self.recv_frame()
        if opcode != 1:
            raise AssertionError(f"expected text frame, received opcode={opcode}")
        return json.loads(payload)

    def send_frame(self, opcode, payload=b""):
        mask = b"\x11\x22\x33\x44"
        if isinstance(payload, str):
            payload = payload.encode()
        masked = bytes(value ^ mask[i % 4] for i, value in enumerate(payload))
        size = len(payload)
        if size < 126:
            header = bytes((0x80 | opcode, 0x80 | size))
        elif size <= 65535:
            header = bytes((0x80 | opcode, 0x80 | 126)) + struct.pack("!H", size)
        else:
            header = bytes((0x80 | opcode, 0x80 | 127)) + struct.pack("!Q", size)
        self.sock.sendall(header + mask + masked)

    def send_json(self, message):
        self.send_frame(1, json.dumps(message))

    def close(self):
        try:
            self.send_frame(8, b"")
        except OSError:
            pass
        try:
            self.sock.close()
        except OSError:
            pass


class WebSocketEmulatorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.hub = WsHub(heartbeat_interval=10, heartbeat_timeout=30)
        cls.server = WsServer(("127.0.0.1", 0), hub=cls.hub)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.address = cls.server.server_address

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)

    def setUp(self):
        with self.hub.lock:
            self.hub.document = []
            self.hub.clients.clear()
            self.hub.next_id = 1

    def client(self, role="auto", origin="http://localhost"):
        return WsClient(self.address, role, origin)

    def connected(self, role="auto"):
        client = self.client(role)
        self.assertEqual(client.recv_json(), {"t": "role", "role": "primary" if role != "mirror" else "mirror"})
        self.assertEqual(client.recv_json()["t"], "doc")
        return client

    def test_handshake_assigns_first_client_primary(self):
        client = self.connected()
        self.assertIn("101 Switching Protocols", client.handshake)
        self.assertEqual(self.hub.snapshot()["clients"][0]["role"], "primary")
        client.close()

    def test_second_auto_client_becomes_mirror(self):
        first = self.connected()
        second = self.client()
        self.assertEqual(second.recv_json(), {"t": "role", "role": "mirror"})
        second.recv_json()
        self.assertEqual([x["role"] for x in self.hub.snapshot()["clients"]], ["primary", "mirror"])
        first.close(); second.close()

    def test_explicit_primary_request_demotes_previous_primary(self):
        first = self.connected()
        second = self.client("primary")
        self.assertEqual(first.recv_json(), {"t": "role", "role": "mirror"})
        self.assertEqual(second.recv_json(), {"t": "role", "role": "primary"})
        second.recv_json()
        self.assertEqual([x["role"] for x in self.hub.snapshot()["clients"]], ["mirror", "primary"])
        first.close(); second.close()

    def test_mirror_disconnect_promotes_primary_after_primary_disconnect(self):
        first = self.connected()
        second = self.client("mirror")
        second.recv_json(); second.recv_json()
        first.close()
        self.assertEqual(second.recv_json(), {"t": "role", "role": "primary"})
        second.close()

    def test_untrusted_origin_is_rejected(self):
        with self.assertRaises(RuntimeError) as ctx:
            self.client(origin="https://evil.example")
        self.assertIn("403 Origin Not Allowed", str(ctx.exception))

    def test_hello_message_is_acknowledged(self):
        client = self.connected()
        client.send_json({"t": "hello", "version": "0.3.0", "href": "https://hydra.ojack.xyz/", "status": {"visible": True}, "transforms": []})
        reply = client.recv_json()
        self.assertEqual((reply["t"], reply["event"]), ("ack", "hello"))
        self.assertEqual(self.hub.snapshot()["clients"][0]["hello"]["version"], "0.3.0")
        client.close()

    def test_invalid_hello_is_rejected(self):
        client = self.connected()
        client.send_json({"t": "hello", "version": 1, "href": "javascript:alert(1)"})
        self.assertEqual(client.recv_json()["error"], "bad_hello")
        client.close()

    def test_status_message_updates_client_snapshot(self):
        client = self.connected()
        client.send_json({"t": "status", "visible": True, "fps": 60})
        self.assertEqual(client.recv_json()["event"], "status")
        self.assertEqual(self.hub.snapshot()["clients"][0]["status"]["fps"], 60)
        client.close()

    def test_edit_message_updates_document_as_human_authored(self):
        client = self.connected()
        client.send_json({"t": "edit", "blocks": [{"name": "human", "code": "osc(10).out()"}]})
        self.assertEqual(client.recv_json()["event"], "edit")
        self.assertEqual(self.hub.snapshot()["document"][0]["author"], "human")
        client.close()

    def test_malformed_edit_is_rejected(self):
        client = self.connected()
        client.send_json({"t": "edit", "blocks": ["bad"]})
        self.assertEqual(client.recv_json()["error"], "bad_edit_block")
        client.close()

    def test_reply_message_is_acknowledged_and_saved(self):
        client = self.connected()
        client.send_json({"t": "reply", "id": "req-7", "ok": True, "result": 3})
        self.assertEqual(client.recv_json()["event"], "reply")
        self.assertEqual(self.hub.snapshot()["clients"][0]["status"], None)
        client.close()

    def test_deck_request_is_sent_only_to_primary(self):
        client = self.connected()
        request_id = self.hub.send_request("block", {"name": "agent", "code": "osc().out()"}, "req-11")
        self.assertEqual(request_id, "req-11")
        request = client.recv_json()
        self.assertEqual((request["t"], request["op"], request["id"]), ("req", "block", "req-11"))
        client.close()

    def test_edit_is_broadcast_to_other_browser_tabs(self):
        primary = self.connected()
        mirror = self.client("mirror")
        mirror.recv_json(); mirror.recv_json()
        primary.send_json({"t": "edit", "blocks": [{"name": "human", "code": "osc().out()"}]})
        self.assertEqual(primary.recv_json()["event"], "edit")
        document = mirror.recv_json()
        self.assertEqual((document["t"], document["source"]), ("doc", "human"))
        primary.close(); mirror.close()

    def test_unknown_message_type_returns_error(self):
        client = self.connected()
        client.send_json({"t": "mystery"})
        self.assertEqual(client.recv_json()["error"], "unknown_message")
        client.close()

    def test_ping_text_message_echoes_pong(self):
        client = self.connected()
        client.send_json({"t": "ping", "data": "probe"})
        response = client.recv_json()
        self.assertEqual((response["t"], response["echo"]), ("pong", "probe"))
        client.close()

    def test_websocket_control_ping_gets_control_pong(self):
        client = self.connected()
        client.send_frame(9, b"probe")
        opcode, payload = client.recv_frame()
        self.assertEqual((opcode, payload), (10, b"probe"))
        client.close()

    def test_heartbeat_tick_sends_control_ping(self):
        client = self.connected()
        now = time.monotonic()
        self.hub.heartbeat_tick(now)
        opcode, payload = client.recv_frame()
        self.assertEqual((opcode, payload), (9, b"hydra-heartbeat"))
        client.send_frame(10, payload)
        time.sleep(0.02)
        self.assertEqual(len(self.hub.snapshot()["clients"]), 1)
        client.close()

    def test_binary_client_frame_is_rejected_with_error(self):
        client = self.connected()
        client.send_frame(2, b"binary")
        self.assertEqual(client.recv_json()["error"], "text_json_required")
        client.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
