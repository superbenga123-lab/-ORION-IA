#!/usr/bin/env python3
"""Deterministic loopback emulator for the documented Hydra Deck REST contract.

It does not execute JavaScript/GLSL, load remote media, request permissions, render WebGL,
or publish NDI/Syphon frames. All state is process-local and volatile.
"""
from __future__ import annotations

import argparse
import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

PORT = int(os.environ.get("HYDRA_DECK_PORT", "8140"))
TOKEN = os.environ.get("HYDRA_DECK_TOKEN")
MAX_BODY = 4 * 1024 * 1024
NAME = re.compile(r"^[A-Za-z][A-Za-z0-9_-]{0,39}$")
SKETCH = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$")
MARKER = re.compile(r"^\s*//\s*@block\s+([A-Za-z][A-Za-z0-9_-]{0,39})\s*$")


def parse_blocks(code: str) -> list[dict]:
    blocks, name, lines = [], "main", []
    def flush():
        body = "\n".join(lines).strip("\n")
        if body.strip():
            blocks.append({"name": name, "code": body})
    for line in code.splitlines():
        match = MARKER.match(line)
        if match:
            flush()
            name, lines = match.group(1), []
        else:
            lines.append(line)
    flush()
    return blocks


def outputs(code: str) -> set[str]:
    return {m.group(1) or "o0" for m in re.finditer(r"\.out\(\s*(o[0-3])?\s*\)", code)}


class DeckState:
    def __init__(self):
        self.blocks: list[dict] = []
        self.sketches: dict[str, dict] = {}
        self.archives: list[list[dict]] = []
        self.sources: dict[str, dict] = {}
        self.speed, self.bpm, self.width, self.height = 1.0, 120.0, 1280, 720

    def block(self, name: str):
        return next((b for b in self.blocks if b["name"] == name), None)

    def document(self):
        return "\n\n".join(f"// @block {b['name']}\n{b['code']}" for b in self.blocks)


STATE = DeckState()
TRANSFORMS = {
    "src": ["osc", "noise", "voronoi", "shape", "gradient", "solid", "src", "prev"],
    "coord": ["rotate", "scale", "repeat", "kaleid", "scroll"],
    "color": ["color", "brightness", "contrast", "hue", "luma"],
    "combine": ["add", "blend", "mult", "diff", "layer", "mask"],
    "combineCoord": ["modulate", "modulateScale", "modulateRotate"],
}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "HydraDeckEmulator/1.0"

    def log_message(self, *_args):
        return

    def send_json(self, status: int, payload: dict):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def guard(self) -> bool:
        expected = {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}
        if self.headers.get("Host") not in expected:
            self.send_json(403, {"ok": False, "error": "bad_host"})
            return False
        if self.path.startswith("/deck/"):
            if "Origin" in self.headers:
                self.send_json(403, {"ok": False, "error": "origin_refused"})
                return False
            if TOKEN and self.headers.get("X-Hydra-Token") != TOKEN:
                self.send_json(401, {"ok": False, "error": "bad_token"})
                return False
        return True

    def read_body(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_json(400, {"ok": False, "error": "bad_content_length"})
            return None
        if size < 0 or size > MAX_BODY:
            self.send_json(413, {"ok": False, "error": "body_too_large"})
            return None
        raw = self.rfile.read(size)
        try:
            data = json.loads(raw or b"{}")
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.send_json(400, {"ok": False, "error": "bad_json"})
            return None
        if not isinstance(data, dict):
            self.send_json(400, {"ok": False, "error": "object_required"})
            return None
        return data

    def do_GET(self):
        if not self.guard():
            return
        parsed = urlparse(self.path)
        if parsed.path == "/deck/state":
            self.send_json(200, {"ok": True, "simulated": True, "execution": "not_performed",
                "deck": f"http://127.0.0.1:{self.server.server_port}/", "primary": None,
                "pages": [], "recent_errors": [], "sources_requested": STATE.sources,
                "reference_loaded": True, "audio": {"enabled": False, "mic": "off"},
                "blocks": [{"name": b["name"], "author": b["author"], "outputs": sorted(outputs(b["code"]))} for b in STATE.blocks]})
        elif parsed.path == "/deck/document":
            self.send_json(200, {"ok": True, "simulated": True, "blocks": STATE.blocks, "text": STATE.document()})
        elif parsed.path == "/deck/reference":
            query = parse_qs(parsed.query)
            name = query.get("name", [""])[0].lower()
            kind = query.get("type", [""])[0]
            all_items = [{"name": n, "type": t, "inputs": []} for t, ns in TRANSFORMS.items() for n in ns]
            selected = [x for x in all_items if (not name or name in x["name"].lower()) and (not kind or x["type"] == kind)]
            self.send_json(200, {"ok": True, "simulated": True, "transforms": selected})
        elif parsed.path == "/deck/sketches":
            q = parse_qs(parsed.query).get("q", [""])[0].lower()
            rows = [{"name": n, "tags": s["tags"], "blocks": [b["name"] for b in s["blocks"]], "thumbnail": None} for n, s in STATE.sketches.items() if q in n.lower() or q in " ".join(s["tags"]).lower()]
            self.send_json(200, {"ok": True, "simulated": True, "count": len(rows), "sketches": rows})
        else:
            self.send_json(404, {"ok": False, "error": "not_found"})

    def do_POST(self):
        if not self.guard():
            return
        data = self.read_body()
        if data is None:
            return
        path = urlparse(self.path).path
        if path == "/deck/look":
            self.send_json(503, {"ok": False, "error": "render_not_performed", "simulated": False})
        elif path == "/deck/video":
            self.send_json(503, {"ok": False, "error": "video_out_not_performed", "simulated": False})
        elif path == "/deck/block":
            name, code = str(data.get("name", "")).strip(), data.get("code")
            if not NAME.fullmatch(name) or not isinstance(code, str) or not code.strip():
                self.send_json(400, {"ok": False, "error": "bad_block"}); return
            old = STATE.block(name)
            if old and old["author"] == "human" and not data.get("take", False):
                self.send_json(409, {"ok": False, "error": "human_block"}); return
            if old: old.update(code=code, author="agent")
            else: STATE.blocks.append({"name": name, "code": code, "author": "agent"})
            self.send_json(200, {"ok": True, "simulated": True, "execution": "not_performed", "document": [b["name"] for b in STATE.blocks]})
        elif path == "/deck/crossfade":
            try: seconds = float(data.get("seconds", 4))
            except (TypeError, ValueError): seconds = -1
            if not 0.5 <= seconds <= 30:
                self.send_json(400, {"ok": False, "error": "bad_seconds"}); return
            self.send_json(200, {"ok": True, "simulated": True, "execution": "not_performed", "seconds": seconds})
        elif path == "/deck/drop":
            name = data.get("name")
            block = STATE.block(name)
            if not block: self.send_json(404, {"ok": False, "error": "no_such_block"}); return
            if block["author"] == "human" and not data.get("take", False):
                self.send_json(409, {"ok": False, "error": "human_block"}); return
            STATE.blocks.remove(block)
            used = outputs(block["code"])
            restored = [b for b in STATE.blocks if outputs(b["code"]) & used]
            still = set().union(*(outputs(b["code"]) for b in restored)) if restored else set()
            self.send_json(200, {"ok": True, "simulated": True, "execution": "not_performed", "dropped": name, "blanked": sorted(used - still), "restored": [b["name"] for b in restored]})
        elif path == "/deck/sketch":
            code = data.get("code")
            if not isinstance(code, str) or not code.strip(): self.send_json(400, {"ok": False, "error": "empty_code"}); return
            blocks = parse_blocks(code)
            names = [b["name"] for b in blocks]
            if len(names) != len(set(names)): self.send_json(400, {"ok": False, "error": "duplicate_block"}); return
            human = [b["name"] for b in STATE.blocks if b["author"] == "human"]
            if human and not data.get("take", False): self.send_json(409, {"ok": False, "error": "human_blocks", "blocks": human}); return
            STATE.blocks = [{**b, "author": "agent"} for b in blocks]
            self.send_json(200, {"ok": True, "simulated": True, "execution": "not_performed", "document": names})
        elif path == "/deck/define":
            name, kind, glsl = data.get("name"), data.get("type"), data.get("glsl")
            if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,35}", name) or kind not in {"src", "coord", "color", "combine", "combineCoord"} or not isinstance(glsl, str) or "return" not in glsl or len(glsl) > 4000:
                self.send_json(400, {"ok": False, "error": "bad_definition"}); return
            if STATE.block(f"fn_{name}") and STATE.block(f"fn_{name}")["author"] == "human" and not data.get("take", False):
                self.send_json(409, {"ok": False, "error": "human_block"}); return
            definition = {"name": name, "type": kind, "glsl": glsl, "inputs": data.get("inputs", [])}
            STATE.blocks.insert(0, {"name": f"fn_{name}", "code": f"setFunction({json.dumps(definition)})", "author": "agent"})
            self.send_json(200, {"ok": True, "simulated": True, "execution": "not_performed", "block": f"fn_{name}"})
        elif path == "/deck/source":
            slot, kind, target = data.get("slot"), data.get("kind"), data.get("target")
            if slot not in {"s0", "s1", "s2", "s3"} or kind not in {"cam", "screen", "image", "video", "clear"}:
                self.send_json(400, {"ok": False, "error": "bad_source"}); return
            if kind in {"image", "video"} and not (isinstance(target, str) and re.match(r"^https?://", target)):
                self.send_json(400, {"ok": False, "error": "bad_target"}); return
            if kind == "clear": STATE.sources.pop(slot, None)
            else: STATE.sources[slot] = {"kind": kind, "target": "[redacted-url]" if kind in {"image", "video"} else None, "state": "simulated"}
            self.send_json(200, {"ok": True, "simulated": True, "execution": "not_performed", "state": "cleared" if kind == "clear" else "simulated"})
        elif path == "/deck/audio":
            self.send_json(200, {"ok": True, "simulated": True, "execution": "not_performed", "mic": "off", "audio": False, "fft": [0, 0, 0, 0], "vol": 0})
        elif path == "/deck/transport":
            try:
                args = {k: float(data[k]) for k in ("speed", "bpm") if k in data}
                args.update({k: int(data[k]) for k in ("width", "height") if k in data})
            except (TypeError, ValueError): self.send_json(400, {"ok": False, "error": "bad_number"}); return
            if ("width" in args) != ("height" in args): self.send_json(400, {"ok": False, "error": "bad_resolution"}); return
            if not args or any(not (0 <= v <= (20 if k == "speed" else 999 if k == "bpm" else 4096)) for k, v in args.items()):
                self.send_json(400, {"ok": False, "error": "bad_transport"}); return
            for k, v in args.items(): setattr(STATE, k, v)
            self.send_json(200, {"ok": True, "simulated": True, "execution": "not_performed", "set": args})
        elif path == "/deck/save":
            name = data.get("name")
            if not isinstance(name, str) or not SKETCH.fullmatch(name): self.send_json(400, {"ok": False, "error": "bad_name"}); return
            if name in STATE.sketches and not data.get("overwrite", False): self.send_json(409, {"ok": False, "error": "exists"}); return
            STATE.sketches[name] = {"blocks": [dict(b) for b in STATE.blocks], "tags": [str(x)[:40] for x in data.get("tags", [])][:12]}
            self.send_json(200, {"ok": True, "simulated": True, "execution": "not_performed", "saved": name})
        elif path == "/deck/load":
            name = data.get("name")
            if name not in STATE.sketches: self.send_json(404, {"ok": False, "error": "no_such_sketch"}); return
            if any(b["author"] == "human" for b in STATE.blocks) and not data.get("take", False): self.send_json(409, {"ok": False, "error": "human_blocks"}); return
            STATE.blocks = [dict(b) for b in STATE.sketches[name]["blocks"]]
            self.send_json(200, {"ok": True, "simulated": True, "execution": "not_performed", "loaded": name})
        elif path == "/deck/hush":
            STATE.archives.append([dict(b) for b in STATE.blocks]); STATE.blocks.clear()
            self.send_json(200, {"ok": True, "simulated": True, "execution": "not_performed", "archived_in_memory": True})
        elif path == "/deck/render":
            if data.get("output", "all") not in {"all", "o0", "o1", "o2", "o3"}: self.send_json(400, {"ok": False, "error": "bad_output"}); return
            self.send_json(200, {"ok": True, "simulated": True, "execution": "not_performed"})
        else:
            self.send_json(404, {"ok": False, "error": "not_found"})


def serve(port: int = PORT):
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"Hydra REST emulator listening on http://127.0.0.1:{server.server_port}")
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally: server.server_close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Hydra Deck REST contract emulator")
    parser.add_argument("--port", type=int, default=PORT)
    serve(parser.parse_args().port)
