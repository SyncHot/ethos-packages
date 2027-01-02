#!/usr/bin/env python3
"""Integration tests for ethos-subtitle-engine /transcribe endpoint."""

import importlib.util
import json
import os
import threading
import time
import unittest
from http.client import HTTPConnection

# Load server module dynamically to avoid Pyright issues
_spec = importlib.util.spec_from_file_location(
    'subtitle_main',
    os.path.join(os.path.dirname(__file__), '..', 'server', 'main.py')
)
if _spec is None or _spec.loader is None:
    raise ImportError('Failed to load subtitle_main module')
_subtitle_main = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_subtitle_main)
Handler = _subtitle_main.Handler
ThreadingHTTPServer = _subtitle_main.ThreadingHTTPServer

TEST_PORT = 18099

class TranscribeTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(('127.0.0.1', TEST_PORT), Handler)
        cls.server.daemon_threads = True
        cls.thread = threading.Thread(target=cls.server.serve_forever)
        cls.thread.daemon = True
        cls.thread.start()
        time.sleep(0.2)

    @classmethod
    def tearDownClass(cls):
        cls.server.server_close()

    def _post(self, payload):
        conn = HTTPConnection('127.0.0.1', TEST_PORT, timeout=5)
        body = json.dumps(payload).encode()
        conn.request('POST', '/transcribe', body=body, headers={'Content-Type': 'application/json'})
        resp = conn.getresponse()
        data = resp.read()
        conn.close()
        return resp.status, json.loads(data.decode())

    def test_success_creates_srt(self):
        # Create a dummy video file under allowed root
        # Use /home/marcin if writable
        video_path = '/home/marcin/ethos-subtitle-engine-test-video.mp4'
        try:
            with open(video_path, 'wb') as f:
                f.write(b'\x00\x00\x00\x18ftypmp42')
            status, resp = self._post({'video_path': video_path})
            self.assertEqual(status, 200)
            self.assertEqual(resp.get('status'), 'completed')
            srt_path = resp.get('srt_path')
            self.assertTrue(srt_path.endswith('.srt'))
            self.assertTrue(os.path.isfile(srt_path))
            # Verify SRT content format
            with open(srt_path, encoding='utf-8') as _f:
                content = _f.read()
            self.assertIn('-->', content)
            self.assertIn('Transcription placeholder', content)
        finally:
            for p in [video_path, video_path.rsplit('.',1)[0]+'.srt']:
                if os.path.exists(p):
                    os.remove(p)

    def test_missing_file_returns_404(self):
        status, resp = self._post({'video_path': '/home/marcin/does-not-exist-xyz.mp4'})
        self.assertEqual(status, 404)
        self.assertIn('not found', resp.get('error',''))

    def test_outside_scope_returns_403(self):
        # Use a path outside allowed roots
        status, resp = self._post({'video_path': '/var/outside.mp4'})
        self.assertEqual(status, 403)
        self.assertIn('outside allowed scope', resp.get('error',''))

    def test_missing_video_path_returns_400(self):
        status, resp = self._post({})
        self.assertEqual(status, 400)
        self.assertIn('video_path required', resp.get('error',''))

if __name__ == '__main__':
    unittest.main()
