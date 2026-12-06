"""Contract tests for the isolated Hydra Deck REST emulator (no live Hydra required)."""
import json
import unittest
from http.server import ThreadingHTTPServer
from threading import Thread
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from tools.rea.devices import hydra_deck_emulator as emu


class EmulatorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), emu.Handler)
        cls.thread = Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)

    def setUp(self):
        emu.STATE = emu.DeckState()

    def call(self, path, body=None, headers=None, method=None):
        data = None if body is None else json.dumps(body).encode()
        req = Request(self.base + path, data=data, headers=headers or {}, method=method)
        try:
            with urlopen(req, timeout=2) as response:
                return response.status, json.loads(response.read())
        except HTTPError as exc:
            return exc.code, json.loads(exc.read())

    def test_state_is_explicitly_simulated(self):
        status, data = self.call("/deck/state")
        self.assertEqual(status, 200)
        self.assertTrue(data["simulated"])
        self.assertEqual(data["execution"], "not_performed")

    def test_document_starts_empty(self):
        status, data = self.call("/deck/document")
        self.assertEqual(status, 200)
        self.assertEqual(data["blocks"], [])

    def test_block_create(self):
        status, data = self.call("/deck/block", {"name": "base", "code": "osc(10).out(o0)"})
        self.assertEqual(status, 200)
        self.assertEqual(data["document"], ["base"])

    def test_block_name_rejected(self):
        status, data = self.call("/deck/block", {"name": "../bad", "code": "osc(1).out()"})
        self.assertEqual((status, data["error"]), (400, "bad_block"))

    def test_empty_block_rejected(self):
        status, data = self.call("/deck/block", {"name": "base", "code": "  "})
        self.assertEqual((status, data["error"]), (400, "bad_block"))

    def test_human_block_cannot_be_overwritten(self):
        emu.STATE.blocks = [{"name": "manual", "code": "osc(2).out()", "author": "human"}]
        status, data = self.call("/deck/block", {"name": "manual", "code": "noise().out()"})
        self.assertEqual((status, data["error"]), (409, "human_block"))

    def test_human_block_cannot_be_dropped(self):
        emu.STATE.blocks = [{"name": "manual", "code": "osc(2).out()", "author": "human"}]
        status, data = self.call("/deck/drop", {"name": "manual"})
        self.assertEqual((status, data["error"]), (409, "human_block"))

    def test_sketch_parses_named_blocks(self):
        code = "// @block base\nosc(10).out(o0)\n// @block show\nrender(o0)"
        status, data = self.call("/deck/sketch", {"code": code})
        self.assertEqual(status, 200)
        self.assertEqual(data["document"], ["base", "show"])

    def test_sketch_duplicate_blocks_rejected(self):
        code = "// @block same\nosc(1).out()\n// @block same\nnoise(1).out()"
        status, data = self.call("/deck/sketch", {"code": code})
        self.assertEqual((status, data["error"]), (400, "duplicate_block"))

    def test_sketch_preserves_human_content(self):
        emu.STATE.blocks = [{"name": "manual", "code": "osc().out()", "author": "human"}]
        status, data = self.call("/deck/sketch", {"code": "osc(2).out()"})
        self.assertEqual((status, data["error"]), (409, "human_blocks"))

    def test_crossfade_duration_bounds(self):
        status, data = self.call("/deck/crossfade", {"name": "x", "code": "osc().out()", "seconds": 40})
        self.assertEqual((status, data["error"]), (400, "bad_seconds"))

    def test_transport_requires_width_and_height_together(self):
        status, data = self.call("/deck/transport", {"width": 1920})
        self.assertEqual((status, data["error"]), (400, "bad_resolution"))

    def test_transport_rejects_out_of_range_speed(self):
        status, data = self.call("/deck/transport", {"speed": 99})
        self.assertEqual((status, data["error"]), (400, "bad_transport"))

    def test_source_rejects_non_http_url(self):
        status, data = self.call("/deck/source", {"slot": "s0", "kind": "video", "target": "file:///secret.mp4"})
        self.assertEqual((status, data["error"]), (400, "bad_target"))

    def test_source_is_simulated_and_does_not_fetch(self):
        status, data = self.call("/deck/source", {"slot": "s0", "kind": "image", "target": "https://example.invalid/image.png"})
        self.assertEqual(status, 200)
        self.assertEqual(data["execution"], "not_performed")
        self.assertEqual(emu.STATE.sources["s0"]["state"], "simulated")

    def test_audio_does_not_enable_microphone(self):
        status, data = self.call("/deck/audio", {"enable": True})
        self.assertEqual(status, 200)
        self.assertEqual(data["mic"], "off")
        self.assertFalse(data["audio"])

    def test_screenshot_is_fail_closed(self):
        status, data = self.call("/deck/look", {})
        self.assertEqual((status, data["error"]), (503, "render_not_performed"))

    def test_video_out_is_fail_closed(self):
        status, data = self.call("/deck/video", {"action": "start"})
        self.assertEqual((status, data["error"]), (503, "video_out_not_performed"))

    def test_origin_is_rejected_for_control_api(self):
        status, data = self.call("/deck/state", headers={"Origin": "https://evil.example"})
        self.assertEqual((status, data["error"]), (403, "origin_refused"))

    def test_invalid_json_rejected(self):
        req = Request(self.base + "/deck/block", data=b"{not json", headers={"Content-Type": "application/json"})
        try:
            urlopen(req, timeout=2)
        except HTTPError as exc:
            self.assertEqual(exc.code, 400)
            self.assertEqual(json.loads(exc.read())["error"], "bad_json")
        else:
            self.fail("invalid JSON unexpectedly accepted")

    def test_save_refuses_overwrite_by_default(self):
        emu.STATE.blocks = [{"name": "base", "code": "osc().out()", "author": "agent"}]
        self.assertEqual(self.call("/deck/save", {"name": "demo"})[0], 200)
        status, data = self.call("/deck/save", {"name": "demo"})
        self.assertEqual((status, data["error"]), (409, "exists"))

    def test_hush_archives_in_memory(self):
        emu.STATE.blocks = [{"name": "base", "code": "osc().out()", "author": "agent"}]
        status, data = self.call("/deck/hush", {})
        self.assertEqual(status, 200)
        self.assertTrue(data["archived_in_memory"])
        self.assertEqual(len(emu.STATE.archives), 1)
        self.assertEqual(emu.STATE.blocks, [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
