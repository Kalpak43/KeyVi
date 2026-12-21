"""Tests for the Python runner. Run: python3 -m unittest services/pyrunner/test_server.py (or from this folder)."""

import base64
import json
import os
import shutil
import socket
import sys
import threading
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import server  # noqa: E402

TOKEN = "test-token"


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class RunnerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.port = free_port()
        cls.srv = server.make_server(cls.port, TOKEN, shutil.which("python3"), 2, host="127.0.0.1")
        cls.thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()

    def post(self, body, token=TOKEN, raw=None):
        data = raw if raw is not None else json.dumps(body).encode()
        req = urllib.request.Request("http://127.0.0.1:%d/run" % self.port, data=data, method="POST",
                                     headers={"Content-Type": "application/json"})
        if token:
            req.add_header("Authorization", "Bearer " + token)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def run_gen(self, code, extra=None, **opts):
        files = [{"path": "gen.py", "content": code}] + (extra or [])
        status, res = self.post(dict({"generator": "gen.py", "files": files}, **opts))
        self.assertEqual(status, 200, res)
        return res

    @staticmethod
    def content(res, path):
        for f in res["files"]:
            if f["path"] == path:
                return base64.b64decode(f["content"]).decode()
        return None

    def test_health(self):
        with urllib.request.urlopen("http://127.0.0.1:%d/health" % self.port) as r:
            body = json.loads(r.read())
        self.assertTrue(body["ok"])
        self.assertRegex(body["python"], r"^\d+\.\d+\.\d+$")

    def test_writes_deck(self):
        res = self.run_gen('import os\nos.makedirs("subdecks", exist_ok=True)\n'
                           'open("deck.html","w").write("<section data-slide></section>")\n'
                           'open("subdecks/a.html","w").write("a")\nprint("1 keyframe")\n')
        self.assertEqual(res["exit_code"], 0)
        self.assertFalse(res["timed_out"])
        self.assertEqual(res["stdout"], "1 keyframe\n")
        self.assertEqual(self.content(res, "deck.html"), "<section data-slide></section>")
        self.assertEqual(self.content(res, "subdecks/a.html"), "a")
        self.assertEqual({f["path"] for f in res["files"]}, {"deck.html", "subdecks/a.html"})  # no gen.py, no pycache
        self.assertEqual(res["files"][0]["size"], len("<section data-slide></section>"))

    def test_unchanged_counting(self):
        extra = [{"path": "deck.html", "content": "same"}, {"path": "data.json", "content": "{}"},
                 {"path": "style.css", "content": "old"}, {"path": "helper.py", "content": "X = 1\n"}]
        res = self.run_gen('import helper\nopen("deck.html","w").write("same")\nopen("style.css","w").write("new")\n',
                           extra)
        self.assertEqual(res["unchanged"], 2)  # deck.html written back identical, data.json untouched
        self.assertEqual([f["path"] for f in res["files"]], ["style.css"])
        self.assertEqual(self.content(res, "style.css"), "new")

    def test_exception(self):
        res = self.run_gen('print("before")\ndef f():\n    raise ValueError("boom")\nf()\n')
        self.assertEqual(res["exit_code"], 1)
        self.assertEqual(res["files"], [])
        self.assertIn("ValueError: boom", res["stderr"])
        self.assertIn('File "gen.py", line 3', res["stderr"])
        self.assertEqual(res["stdout"], "before\n")
        self.assertEqual(res["calls"], {"f": 1})

    def test_calls_parsing(self):
        res = self.run_gen('def beat(i):\n    return i\nfor i in range(12):\n    beat(i)\n'
                           'open("deck.html","w").write("x")\n')
        self.assertEqual(res["calls"], {"beat": 12})
        self.assertNotIn("@@S2V-CALLS@@", res["stderr"])

    def test_timeout(self):
        res = self.run_gen("while True:\n    pass\n", timeout_ms=1000)
        self.assertTrue(res["timed_out"])
        self.assertNotEqual(res["exit_code"], 0)
        self.assertLess(res["seconds"], 5)
        self.assertEqual(res["files"], [])

    def refused(self, code, needle):
        res = self.run_gen(code)
        self.assertNotEqual(res["exit_code"], 0, res)
        self.assertIn("s2v generator:", res["stderr"])
        self.assertIn(needle, res["stderr"])

    def test_refuses_socket(self):
        self.refused('import socket\nsocket.socket().connect(("127.0.0.1", 80))\n', "socket")

    def test_refuses_subprocess(self):
        self.refused('import subprocess\nsubprocess.run(["true"])\n', "'_posixsubprocess' is not available")

    def test_refuses_os_system(self):
        self.refused('import os\nos.system("true")\n', "os.system")

    def test_refuses_write_outside(self):
        self.refused('open("/tmp/s2v-pyrunner-test-escape","w").write("x")\n', "writing outside the workspace")
        self.assertFalse(os.path.exists("/tmp/s2v-pyrunner-test-escape"))

    def test_refuses_read_outside(self):
        self.refused('open("/etc/passwd").read()\n', "reading outside the workspace")

    def test_empty_environment(self):
        os.environ["PYRUNNER_SECRET_PROBE"] = "leak"
        try:
            res = self.run_gen('import os, json\nopen("env.json","w").write(json.dumps(dict(os.environ)))\n')
        finally:
            del os.environ["PYRUNNER_SECRET_PROBE"]
        env = json.loads(self.content(res, "env.json"))
        self.assertNotIn("PYRUNNER_SECRET_PROBE", env)
        self.assertEqual(set(env), set(server.CHILD_ENV_BASE) | {"HOME"})

    def test_path_scrubbing(self):
        res = self.run_gen('import os\nprint(os.getcwd())\nprint(os.path.abspath("deck.html"))\n'
                           'open("deck.html","w").write("x")\nraise SystemExit(os.getcwd() + "/x")\n')
        self.assertEqual(res["exit_code"], 1)
        self.assertEqual(res["stdout"], ".\ndeck.html\n")
        self.assertNotIn("s2v-gen-", res["stdout"] + res["stderr"])
        self.assertEqual(res["stderr"].strip(), "x")  # <ws>/x -> x
        res = self.run_gen("raise RuntimeError('x')\n")
        self.assertIn('File "boot.py"', res["stderr"])

    def test_max_stdout(self):
        res = self.run_gen('print("a" * 5000)\nopen("deck.html","w").write("x")\n', max_stdout=100)
        self.assertEqual(res["stdout"], "a" * 100)

    def test_omits_content_over_limits(self):
        res = self.run_gen('for i in range(5):\n    open("f%d.txt" % i,"w").write("x")\n', max_files=3)
        self.assertTrue(res["omitted"])
        self.assertEqual(len(res["files"]), 5)
        self.assertNotIn("content", res["files"][0])

    def test_bad_paths(self):
        for bad in ["../x.py", "/abs.py", "a\\b.py", "a//b.py", "./a.py", ""]:
            status, res = self.post({"generator": "gen.py",
                                     "files": [{"path": "gen.py", "content": ""}, {"path": bad, "content": ""}]})
            self.assertEqual(status, 400, bad)
            self.assertFalse(res["ok"])
        status, _ = self.post({"generator": "missing.py", "files": [{"path": "gen.py", "content": ""}]})
        self.assertEqual(status, 400)
        status, _ = self.post({"generator": "gen.txt", "files": [{"path": "gen.txt", "content": ""}]})
        self.assertEqual(status, 400)
        status, _ = self.post(None, raw=b"{not json")
        self.assertEqual(status, 400)

    def test_auth(self):
        body = {"generator": "gen.py", "files": [{"path": "gen.py", "content": ""}]}
        self.assertEqual(self.post(body, token=None)[0], 401)
        self.assertEqual(self.post(body, token="wrong")[0], 401)


if __name__ == "__main__":
    unittest.main()
