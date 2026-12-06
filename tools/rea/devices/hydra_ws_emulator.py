#!/usr/bin/env python3
"""Loopback RFC 6455 emulator for the Hydra browser-to-Deck message contract.

This is a protocol fixture, not a Hydra browser or renderer. It accepts only JSON text
messages, never evaluates code, and stores all session/document data in memory.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import secrets
import socket
import struct
import threading
import time
from http.server import BaseHTTPRequestHandler
from socketserver import ThreadingMixIn, TCPServer
from urllib.parse import parse_qs, urlparse

GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
MAX_FRAME = 1024 * 1024
ALLOWED_ORIGINS = {"http://127.0.0.1", "http://localhost"}


def recv_exact(sock: socket.socket, size: int) -> bytes:
    chunks = bytearray()
    while len(chunks) < size:
        part = sock.recv(size - len(chunks))
        if not part:
            raise ConnectionError("peer closed")
        chunks.extend(part)
    return bytes(chunks)


def read_frame(sock: socket.socket) -> tuple[int, bytes]:
    first, second = recv_exact(sock, 2)
    fin, opcode = bool(first & 0x80), first & 0x0F
    masked, length = bool(second & 0x80), second & 0x7F
    if not fin or not masked:
        raise ValueError("fragmented_or_unmasked_client_frame")
    if length == 126:
        length = struct.unpack("!H", recv_exact(sock, 2))[0]
    elif length == 127:
        length = struct.unpack("!Q", recv_exact(sock, 8))[0]
    if length > MAX_FRAME:
        raise ValueError("frame_too_large")
    mask = recv_exact(sock, 4)
    payload = bytearray(recv_exact(sock, length))
    for i in range(length):
        payload[i] ^= mask[i % 4]
    return opcode, bytes(payload)


def encode_frame(opcode: int, payload: bytes) -> bytes:
    size = len(payload)
    if size < 126:
        head = bytes((0x80 | opcode, size))
    elif size <= 65535:
        head = bytes((0x80 | opcode, 126)) + struct.pack("!H", size)
    else:
        head = bytes((0x80 | opcode, 127)) + struct.pack("!Q", size)
    return head + payload


class WsHub:
    def __init__(self, allowed_origins=None, heartbeat_interval=20, heartbeat_timeout=45):
        self.allowed_origins = set(allowed_origins or ALLOWED_ORIGINS)
        self.heartbeat_interval = heartbeat_interval
        self.heartbeat_timeout = heartbeat_timeout
        self.lock = threading.RLock()
        self.clients = {}
        self.document = []
        self.next_id = 1

    def _send(self, client, message):
        payload = json.dumps(message, ensure_ascii=False).encode("utf-8")
        with client["send_lock"]:
            client["socket"].sendall(encode_frame(1, payload))

    def connect(self, sock, requested_role="auto", origin=None):
        with self.lock:
            cid = str(self.next_id)
            self.next_id += 1
            existing_primary = next((c for c in self.clients.values() if c["role"] == "primary"), None)
            role = "mirror" if requested_role == "mirror" or (requested_role == "auto" and existing_primary) else "primary"
            if requested_role == "primary" and existing_primary:
                existing_primary["role"] = "mirror"
                self._send(existing_primary, {"t": "role", "role": "mirror"})
            client = {"id": cid, "socket": sock, "send_lock": threading.Lock(), "role": role,
                      "origin": origin, "hello": None, "status": None, "last_pong": time.monotonic(),
                      "last_ping": None, "closed": False, "replies": {}}
            self.clients[cid] = client
            self._send(client, {"t": "role", "role": role})
            self._send(client, {"t": "doc", "blocks": self.document, "source": "emulator", "replay": False})
            return client

    def disconnect(self, client):
        with self.lock:
            self.clients.pop(client["id"], None)
            client["closed"] = True
            if client["role"] == "primary":
                successor = next(iter(self.clients.values()), None)
                if successor:
                    successor["role"] = "primary"
                    try:
                        self._send(successor, {"t": "role", "role": "primary"})
                    except OSError:
                        pass

    def handle_message(self, client, message):
        if not isinstance(message, dict) or not isinstance(message.get("t"), str):
            return {"t": "error", "error": "bad_message"}
        kind = message["t"]
        with self.lock:
            if kind == "hello":
                version, href = message.get("version"), message.get("href")
                if not isinstance(version, str) or not isinstance(href, str) or not href.startswith(("http://", "https://", "file://")):
                    return {"t": "error", "error": "bad_hello"}
                client["hello"] = {"version": version, "href": href, "status": message.get("status"),
                                   "transforms": message.get("transforms")}
                return {"t": "ack", "event": "hello", "client_id": client["id"]}
            if kind == "status":
                status = message.get("status")
                if status is None:
                    status = {k: v for k, v in message.items() if k != "t"}
                if not isinstance(status, dict):
                    return {"t": "error", "error": "bad_status"}
                client["status"] = status
                return {"t": "ack", "event": "status"}
            if kind == "edit":
                blocks = message.get("blocks")
                if not isinstance(blocks, list) or len(blocks) > 256:
                    return {"t": "error", "error": "bad_edit"}
                for item in blocks:
                    if not isinstance(item, dict) or not isinstance(item.get("name"), str) or not isinstance(item.get("code"), str):
                        return {"t": "error", "error": "bad_edit_block"}
                self.document = [{"name": b["name"], "code": b["code"], "author": "human"} for b in blocks]
                for peer in self.clients.values():
                    if peer["id"] != client["id"]:
                        self._send(peer, {"t": "doc", "blocks": self.document, "source": "human", "replay": False})
                return {"t": "ack", "event": "edit", "blocks": len(self.document)}
            if kind == "reply":
                rid = message.get("id")
                if not isinstance(rid, (str, int)):
                    return {"t": "error", "error": "bad_reply_id"}
                client["replies"][str(rid)] = {k: v for k, v in message.items() if k not in {"t", "id"}}
                return {"t": "ack", "event": "reply", "id": str(rid)}
            if kind == "pong":
                client["last_pong"] = time.monotonic()
                return None
            if kind == "ping":
                return {"t": "pong", "echo": message.get("data")}
            return {"t": "error", "error": "unknown_message", "kind": kind}

    def send_request(self, operation, args=None, request_id=None):
        """Send one Deck -> browser request to the current primary tab."""
        with self.lock:
            primary = next((c for c in self.clients.values() if c["role"] == "primary"), None)
            if primary is None:
                return False
            rid = str(request_id or secrets.token_hex(8))
            self._send(primary, {"t": "req", "id": rid, "op": operation, **(args or {})})
            return rid

    def heartbeat_tick(self, now=None):
        """Deterministic heartbeat hook used by tests and optional host scheduler."""
        now = time.monotonic() if now is None else now
        actions = []
        with self.lock:
            for client in list(self.clients.values()):
                if client["last_ping"] is not None and now - client["last_ping"] > self.heartbeat_timeout and client["last_pong"] < client["last_ping"]:
                    actions.append((client, "timeout"))
                    continue
                if client["last_ping"] is None or now - client["last_ping"] >= self.heartbeat_interval:
                    client["last_ping"] = now
                    actions.append((client, "ping"))
        for client, action in actions:
            if action == "ping":
                try:
                    with client["send_lock"]:
                        client["socket"].sendall(encode_frame(9, b"hydra-heartbeat"))
                except OSError:
                    self.disconnect(client)
            else:
                try: client["socket"].shutdown(socket.SHUT_RDWR)
                except OSError: pass
                try: client["socket"].close()
                except OSError: pass
                self.disconnect(client)
        return [(c["id"], a) for c, a in actions]

    def snapshot(self):
        with self.lock:
            return {"clients": [{"id": c["id"], "role": c["role"], "hello": c["hello"], "status": c["status"]}
                                for c in self.clients.values()], "document": list(self.document)}


class WsHandler:
    def __init__(self, request, client_address, server):
        self.request = request
        self.client_address = client_address
        self.server = server
        self.handle()

    def _http_error(self, status, message):
        body = message.encode()
        self.request.sendall(f"HTTP/1.1 {status} {message}\r\nContent-Length: {len(body)}\r\nConnection: close\r\n\r\n".encode() + body)

    def handle(self):
        self.request.settimeout(None)
        reader = self.request.makefile("rb")
        line = reader.readline(8192).decode("latin1").strip()
        parts = line.split()
        if len(parts) != 3 or parts[0] != "GET" or parts[2] != "HTTP/1.1":
            self._http_error(400, "Bad Request"); return
        parsed = urlparse(parts[1])
        if parsed.path != "/ws":
            self._http_error(404, "Not Found"); return
        headers = {}
        while True:
            row = reader.readline(8192)
            if row in (b"\r\n", b"\n", b""):
                break
            if b":" in row:
                key, value = row.decode("latin1").split(":", 1)
                headers[key.strip().lower()] = value.strip()
        host_ok = headers.get("host") in {f"127.0.0.1:{self.server.server_address[1]}", f"localhost:{self.server.server_address[1]}"}
        if not host_ok:
            self._http_error(403, "Bad Host"); return
        origin = headers.get("origin")
        if origin and origin not in self.server.hub.allowed_origins:
            self._http_error(403, "Origin Not Allowed"); return
        key = headers.get("sec-websocket-key")
        if headers.get("upgrade", "").lower() != "websocket" or "upgrade" not in headers.get("connection", "").lower() or headers.get("sec-websocket-version") != "13" or not key:
            self._http_error(400, "Bad WebSocket Handshake"); return
        accept = base64.b64encode(hashlib.sha1((key + GUID).encode()).digest()).decode()
        response = ("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                    f"Sec-WebSocket-Accept: {accept}\r\n\r\n")
        self.request.sendall(response.encode())
        requested_role = parse_qs(parsed.query).get("role", ["auto"])[0]
        if requested_role not in {"auto", "primary", "mirror"}:
            requested_role = "auto"
        client = self.server.hub.connect(self.request, requested_role, origin)
        try:
            while True:
                opcode, payload = read_frame(self.request)
                if opcode == 8:
                    break
                if opcode == 9:
                    with client["send_lock"]: self.request.sendall(encode_frame(10, payload))
                    continue
                if opcode == 10:
                    client["last_pong"] = time.monotonic()
                    continue
                if opcode != 1:
                    self.server.hub._send(client, {"t": "error", "error": "text_json_required"})
                    continue
                try:
                    message = json.loads(payload.decode("utf-8"))
                except (UnicodeDecodeError, json.JSONDecodeError):
                    self.server.hub._send(client, {"t": "error", "error": "bad_json"})
                    continue
                response = self.server.hub.handle_message(client, message)
                if response is not None:
                    self.server.hub._send(client, response)
        except (ConnectionError, OSError, ValueError):
            pass
        finally:
            self.server.hub.disconnect(client)
            try: reader.close()
            except OSError: pass
            try: self.request.close()
            except OSError: pass


class WsServer(ThreadingMixIn, TCPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, address=("127.0.0.1", 8141), hub=None):
        self.hub = hub or WsHub()
        super().__init__(address, WsHandler)


def serve(port=8141):
    server = WsServer(("127.0.0.1", port))
    stopping = threading.Event()
    def pulse():
        while not stopping.wait(server.hub.heartbeat_interval):
            server.hub.heartbeat_tick()
    heartbeat = threading.Thread(target=pulse, name="hydra-ws-heartbeat", daemon=True)
    heartbeat.start()
    print(f"Hydra WebSocket emulator listening on ws://127.0.0.1:{server.server_address[1]}/ws")
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally:
        stopping.set()
        server.server_close()
        heartbeat.join(timeout=2)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Hydra Deck WebSocket protocol emulator")
    parser.add_argument("--port", type=int, default=8141)
    serve(parser.parse_args().port)
