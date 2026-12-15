"""Tests for kv (stdlib only): python3 runtime/test_kv.py
Builds small videos in a temp folder and checks the deck, beats.json and the examples."""
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
os.environ.pop("KV_SILENT", None)
import kv  # noqa: E402


def build(fn, **kw):
    """Run fn(v) on a fresh Video and build it in a temp folder; returns (deck html, beats.json, stdout, folder)."""
    d = tempfile.mkdtemp(prefix="kvtest")
    cwd = os.getcwd()
    os.chdir(d)
    out = io.StringIO()
    try:
        v = kv.Video(kw.pop("format", "long"), **kw)
        fn(v)
        with redirect_stdout(out):
            v.build()
        with open("deck.html") as fh:
            html = fh.read()
        with open("beats.json") as fh:
            beats = json.load(fh)
    finally:
        os.chdir(cwd)
    return html, beats, out.getvalue(), d


def sections(html):
    return re.findall(r"<section.*?</section>", html, re.S)


def ids(sec):
    return set(re.findall(r'data-id="([^"]+)"', sec))


class Identity(unittest.TestCase):
    def test_same_object_same_id(self):
        def f(v):
            c = kv.Circle(60, at=(0, 0), label="A")
            r = kv.Rect(200, 100, at=(300, 0))
            v.beat(None, kv.show(c, r))
            v.beat(None, kv.move(c, to=(-300, 0)))
            v.beat(None, kv.style(r, fill="accent"))
        html, _, _, _ = build(f, silent=True)
        s = sections(html)
        self.assertEqual(len(s), 3)
        common = ids(s[0]) & ids(s[1]) & ids(s[2])
        self.assertTrue(len([i for i in common if i != "kvbg"]) >= 2, common)

    def test_text_change_new_element(self):
        def f(v):
            t = kv.Text("hello", at=(0, 0))
            v.beat(None, kv.show(t))
            v.beat(None, kv.style(t, text="world"))
        html, _, _, _ = build(f, silent=True)
        s = sections(html)
        self.assertIn("hello", s[0])
        self.assertIn("world", s[1])
        def tid(sec, word):
            return re.search(r'data-id="([^"]+)"[^>]*>(?:<[^>]*>)*%s' % word, sec).group(1)
        self.assertNotEqual(tid(s[0], "hello"), tid(s[1], "world"), "the changed text is a new element")
        self.assertIn(tid(s[0], "hello"), ids(s[1]), "the old text stays in B (fading out)")


class Camera(unittest.TestCase):
    def test_fit_grows_small_picture(self):
        def f(v):
            v.beat(None, kv.show(kv.Circle(40, at=(0, 0)), kv.Circle(40, at=(200, 0))))
        _, beats, _, _ = build(f, silent=True)
        fx = beats["beats"][0]["focus"]
        self.assertGreater(fx[2], 2 * 280, fx)   # zoomed in: the 280 px pair is drawn at least twice as large

    def test_explicit_camera(self):
        def f(v):
            a, b = kv.Circle(60, at=(-500, 0)), kv.Circle(60, at=(500, 0))
            v.beat(None, kv.show(a, b))
            v.beat(None, kv.camera(fit=a))
        html, _, _, _ = build(f, silent=True)
        s = sections(html)
        sizes = [float(x) for x in re.findall(r"width:([\d.]+)px;height", s[1])]
        self.assertTrue(any(x > 300 for x in sizes), "the fitted circle is drawn large")

    def test_screen_ignores_camera(self):
        def f(v):
            cap = kv.Text("caption", at="bottom", screen=True)
            c = kv.Circle(30, at=(0, 0))
            v.beat(None, kv.show(cap, c))
            v.beat(None, kv.camera(fit=c, zoom=4))
        html, _, _, _ = build(f, silent=True)
        s = sections(html)
        pos = [re.search(r'caption', x) and re.findall(r'left:([\d.]+)px;top:([\d.]+)px;width:[\d.]+px;height:[\d.]+px;'
                                                         r'[^"]*"[^>]*>(?:<[^>]*>)*caption', x) for x in s]
        self.assertEqual(pos[0], pos[1])


class Layouts(unittest.TestCase):
    def test_tree_positions(self):
        def f(v):
            T = kv.tree({"m": ["f", "t"], "f": ["a", "h"]})
            self.assertLess(T["f"].at[0], T["m"].at[0])
            self.assertGreater(T["t"].at[0], T["m"].at[0])
            self.assertGreater(T["a"].at[1], T["f"].at[1])
            v.beat(None, kv.show(T))
            T.add("z", "t", side="right")
            v.beat(None, kv.show(T["z"], frm=T["t"]), kv.draw(T.edge("t", "z")))
        html, beats, _, _ = build(f, silent=True)
        self.assertEqual(len(beats["beats"]), 2)

    def test_array_graph_code_bars(self):
        def f(v):
            A = kv.array([3, 1, 2])
            self.assertLess(A.slot(0)[0], A.slot(2)[0])
            G = kv.graph(["a", "b", "c"], [("a", "b"), ("b", "c")], at=(0, 300))
            C = kv.code("x = 1\ny = x + 1", at=(0, -300))
            self.assertEqual(C[2].s["text"], "y = x + 1")
            Bs = kv.bars([1, 2, 3], at=(500, 0))
            v.beat(None, kv.show(A, G, C, Bs))
            v.beat(None, kv.swap(A[0], A[2]), C.mark(2), Bs.set(0, 3))
        html, _, out, _ = build(f, silent=True)
        self.assertEqual(len(sections(html)), 2)

    def test_errors_have_hints(self):
        with self.assertRaises(kv.KvError) as e:
            kv.camera(zoom=50)
        self.assertIn("0.1..8", str(e.exception))
        with self.assertRaises(kv.KvError):
            kv.style(kv.Circle(10), colour="red")


class Output(unittest.TestCase):
    def test_beats_json_and_narration(self):
        def f(v):
            v.scene("one")
            t = kv.Text("hi", at=(0, 0))
            v.beat("Say hello to the people.", kv.show(t))
            v.beat(None, kv.pulse(t))
            v.scene("two")
            v.beat("And goodbye.", kv.hide(t))
        html, beats, out, _ = build(f, music="calm")
        self.assertEqual(beats["version"], 1)
        self.assertEqual(set(beats["canvas"]), {"w", "h"})
        b = beats["beats"]
        self.assertEqual([x["n"] for x in b], [1, 2, 3])
        for x in b:
            for k in ("n", "slide", "scene", "say", "verbs", "focus", "words", "minText"):
                self.assertIn(k, x)
        s = sections(html)
        self.assertIn("data-say=", s[0])
        self.assertIn("data-take", s[0])
        self.assertIn("data-take", s[2], "the first beat of a scene starts a take")
        self.assertIn('data-duration=', s[1], "a silent beat gets a hold")
        self.assertIn('data-music="calm"', html)
        self.assertTrue(out.startswith("fonts for render: ["), out[:80])
        self.assertIn("CHECK", out)

    def test_silent(self):
        def f(v):
            v.beat("A narrated line that becomes a hold.", kv.show(kv.Text("x")))
        html, _, _, _ = build(f, silent=True)
        self.assertNotIn("data-say", html)
        self.assertIn("data-duration", html)

    def test_no_scene_no_narration_html_obj(self):
        def f(v):
            h = kv.Html("<b>hi</b>", at=(0, 0), w=300, h=100)
            s = kv.Svg('<circle cx="50" cy="50" r="40" fill="red"/>', at=(300, 0), w=100, h=100)
            v.beat(kv.show(h, s))
            v.beat(kv.move(h, by=(0, 200)), kv.travel(s, along=[s, (300, 300)]),
                   kv.animate(h, "from{rotate:0deg}to{rotate:10deg}"))
        html, _, _, _ = build(f)
        s = sections(html)
        self.assertEqual(len(s), 2)
        self.assertIn("@keyframes kva", html)


def build_v(fn, **kw):
    """Like build(), and also returns the Video (its builder's parts are v._builder.out_parts)."""
    box = {}

    def g(v):
        box["v"] = v
        fn(v)
    html, beats, out, d = build(g, **kw)
    return html, out, box["v"]


def top(sec, pid):
    """The opening tag of the element with data-id pid in a section."""
    m = re.search(r'<[^>]*data-id="%s"[^>]*>' % pid, sec)
    return m.group(0) if m else None


def lt(tag):
    m = re.search(r"left:([-\d.]+)px;top:([-\d.]+)px", tag)
    return float(m.group(1)), float(m.group(2))


class Groups(unittest.TestCase):
    def test_label_is_an_implicit_group(self):
        """A shape's label is inside the shape's element: one data-id, the text has none."""
        def f(v):
            c = kv.Circle(80, at=(0, 0), label="28")
            v.beat(None, kv.show(c))
            v.beat(None, kv.move(c, to=(300, 100)))
        html, _, v = build_v(f, silent=True)
        c = v.objs[0]
        self.assertEqual(v.beats[0].snap[c.label.uid]["root"], c.uid)
        for s in sections(html):
            self.assertIn('data-id="k%d"' % c.uid, s)
            self.assertNotIn('data-id="k%d"' % c.label.uid, s)
            el = re.search(r'data-id="k%d".*?</div></div>\n' % c.uid, s, re.S).group(0)
            self.assertIn("28", el)

    def test_group_moves_as_one(self):
        """move/travel on any part moves the whole Group; layouts and parts never separate."""
        def f(v):
            a = kv.Circle(60, at=(-100, 0), label="A")
            t = kv.Pill("tag", at=(-100, -120))
            v.g = kv.Group(a, t)
            v.a, v.t = a, t
            v.beat(None, kv.show(v.g))
            v.beat(None, kv.move(t, by=(200, 50)))
            v.beat(None, kv.travel(a, along=[(100, -50), (0, 200), (300, 300)]))
        html, _, v = build_v(f, silent=True)
        for b in v.beats:
            sa, st = b.snap[v.a.uid], b.snap[v.t.uid]
            self.assertAlmostEqual(st["x"] - sa["x"], 0.0, 3)
            self.assertAlmostEqual(st["y"] - sa["y"], -120.0, 3)
        self.assertEqual((v.beats[2].snap[v.a.uid]["x"], v.beats[2].snap[v.a.uid]["y"]), (300.0, 300.0))
        for s in sections(html):
            self.assertEqual([i for i in ids(s) if i != "kvbg"], ["k%d" % v.g.uid])
        # the route plays during the hold from where it starts; the next morph starts from where it ended
        m = re.search(r"@keyframes kvt\d+\{(.*?)\}\n", html)
        self.assertTrue(m.group(1).startswith("0.000%{translate:0px 0px}"), m.group(1)[:80])

    def test_travel_hands_over_at_its_end(self):
        """After a travel, the morph into the next beat starts where the travel ended: a new element whose ghost sits
        at the end of the route, the old element hidden from the first frame."""
        def f(v):
            v.c = kv.Circle(60, at=(-300, 0), label="7")
            v.beat(None, kv.show(v.c))
            v.beat(None, kv.travel(v.c, along=[(-300, 0), (0, -200), (300, 0)]))
            v.beat(None, kv.move(v.c, by=(0, 200)))
        html, _, v = build_v(f, silent=True)
        P = v._builder.out_parts
        shown = next(p for p in P[1] if p["uid"] == v.c.uid and not p.get("ghost") and not p.get("copy"))
        ghost = next(p for p in P[1] if p.get("bridge"))
        new = next(p for p in P[2] if p["uid"] == v.c.uid and not p.get("copy"))
        self.assertEqual(ghost["pid"], new["pid"])
        self.assertNotEqual(shown["pid"], new["pid"])
        end = shown["travel"]["rel"][-1]
        self.assertAlmostEqual(ghost["cx"], shown["cx"] + end[0], 3)
        self.assertAlmostEqual(ghost["cy"], shown["cy"] + end[1], 3)
        old = next(p for p in P[2] if p.get("copy") and p["pid"] == shown["pid"])
        self.assertEqual(old.get("istatic"), "opacity:0;")

    def test_traveller_paints_inside_in_every_beat(self):
        """A Dot that travels paints on its inner layer in every beat: the morph after the travel (old element hidden,
        new one from a ghost) must not tween its paint from the layer to the element (it faded out and back in)."""
        def f(v):
            v.d = kv.Dot(at=(-300, 0))
            v.beat(None, kv.show(v.d))
            v.beat(None, kv.travel(v.d, along=[(-300, 0), (300, 0)]))
            v.beat(None, kv.pulse(v.d))
        html, _, v = build_v(f, silent=True)
        for i, sec in enumerate(sections(html)):
            for tag in re.findall(r'<div data-id="k%d[^"]*"[^>]*>' % v.d.uid, sec):
                self.assertNotIn("background", tag, (i, tag))

    def test_part_changes_inside_its_group(self):
        """style on a part changes only it: the shape's colours are the element's own (s2v morphs them), a changed label
        fades inside the element, frame by frame."""
        def f(v):
            v.c = kv.Circle(80, at=(0, 0), fill="#281E10", stroke="#F59E0B", label="9")
            v.beat(None, kv.show(v.c))
            v.beat(None, kv.style(v.c, fill="#143629", stroke="#34D399"), kv.style(v.c.label, text="10"))
        html, _, v = build_v(f, silent=True)
        s = sections(html)[1]
        el = re.search(r'<div data-media[^>]*data-id="k%d".*?</div></div>\n' % v.c.uid, s, re.S)
        self.assertIsNotNone(el, "the group's element carries data-media for its parts' animations")
        self.assertIn("background:#143629", el.group(0))                  # the shape paints the element: s2v morphs it
        self.assertIn("background:#281E10", sections(html)[0])
        self.assertIn('data-t="9"', el.group(0))                          # the old label, fading out ...
        self.assertIn('data-t="10"', el.group(0))                         # ... and the new one
        self.assertNotIn(">10<", el.group(0), "a changing label is drawn from an attribute, not as text")

    def test_ungroup_is_continuous(self):
        """A label taken out starts exactly where it was drawn inside its group; one joining glides in from where it was."""
        def f(v):
            v.c = kv.Circle(80, at=(0, 0), label="28")
            v.d = kv.Circle(80, at=(400, 0))
            v.beat(None, kv.show(v.c, v.d))
            kv.ungroup(v.c.label)
            v.beat(None, kv.move(v.c.label, to=(0, -250)))
            v.g = kv.Group(v.d, v.c.label)
            v.beat(None, kv.move(v.g, by=(0, 200)))
        html, out, v = build_v(f, silent=True)
        P = v._builder.out_parts
        lab = v.c.label.uid
        kid = next(k for k in next(p for p in P[0] if p["t"] == "unit" and p["uid"] == v.c.uid)["kids"] if k["uid"] == lab)
        ghost = next(p for p in P[0] if p.get("ghost") and p["uid"] == lab)
        self.assertAlmostEqual(ghost["cx"], kid["cx"], 3)
        self.assertAlmostEqual(ghost["cy"], kid["cy"], 3)
        self.assertAlmostEqual(ghost["size"], kid["size"], 3)
        # joining: in beat 3 the label is inside g's element, it glides there (an animation from its old pose),
        # and its separate element is hidden from the first frame
        U = next(p for p in P[2] if p["t"] == "unit" and p["uid"] == v.g.uid)
        k3 = next(k for k in U["kids"] if k["uid"] == lab)
        self.assertTrue(k3.get("lay"))
        hid = next(p for p in P[2] if p.get("copy") and p["uid"] == lab)
        self.assertEqual(hid.get("istatic"), "opacity:0;")
        self.assertNotIn("a part of group", out)

    def test_text_change_never_overlaps(self):
        """A changed text: the old one fades out fast, the new one waits; at no frame are both above 6%."""
        def f(v):
            v.t = kv.Text("Insert 28", at=(0, -300), screen=True)
            v.beat(None, kv.show(v.t))
            v.beat(None, kv.style(v.t, text="< 35"))
        html, _, v = build_v(f, silent=True)
        s = sections(html)[1]
        old = top(s, "k%d" % v.t.uid)
        new = top(s, "k%dv1" % v.t.uid)
        self.assertIn('data-ease="expo.out"', old)
        self.assertIn("opacity:0", old)
        self.assertIn('data-ease="power3.in"', new)
        T = float(re.search(r'data-transition="morph ([\d.]+)', sections(html)[0]).group(1))
        N = round(T * 30)
        d = round(float(re.search(r'data-delay="([\d.]+)"', new).group(1)) * 30)
        st, ln = round(0.15 * N) + d, round(0.85 * N) - round(0.15 * N)
        worst = max(min(1 - kv._gsap("expo.out", k / N), kv._gsap("power3.in", (k - st) / ln)) for k in range(N + d + ln + 1))
        self.assertLess(worst, 0.06)

    def test_check_catches_accidental_split_only(self):
        """CHECK reports a part shown away from its group (or its rest pose) before a morph; not a deliberate one."""
        def acc(v):
            c = kv.Circle(80, at=(0, 0), label="28")
            v.beat(None, kv.show(c))
            v.beat(None, kv.animate(c.label, "from{translate:0 0}to{translate:120px 0}"))
            v.beat(None, kv.move(c, by=(100, 0)))
        _, out, _ = build_v(acc, silent=True)
        self.assertIn("a part of group", out)

        def whole(v):
            c = kv.Circle(80, at=(0, 0), label="28")
            v.beat(None, kv.show(c))
            v.beat(None, kv.animate(c, "to{transform:translateX(90px)}"))
            v.beat(None, kv.move(c, by=(100, 0)))
        _, out, _ = build_v(whole, silent=True)
        self.assertIn("jumps back", out)

        def deliberate(v):
            c = kv.Circle(80, at=(0, 0), label="28")
            v.beat(None, kv.show(c))
            kv.ungroup(c.label)
            v.beat(None, kv.travel(c.label, along=[(0, 0), (200, -200), (400, 0)]))
            v.beat(None, kv.move(c, by=(100, 0)), kv.animate(c, "from{scale:1.2}to{scale:1}"))
        _, out, _ = build_v(deliberate, silent=True)
        self.assertNotIn("a part of group", out)
        self.assertNotIn("jumps back", out)


def _kf(html, name):
    """The keyframe stops of @keyframes `name`: [(percent, body)]."""
    m = re.search(r"@keyframes %s\{(.*?)\}\}" % re.escape(name), html)
    return [(float(a), b) for a, b in re.findall(r"([\d.]+)%\{([^}]*)", m.group(1) + "}")]


def _frac(off):
    """kv's timed-draw dashoffset (dash 4, gap 8, pathLength 1) -> drawn fraction."""
    return 0.0 if off > 4 else (1.0 if off <= 1.0001 else 4 - off)


def _anim_name(sec, pid, prefix):
    el = re.search(r'<path data-id="%s"[^>]*>' % re.escape(pid), sec) or re.search(r'data-id="%s".*?>' % re.escape(pid), sec, re.S)
    return re.search(r"(%s\d+) " % prefix, sec[el.start():el.start() + 4000]).group(1)


class CameraAndDraw(unittest.TestCase):
    """Objects that leave or arrive while the camera moves ride the camera; timed draws; a dot and its line in sync."""

    def scene(self, v):
        v.A, v.B = kv.Circle(50, at=(-400, 0), label="A"), kv.Circle(50, at=(400, 0), label="B")
        v.ln = kv.Line(v.A, v.B, color="accent", width=10)
        v.ln2 = kv.Line(v.A, v.B, color="accent2", width=6)

    @staticmethod
    def ends_on(test, pts, a, b, r):
        """A line's ends sit on the rims of circles a and b (canvas parts)."""
        for p, c in ((pts[0], a), (pts[-1], b)):
            test.assertAlmostEqual(((p[0] - c["cx"]) ** 2 + (p[1] - c["cy"]) ** 2) ** 0.5, r, delta=2.5)

    def test_exit_rides_camera(self):
        """A line hidden in a camera move: its copy in B is where the camera puts it (on its nodes), on the
        transition's own ease, with no data-delay; a delayed hide fades during the hold by its own animation, and the
        next beat keeps it hidden."""
        def f(v):
            self.scene(v)
            v.beat(None, kv.show(v.A, v.B), kv.draw(v.ln, v.ln2), kv.camera(fit=[v.A, v.B]))
            v.beat(None, kv.hide(v.ln), kv.hide(v.ln2, at=0.6), kv.camera(zoom=2.0, center=v.A))
            v.beat(None, kv.pulse(v.A))
        html, _, v = build_v(f, silent=True)
        B = v._builder
        self.assertTrue(B.camchg[1])
        P1 = B.out_parts[1]
        node = lambda u: next(p for p in P1 if p["uid"] == u and not p.get("copy") and not p.get("ghost"))
        c1 = next(p for p in P1 if p["uid"] == v.ln.uid and p.get("copy"))
        c2 = next(p for p in P1 if p["uid"] == v.ln2.uid and p.get("copy"))
        self.assertIsNone(c1.get("ease"))
        self.assertEqual(c1["op"], 0.0)
        z = B.cams[1][2]
        self.ends_on(self, c1["pts"], node(v.A.uid), node(v.B.uid), 50 * z)
        self.ends_on(self, c2["pts"], node(v.A.uid), node(v.B.uid), 50 * z)
        self.assertTrue(c2.get("endhidden") and c2.get("sanim"))
        self.assertGreater(c2["op"], 0.5)
        s = sections(html)
        el = re.search(r'<path data-id="%s"[^>]*>' % c2["pid"], s[1]).group(0)
        self.assertNotIn("data-delay", el)
        self.assertNotIn("data-ease", el)
        twin = next(p for p in B.out_parts[2] if p["pid"] == c2["pid"])
        self.assertTrue(twin.get("hidepath"))

    def test_entering_ghost_under_old_camera(self):
        """What arrives in a camera move starts where the OLD camera would draw it: a dot's ghost, a drawn line's
        ghost (its ends on the nodes' old places); a delayed entrance rides hidden and comes in by its inner layer."""
        def f(v):
            self.scene(v)
            v.dot = kv.Dot(at=(0, -200))
            v.tag = kv.Text("hi", at=(0, 200))
            v.beat(None, kv.show(v.A, v.B), kv.camera(fit=[v.A, v.B]))
            v.beat(None, kv.show(v.dot), kv.draw(v.ln), kv.show(v.tag, at=0.5), kv.camera(zoom=1.6, center=v.B))
        html, _, v = build_v(f, silent=True)
        B = v._builder
        ca = B.cams[0]
        P0 = B.out_parts[0]
        g = next(p for p in P0 if p["uid"] == v.dot.uid and p.get("ghost"))
        want = B.C(ca, (0, -200))
        self.assertAlmostEqual(g["cx"], want[0], delta=1)
        self.assertAlmostEqual(g["cy"], want[1], delta=1)
        gl = next(p for p in P0 if p["uid"] == v.ln.uid and p.get("ghost"))
        node = lambda u: next(p for p in P0 if p["uid"] == u and not p.get("ghost"))
        self.ends_on(self, gl["pts"], node(v.A.uid), node(v.B.uid), 50 * ca[2])
        tag = next(p for p in B.out_parts[1] if p["uid"] == v.tag.uid and not p.get("copy"))
        self.assertTrue(tag.get("xin"))
        self.assertNotIn("data-delay", sections(html)[1])

    def test_draw_dur_and_ease(self):
        """draw(dur=, ease=) draws in the hold by its own dash animation over exactly dur seconds."""
        def f(v):
            self.scene(v)
            v.beat(None, kv.show(v.A, v.B))
            v.beat(None, kv.draw(v.ln, dur=1.5, ease="linear", at=0.2), hold=2)
        html, _, v = build_v(f, silent=True)
        B = v._builder
        p = next(q for q in B.out_parts[1] if q["uid"] == v.ln.uid and not q.get("ghost"))
        anim, rest = p["tdraw"]
        self.assertGreater(rest, 1.0)                    # hidden at rest (past the round cap)
        total = float(re.search(r" ([\d.]+)s linear", anim).group(1))
        self.assertAlmostEqual(total, B.T[1] + 0.2 + 1.5, 3)
        sec = sections(html)[1]
        el = re.search(r'<path data-id="%s"[^>]*>' % p["pid"], sec).group(0)
        self.assertIn('pathLength="1"', el)
        self.assertNotIn("data-draw", el)
        ks = _kf(html, anim.split()[0])
        mid = [b for a, b in ks if abs(a / 100 * total - (B.T[1] + 0.2 + 0.75)) < 0.04]
        self.assertTrue(mid and abs(_frac(float(mid[0].split(":")[1])) - 0.5) < 0.04, ks)   # linear: half at half time
        g = next(q for q in B.out_parts[0] if q["uid"] == v.ln.uid and q.get("ghost"))
        self.assertTrue(g.get("hidepath"))
        with self.assertRaises(kv.KvError):
            kv.draw(v.ln, ease="bouncy")

    def test_travel_draw_in_sync(self):
        """travel(dot, route, draw=lines): the lines' tips are on the dot at every keyframe (same times, same ease),
        across two legs, and the line is not drawn before the dot reaches it."""
        def f(v):
            v.A, v.B = kv.Circle(50, at=(-500, 0), label="A"), kv.Circle(50, at=(0, -250), label="B")
            v.C = kv.Circle(50, at=(450, 100), label="C")
            v.l1, v.l2 = kv.Line(v.A, v.B, color="accent", width=10), kv.Line(v.B, v.C, color="accent", width=10)
            v.dot = kv.Dot(at=(-500, 0))
            v.beat(None, kv.show(v.A, v.B, v.C), kv.draw(kv.Line(v.A, v.C)))
            v.beat(None, kv.travel(v.dot, along=[v.A, v.B, v.C], dur=2, ease="inout", draw=[v.l1, v.l2]), hold=2.5)
        html, _, v = build_v(f, silent=True)
        B = v._builder
        P = B.out_parts[1]
        d = next(p for p in P if p["uid"] == v.dot.uid and not p.get("ghost") and not p.get("copy"))
        tn = re.search(r"(kvt\d+) ", d["ianim"][0]).group(1)
        tk = [(a, tuple(float(x) for x in re.findall(r"-?[\d.]+", b))) for a, b in _kf(html, tn)]
        S = d["travel"]["S"]
        checked = 0
        for ln in (v.l1, v.l2):
            q = next(p for p in P if p["uid"] == ln.uid and not p.get("ghost"))
            dk = _kf(html, q["tdraw"][0].split()[0])
            self.assertEqual([round(a, 3) for a, _ in dk[1:]], [round(a, 3) for a, _ in tk])
            (x0, y0), (x1, y1) = q["pts"][0], q["pts"][-1]
            for (pa, off), (pb, (tx, ty)) in zip(dk[1:], tk):
                o = float(off.split(":")[1])
                fr = _frac(o)
                px, py = S[0] + tx, S[1] + ty
                if 0.02 < fr < 0.98:
                    tip = (x0 + (x1 - x0) * fr, y0 + (y1 - y0) * fr)
                    self.assertLess(((tip[0] - px) ** 2 + (tip[1] - py) ** 2) ** 0.5, 1.0)
                    checked += 1
        self.assertGreater(checked, 20)

    def test_traveller_leaves_from_its_end(self):
        """A traveller hidden in the next beat fades where its travel ended: its fading copy has its own id, starting
        from a ghost at the END; the element itself (resting at the START) stays hidden, not flying back."""
        def f(v):
            self.scene(v)
            v.dot = kv.Dot(at=(-400, 0))
            v.beat(None, kv.show(v.A, v.B), kv.travel(v.dot, along=[v.A, v.B], dur=1), hold=1.5)
            v.beat(None, kv.hide(v.dot))
        html, _, v = build_v(f, silent=True)
        s = sections(html)
        k = "k%d" % v.dot.uid
        self.assertIn('data-id="%sx"' % k, s[0])
        self.assertIn('data-id="%sx"' % k, s[1])
        ghost = re.search(r'data-id="%sx"[^>]*left:([\d.]+)px' % k, s[0])
        start = re.search(r'data-id="%s"[^>]*left:([\d.]+)px' % k, s[0])
        self.assertGreater(float(ghost.group(1)), float(start.group(1)) + 500)   # the ghost sits at B, the rest at A

    def test_drawn_lines_carry_no_data_draw(self):
        """A fully drawn line has no data-draw (s2v makes every data-draw a pathLength-1 dash, which the Hyperframes
        renderer cut short when a zoom-out morph scaled the line up); an undrawn one keeps data-draw="0"."""
        def f(v):
            self.scene(v)
            v.beat(None, kv.show(v.A, v.B), kv.draw(v.ln))
            v.beat(None, kv.camera(zoom=2.0, center=v.A))
            v.beat(None, kv.camera(zoom=0.6, center=v.A), kv.erase(v.ln))
        html, _, v = build_v(f, silent=True)
        s = sections(html)
        self.assertNotIn("data-draw", s[1])
        self.assertIn('data-draw="0"', s[2])

    def test_sweep_colour_along_line(self):
        """style(line, color=, sweep=True): a coloured copy draws over the line in the hold; from the next beat the
        line itself has the colour (a new element, shown from frame 0) and the copy and the old element are hidden."""
        def f(v):
            self.scene(v)
            v.beat(None, kv.show(v.A, v.B), kv.draw(v.ln))
            v.beat(None, kv.style(v.ln, color="bad", width=14, sweep=True, dur=1.2), hold=1.6)
            v.beat(None, kv.pulse(v.B))
        html, _, v = build_v(f, silent=True)
        B = v._builder
        P1, P2 = B.out_parts[1], B.out_parts[2]
        orig1 = next(p for p in P1 if p["uid"] == v.ln.uid and not p.get("ghost") and not p.get("copy"))
        ov = next(p for p in P1 if p["t"] == "path" and p.get("tdraw") and not p.get("ghost"))
        self.assertNotEqual(orig1["color"], ov["color"])
        orig2 = next(p for p in P2 if p["uid"] == v.ln.uid and not p.get("copy"))
        self.assertEqual(orig2["color"], ov["color"])
        self.assertNotEqual(orig2["pid"], orig1["pid"])
        ghost = next(p for p in P1 if p["pid"] == orig2["pid"])
        self.assertTrue(ghost.get("hidepath"))
        self.assertGreater(ghost["op"], 0.5)
        for pid in (orig1["pid"], ov["pid"]):
            self.assertTrue(next(p for p in P2 if p["pid"] == pid).get("hidepath"))
        with self.assertRaises(kv.KvError):
            kv.style(v.A, color="bad", sweep=True)


class Examples(unittest.TestCase):
    def test_examples_build_in_sandbox(self):
        """Each example runs like the platform runs gen.py: python3 -I -B in a folder holding kv.py."""
        ex = os.path.join(HERE, "examples")
        for name in sorted(os.listdir(ex)):
            if not name.endswith(".py"):
                continue
            d = tempfile.mkdtemp(prefix="kvex")
            shutil.copy(os.path.join(HERE, "kv.py"), d)
            shutil.copy(os.path.join(ex, name), os.path.join(d, "gen.py"))
            r = subprocess.run([sys.executable, "-I", "-B", "-c",
                                "import sys,runpy; sys.path.insert(0,'.'); runpy.run_path('gen.py', run_name='__main__')"],
                               cwd=d, capture_output=True, text=True, timeout=60, env={})
            self.assertEqual(r.returncode, 0, name + ": " + r.stderr[-800:])
            self.assertTrue(r.stdout.startswith("fonts for render: "), name)
            self.assertTrue(os.path.exists(os.path.join(d, "deck.html")), name)
            with open(os.path.join(d, "beats.json")) as fh:
                b = json.load(fh)
            self.assertGreater(len(b["beats"]), 5, name)


if __name__ == "__main__":
    unittest.main(verbosity=1)
