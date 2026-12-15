"""kv: a motion-graphics runtime that compiles to s2v decks. Standard library only. REFERENCE.md is the manual.

    from kv import *
    v = Video("short", look=Look(bg="#0E1116", ink="#E8EAF0", accent="#FFB020", font="Space Grotesk"), target=50)
    T = tree({"50": ["30", "70"]})
    v.scene("build")
    v.beat("Start with one number.", show(T["50"], how="pop"))
    v.beat("Smaller goes left.", show(T["30"], frm=T["50"]), draw(T.edge("50", "30")))
    v.build()

Objects persist by Python identity (stable data-ids), live in world coordinates (px, origin at the centre), and a
camera per beat maps them to the canvas (auto-fit by default). One beat = one s2v slide.
"""
import html as _h
import json as _j
import math
import os
import re as _re

__all__ = ["Video", "Look", "KvError", "Circle", "Rect", "Pill", "Text", "Line", "Arrow", "Path", "Dot", "Icon",
           "Image", "Svg", "Html", "Group", "ungroup", "tree", "graph", "row", "col", "grid", "array", "bars", "plot", "code",
           "stack", "show", "hide", "move", "style", "focus", "undim", "draw", "erase", "travel", "flow", "pulse",
           "count", "type", "write", "spin", "shake", "animate", "split", "copy", "swap", "camera", "mix", "ICONS", "around"]


class KvError(Exception):
    """Misuse of the runtime. The message says what to change."""


_V = None   # the current Video


def _cur():
    if _V is None:
        raise KvError("create the Video first: v = Video(\"short\", look=Look(...)) before any object or layout")
    return _V


# ================================================================== formats, sizes, colours

FORMATS = {
    # w, h, safe margins as fractions (left, top, right, bottom): player UI covers these on phones / players
    "short": dict(w=1080, h=1920, m=(0.08, 0.12, 0.08, 0.23)),
    "long": dict(w=1920, h=1080, m=(0.06, 0.08, 0.06, 0.09)),
    "square": dict(w=1080, h=1080, m=(0.07, 0.08, 0.07, 0.10)),
}
SIZES = {
    "short": dict(hero=168, title=96, body=60, label=48, small=40),
    "long": dict(hero=150, title=84, body=52, label=40, small=34),
    "square": dict(hero=140, title=80, body=50, label=40, small=34),
}
MINS = {"short": (44, 34), "long": (40, 30), "square": (40, 30)}   # (body, label) px after the camera
NODE_R = {"short": 64, "long": 56, "square": 56}

_NAMED = set(("transparent white black red green blue yellow orange purple pink gray grey cyan magenta gold silver "
              "navy teal crimson coral salmon tomato orchid plum khaki ivory beige lime olive maroon indigo violet "
              "turquoise tan chocolate brown currentcolor none").split())


def _rgb(c):
    c = c.strip()
    if _re.fullmatch(r"#[0-9a-fA-F]{3}", c):
        return tuple(int(ch * 2, 16) for ch in c[1:])
    if _re.fullmatch(r"#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?", c):
        return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))
    return None


def _hex(rgb):
    return "#%02X%02X%02X" % tuple(max(0, min(255, int(round(v)))) for v in rgb)


def mix(a, b, t=0.5):
    """A colour between a and b (roles or hex): t=0 is a, t=1 is b."""
    ca, cb = _rgb(_col(a)), _rgb(_col(b))
    if not ca or not cb:
        raise KvError("mix(%r, %r): both colours must be hex (#rrggbb) or look roles" % (a, b))
    return _hex([x + (y - x) * t for x, y in zip(ca, cb)])


def _col(c):
    """A look role ("accent") or a CSS colour, as CSS."""
    if c is None:
        return None
    if not isinstance(c, str):
        raise KvError("colour %r: use a look role (%s) or a CSS colour string" % (c, ", ".join(Look.ROLES)))
    if _V is not None and c in _V.look.roles:
        return _V.look.roles[c]
    low = c.strip().lower()
    if _rgb(c) or low.startswith(("rgb", "hsl", "oklch", "oklab", "var(", "color(")) or low in _NAMED:
        return c
    raise KvError("unknown colour %r: use a look role (%s) or a CSS colour (#rrggbb, rgb(), a CSS name)"
                  % (c, ", ".join(Look.ROLES)))


class Look:
    """The film's look: colour roles, fonts, stroke, corners, texture. Every colour argument takes a role name."""
    ROLES = ("bg", "ink", "muted", "accent", "accent2", "accent3", "surface", "line", "good", "bad")

    def __init__(self, bg="#0E1116", ink="#ECEFF4", muted="#7D8597", accent="#FFB020", accent2="#5CC8FF",
                 accent3=None, surface=None, line=None, good="#3DDC97", bad="#FF5C6C", font="Inter", head=None,
                 mono="JetBrains Mono", hand="Caveat", weight=700, body=500, stroke=5, radius=18, texture=None,
                 halo=True, css=""):
        for k, c in (("bg", bg), ("ink", ink), ("accent", accent)):
            if not _rgb(c):
                raise KvError("Look(%s=%r): give a hex colour like #0E1116" % (k, c))
        r = dict(bg=bg, ink=ink, muted=muted, accent=accent, accent2=accent2)
        self.roles = r
        r["accent3"] = accent3 or (mix(accent, accent2, 0.5) if _rgb(accent2) else accent)
        r["surface"] = surface or _hex([x + (y - x) * 0.08 for x, y in zip(_rgb(bg), _rgb(ink))])
        r["line"] = line or _hex([x + (y - x) * 0.42 for x, y in zip(_rgb(bg), _rgb(ink))])
        r["good"], r["bad"] = good, bad
        self.font, self.head, self.mono, self.hand = font, head or font, mono, hand
        self.weight, self.body, self.stroke, self.radius = weight, body, stroke, radius
        tex = texture if isinstance(texture, (list, tuple)) else ([texture] if texture else [])
        for t in tex:
            if t not in ("dots", "grid", "lines", "glow", "vignette"):
                raise KvError("Look(texture=%r): use dots, grid, lines, glow, vignette, a list of them, or None" % t)
        self.texture, self.halo, self.css = tex, halo, css
        self.light = sum(_rgb(bg)) > 382


# ================================================================== text measuring

# Helvetica advance widths (1/1000 em) for ASCII 32..126; grotesks are within ~5%. Scaled per family below.
_AW = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556,
       556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667,
       556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556,
       556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722,
       500, 500, 500, 334, 260, 334, 584]
_WIDE = {"montserrat": 1.16, "poppins": 1.12, "space grotesk": 1.03, "inter": 1.04, "manrope": 1.04,
         "plus jakarta sans": 1.03, "dm sans": 1.0, "geist": 1.02, "outfit": 1.0, "sora": 1.1, "syne": 1.08,
         "archivo": 1.0, "fraunces": 1.0, "playfair display": 0.98, "bricolage grotesque": 1.0, "caveat": 0.8,
         "handlee": 0.95, "unbounded": 1.3, "lexend": 1.08, "rubik": 1.03, "nunito": 1.0, "work sans": 1.06}


def _text_w(s, px, family="", weight=500, mono=False):
    if mono:
        return len(s) * 0.6 * px
    k = _WIDE.get(family.lower(), 1.04) * (1.0 + max(0, weight - 400) / 300 * 0.05)
    tot = 0
    for ch in s:
        o = ord(ch)
        tot += _AW[o - 32] if 32 <= o <= 126 else 600
    return tot / 1000 * px * k


def _plain(s):
    return s.replace("*", "")


def _wrap(s, px, family, weight, mono, width):
    out = []
    for para in s.split("\n"):
        if not width:
            out.append(para)
            continue
        cur = ""
        for w in para.split(" "):
            t = (cur + " " + w).strip() if cur else w
            if cur and _text_w(_plain(t), px, family, weight, mono) > width:
                out.append(cur)
                cur = w
            else:
                cur = t
        out.append(cur)
    return out


# ================================================================== objects

_LAYER = dict(line=1, path=1, shape=2, icon=2, img=2, html=2, svg=2, text=3, dot=4)


class Obj:
    """Base of every drawable thing. State lives in self.s; read it as attributes (o.x, o.text...)."""
    kind = "obj"

    def __init__(self, at=(0, 0), screen=False, z=None, opacity=1.0, **st):
        V = _cur()
        s = dict(kind=self.kind, x=0.0, y=0.0, screen=bool(screen), z=z, opacity=float(opacity), visible=False,
                 anchor=None, spin=0, flow=None, ping=False, drawn=1.0)
        s.update(st)
        object.__setattr__(self, "s", s)
        object.__setattr__(self, "uid", V._uid())
        object.__setattr__(self, "kids", [])
        object.__setattr__(self, "owner", None)
        object.__setattr__(self, "grp", None)
        V.objs.append(self)
        self._place(at)

    # --- attribute access to state
    def __getattr__(self, k):
        s = self.__dict__.get("s")
        if s is not None and k in s:
            return s[k]
        raise AttributeError(k)

    def __setattr__(self, k, v):
        if k in self.s:
            if k in ("x", "y"):
                self._moveto(v if k == "x" else self.s["x"], v if k == "y" else self.s["y"])
            else:
                self.s[k] = v
        else:
            object.__setattr__(self, k, v)

    def __repr__(self):
        return "<%s k%d%s>" % (self.__class__.__name__, self.uid, " %r" % self.s["text"] if "text" in self.s else "")

    # --- geometry (world)
    @property
    def at(self):
        return (self.s["x"], self.s["y"])

    def box(self):
        """World box (x0, y0, x1, y1)."""
        return _box(self.s)

    def _place(self, at):
        if isinstance(at, str):
            if not self.s["screen"]:
                raise KvError("%r: a named place like %r needs screen=True (a caption/title fixed on screen); in the "
                              "world give at=(x, y)" % (self, at))
            self.s["anchor"] = at
            return
        x, y = _pt(at)
        self._moveto(x, y)

    def _moveto(self, x, y):
        g = self.__dict__.get("grp")
        if g is not None:
            # a member of a Group moves with its group: the parts of a group never drift apart
            g._shift(x - self.s["x"], y - self.s["y"])
            return
        self._mv(x, y)

    def _mv(self, x, y):
        dx, dy = x - self.s["x"], y - self.s["y"]
        self.s["x"], self.s["y"] = float(x), float(y)
        for k in self.kids:
            k._mv(k.s["x"] + dx, k.s["y"] + dy)

    def _scale(self, f):
        s = self.s
        for k in ("w", "h", "r", "size", "sw"):
            if s.get(k):
                s[k] = s[k] * f
        if "text" in s:
            _measure(s)
        for k in self.kids:
            k._mv(s["x"] + (k.s["x"] - s["x"]) * f, s["y"] + (k.s["y"] - s["y"]) * f)
            k._scale(f)

    def _attach(self, kid):
        kid.owner = self
        self.kids.append(kid)
        kid.s["screen"] = self.s["screen"]
        kid.s["layer_of"] = self.uid
        return kid

    def copy(self, at=None):
        """A new object with the same look (and copies of its label), at `at` or the same place. Hidden until shown."""
        V = _cur()
        c = object.__new__(self.__class__)
        object.__setattr__(c, "s", dict(self.s, visible=False, spin=0, flow=None, ping=False, anchor=self.s["anchor"]))
        object.__setattr__(c, "uid", V._uid())
        object.__setattr__(c, "kids", [])
        object.__setattr__(c, "owner", None)
        object.__setattr__(c, "grp", None)
        for k, v in self.__dict__.items():
            if k not in ("s", "uid", "kids", "owner", "grp"):
                object.__setattr__(c, k, v)
        V.objs.append(c)
        for k in self.kids:
            kc = k.copy()
            c._attach(kc)
            if k is getattr(self, "label", None):
                object.__setattr__(c, "label", kc)
        if at is not None:
            c._mv(*_pt(at))
        return c


def _pt(p):
    """A world point from (x, y), an object (its centre) or a group."""
    if isinstance(p, (Obj, _Coll)):
        b = p.box()
        return ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)
    try:
        x, y = p
        return (float(x), float(y))
    except (TypeError, ValueError):
        raise KvError("expected a point (x, y) or an object, got %r" % (p,))


def _size(v, role="body"):
    V = _cur()
    if v is None:
        v = role
    if isinstance(v, str):
        if v not in V.sizes:
            raise KvError("size %r: use %s or a number of px" % (v, ", ".join(V.sizes)))
        return float(V.sizes[v]), v
    return float(v), ("label" if v < V.sizes["body"] else "body")


def _measure(s):
    V = _cur()
    fam = s.get("family") or V.look.font
    lines = _wrap(str(s["text"]), s["size"], fam, s["weight"], s.get("mono"), s.get("width"))
    s["lines"] = lines
    s["w"] = max([_text_w(_plain(l), s["size"], fam, s["weight"], s.get("mono")) for l in lines] + [s["size"] * 0.3])
    s["h"] = len(lines) * s["size"] * s.get("lh", 1.18)


class Text(Obj):
    """Text centred at `at`. size: hero|title|body|label|small or px. *word* marks accent colour."""
    kind = "text"

    def __init__(self, text, at=(0, 0), size="body", color="ink", weight=None, font=None, align="center",
                 width=None, screen=False, halo=None, z=None, opacity=1.0, accent="accent"):
        V = _cur()
        px, role = _size(size)
        fam = {None: None, "head": V.look.head, "body": V.look.font, "mono": V.look.mono, "hand": V.look.hand}.get(font, font)
        if role in ("hero", "title") and font is None:
            fam = V.look.head
        if align not in ("center", "left", "right"):
            raise KvError("Text(align=%r): use center, left or right" % align)
        w = weight or (V.look.weight if role in ("hero", "title", "label") else V.look.body)
        if not weight and fam == V.look.mono:
            w = min(w, 700)     # most code fonts stop at 700
        if not weight and fam == V.look.hand:
            w = 400
        super().__init__(at, screen=screen, z=z, opacity=opacity, text=str(text), size=px, role=role,
                         color=_chk(color), weight=w,
                         family=fam or V.look.font, mono=fam == V.look.mono, hand=fam == V.look.hand, align=align,
                         width=width, halo=halo, accent=accent, counter=False, value=None, fmt="{}")
        _measure(self.s)


def _chk(c):
    _col(c)
    return c


class _Shape(Obj):
    kind = "shape"

    def _label(self, label, size, color, weight=None):
        if label is not None and label != "":
            V = _cur()
            t = Text(label, at=self.at, size=size, color=color, weight=weight, screen=self.s["screen"],
                     halo=False, z=self.s["z"])
            object.__setattr__(self, "label", self._attach(t))
        else:
            object.__setattr__(self, "label", None)


class Circle(_Shape):
    """A circle of radius r. label: text inside it (a Text object at .label)."""

    def __init__(self, r=None, at=(0, 0), fill="surface", stroke="line", width=4, label=None, size="label",
                 color="ink", screen=False, z=None, opacity=1.0):
        V = _cur()
        r = float(r or NODE_R[V.fmt])
        super().__init__(at, screen=screen, z=z, opacity=opacity, shape="circle", w=2 * r, h=2 * r,
                         fill=_chk(fill), stroke=_chk(stroke) if stroke else None, sw=float(width or 0), radius=None)
        self._label(label, size, color)


class Rect(_Shape):
    """A box w x h centred at `at`. radius: corner px (default the look's). label: text inside."""

    def __init__(self, w=240, h=140, at=(0, 0), fill="surface", stroke=None, width=4, radius=None, label=None,
                 size="label", color="ink", screen=False, z=None, opacity=1.0):
        super().__init__(at, screen=screen, z=z, opacity=opacity, shape="rect", w=float(w), h=float(h),
                         fill=_chk(fill) if fill else None, stroke=_chk(stroke) if stroke else None,
                         sw=float(width or 0) if stroke else 0.0, radius=radius)
        self._label(label, size, color)


class Pill(_Shape):
    """A rounded label chip sized to its text."""

    def __init__(self, text, at=(0, 0), fill="accent", color="bg", size="label", stroke=None, width=3, screen=False,
                 z=None, opacity=1.0):
        V = _cur()
        px, _ = _size(size)
        w = _text_w(_plain(str(text)), px, V.look.font, V.look.weight) + px * 1.3
        h = px * 1.75
        z = 2.5 if z is None else z     # chips sit on top of boxes and cells (a key dropped into a bucket)
        super().__init__(at, screen=screen, z=z, opacity=opacity, shape="rect", w=w, h=h, fill=_chk(fill),
                         stroke=_chk(stroke) if stroke else None, sw=float(width) if stroke else 0.0, radius=h / 2)
        self._label(text, size, color)


class Dot(_Shape):
    """A small filled circle: a token, a packet, a cursor. Drawn above everything else in the world."""
    kind = "dot"

    def __init__(self, at=(0, 0), r=16, color="accent", screen=False, z=None, opacity=1.0, glow=True):
        super().__init__(at, screen=screen, z=z, opacity=opacity, shape="circle", w=2.0 * r, h=2.0 * r,
                         fill=_chk(color), stroke=None, sw=0.0, radius=None, glow=glow)
        object.__setattr__(self, "label", None)


class Icon(Obj):
    """A line pictogram (see ICONS) in a size x size box."""
    kind = "icon"

    def __init__(self, name, at=(0, 0), size=140, color="ink", screen=False, z=None, opacity=1.0):
        if name not in ICONS:
            raise KvError("Icon(%r): unknown; icons are %s" % (name, ", ".join(sorted(ICONS))))
        super().__init__(at, screen=screen, z=z, opacity=opacity, name=name, w=float(size), h=float(size),
                         color=_chk(color))


class Image(Obj):
    """An uploaded image (path like assets/photo.png), w x h, cover-cropped."""
    kind = "img"

    def __init__(self, src, at=(0, 0), w=400, h=300, radius=None, screen=False, z=None, opacity=1.0):
        super().__init__(at, screen=screen, z=z, opacity=opacity, src=src, w=float(w), h=float(h), radius=radius)


class Html(Obj):
    """Escape hatch: your own HTML in a w x h box (no data-id, no scripts inside). css: extra CSS for the deck."""
    kind = "html"

    def __init__(self, markup, at=(0, 0), w=400, h=300, css="", screen=False, z=None, opacity=1.0):
        if "data-id" in markup or "<script" in markup.lower():
            raise KvError("Html: no data-id or <script> inside; kv gives the box its id")
        if css:
            _cur().css.append(css)
        super().__init__(at, screen=screen, z=z, opacity=opacity, markup=markup, w=float(w), h=float(h))


class Svg(Obj):
    """Escape hatch: SVG children (paths, shapes) drawn in a viewBox scaled to w x h."""
    kind = "svg"

    def __init__(self, markup, at=(0, 0), w=300, h=300, viewbox=None, screen=False, z=None, opacity=1.0):
        if "data-id" in markup or "<script" in markup.lower():
            raise KvError("Svg: no data-id or <script> inside")
        super().__init__(at, screen=screen, z=z, opacity=opacity, markup=markup, w=float(w), h=float(h),
                         viewbox=viewbox or "0 0 %g %g" % (w, h))


class Line(Obj):
    """A line from a to b (objects or points). Ends are clipped to the objects' outlines. bend: curve amount
    (-1..1, share of the length), head: arrowhead at b, dash: dashed."""
    kind = "line"

    def __init__(self, a, b, color="line", width=None, head=False, dash=False, bend=0.0, gap=0, screen=False,
                 z=None, opacity=1.0):
        for e in (a, b):
            if not isinstance(e, (Obj, _Coll)):
                _pt(e)
        V = _cur()
        super().__init__((0, 0), screen=screen, z=z, opacity=opacity, color=_chk(color),
                         sw=float(width or V.look.stroke), head=bool(head), dash=bool(dash), bend=float(bend),
                         gap=float(gap))
        object.__setattr__(self, "a", a)
        object.__setattr__(self, "b", b)

    def points(self, n=24):
        """World points along the line (from a to b), for travel()."""
        return _line_pts(self, None, n)

    def box(self):
        p = self.points(8)
        xs, ys = [q[0] for q in p], [q[1] for q in p]
        return (min(xs), min(ys), max(xs), max(ys))

    def _mv(self, x, y):
        # only point ends move (ends on objects follow their objects)
        dx, dy = x - self.s["x"], y - self.s["y"]
        for k in ("a", "b"):
            e = self.__dict__.get(k)
            if e is not None and not isinstance(e, (Obj, _Coll)):
                q = _pt(e)
                object.__setattr__(self, k, (q[0] + dx, q[1] + dy))
        self.s["x"], self.s["y"] = float(x), float(y)


def Arrow(a, b, **kw):
    """A Line with an arrowhead at b."""
    kw.setdefault("head", True)
    return Line(a, b, **kw)


class Path(Obj):
    """A polyline or smooth curve through world points. closed: back to the start; smooth: Catmull-Rom curve;
    fill: a colour to fill a closed path."""
    kind = "path"

    def __init__(self, points, color="line", width=None, closed=False, smooth=False, fill=None, dash=False,
                 head=False, screen=False, z=None, opacity=1.0):
        pts = [_pt(p) for p in points]
        if len(pts) < 2:
            raise KvError("Path needs at least 2 points")
        V = _cur()
        super().__init__((0, 0), screen=screen, z=z, opacity=opacity, pts=pts, color=_chk(color),
                         sw=float(width or V.look.stroke), closed=closed, smooth=smooth,
                         fill=_chk(fill) if fill else None, dash=dash, head=head)
        b = self.box()
        self.s["x"], self.s["y"] = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2

    def points(self, n=None):
        return list(self.s["pts"])

    def _mv(self, x, y):
        dx, dy = x - self.s["x"], y - self.s["y"]
        self.s["pts"] = [(p[0] + dx, p[1] + dy) for p in self.s["pts"]]
        self.s["x"], self.s["y"] = float(x), float(y)

    def _scale(self, f):
        cx, cy = self.s["x"], self.s["y"]
        self.s["pts"] = [(cx + (p[0] - cx) * f, cy + (p[1] - cy) * f) for p in self.s["pts"]]


class _Coll:
    """Several objects (a layout, a row, a Group)."""

    def __iter__(self):
        return iter(self.members)

    def __len__(self):
        return len(self.members)

    def __getitem__(self, i):
        return self.members[i]

    def box(self):
        bs = [o.box() for o in self.members if not isinstance(o, Line)] or [o.box() for o in self.members]
        if not bs:
            raise KvError("empty group has no box")
        return (min(b[0] for b in bs), min(b[1] for b in bs), max(b[2] for b in bs), max(b[3] for b in bs))

    @property
    def at(self):
        return _pt(self)

    def _moveto(self, x, y):
        cx, cy = self.at
        for r in _roots(self.members):
            r._moveto(*_add(_rat(r), (x - cx, y - cy)))


class _Set(_Coll):
    """A plain collection (what layouts, row/col/grid and T.remove return): verbs act on each object; the objects
    stay independent."""

    def __init__(self, *objs):
        self.members = _flat(objs)

    def add(self, *objs):
        self.members += _flat(objs)
        return self


class Group(_Coll):
    """Objects bound into one thing: it compiles to one element, so its parts can never drift apart. move, travel,
    swap, shake, scale, camera and layouts move the whole group (also when given one part); style, pulse, count,
    type and animate on a part change that part inside it. g.add(x) joins, g.remove(x) / ungroup(x) takes a part
    out (both continuous). g[i], len(g), iteration over the objects."""

    def __init__(self, *objs):
        V = _cur()
        object.__setattr__(self, "uid", V._uid())
        self.items, self.grp, self.g, self.spin = [], None, 1.0, 0
        V.groups.append(self)
        self._join(objs)
        b = self.box() if self.members else (0, 0, 0, 0)
        self.ox, self.oy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2

    def __repr__(self):
        return "<Group k%d of %d>" % (self.uid, len(self.items))

    def _join(self, objs):
        for o in _items(objs):
            r = _root(o)
            if r is self or r in self.items:
                continue
            if isinstance(r, Obj) and r.kind == "line" and any(isinstance(e, (Obj, _Coll)) and _root(e) is not self
                                                               for e in (r.a, r.b)):
                pass     # a line between outside objects follows them; it can still be a member (drawn on its own)
            sc = {x.s["screen"] for x in _flat([r], kids=True)} | {x.s["screen"] for x in self.members}
            if len(sc) > 1:
                raise KvError("Group: mixes screen=True objects with world objects; group one kind")
            r.grp = self
            self.items.append(r)

    @property
    def members(self):
        return _flat(self.items)

    @property
    def at(self):
        return (self.ox, self.oy)

    def add(self, *objs):
        """Join objects to the group (from the next beat; they glide into it)."""
        self._join(objs)
        return self

    def remove(self, *objs):
        """Take parts out of the group (they become separate objects; nothing jumps)."""
        ungroup(*objs)
        return self

    def _moveto(self, x, y):
        if self.grp is not None:
            self.grp._shift(x - self.ox, y - self.oy)
            return
        self._shift(x - self.ox, y - self.oy)

    def _mv(self, x, y):
        self._shift(x - self.ox, y - self.oy)

    def _shift(self, dx, dy):
        if self.grp is not None:
            return self.grp._shift(dx, dy)
        self._mvby(dx, dy)

    def _mvby(self, dx, dy):
        self.ox, self.oy = self.ox + dx, self.oy + dy
        for it in self.items:
            if isinstance(it, Group):
                it._mvby(dx, dy)
            else:
                it._mv(it.s["x"] + dx, it.s["y"] + dy)

    def _scale(self, f):
        for it in self.items:
            if isinstance(it, Group):
                c = (it.ox, it.oy)
                it._mvby(self.ox + (c[0] - self.ox) * f - c[0], self.oy + (c[1] - self.oy) * f - c[1])
                it._scale(f)
            else:
                c = (it.s["x"], it.s["y"])
                it._mv(self.ox + (c[0] - self.ox) * f, self.oy + (c[1] - self.oy) * f)
                it._scale(f)
        self.g *= f


def _items(objs):
    out = []
    for o in objs:
        if o is None:
            continue
        if isinstance(o, Group):
            out.append(o)
        elif isinstance(o, _Coll):
            out += _items(o.members)
        elif isinstance(o, (list, tuple)):
            out += _items(o)
        elif isinstance(o, Obj):
            out.append(o)
        else:
            raise KvError("expected objects, got %r" % (o,))
    return out


def _groups_in(x):
    if not isinstance(x, Group):
        return []
    out = [x]
    for it in x.items:
        out += _groups_in(it)
    return out


def _parent(o):
    if isinstance(o, Obj) and o.owner is not None:
        return o.owner
    return o.__dict__.get("grp")


def _root(o):
    """The outermost thing o belongs to (its owner's owner..., its group's group...), o itself when free."""
    while True:
        p = _parent(o)
        if p is None:
            return o
        o = p


def _roots(objs):
    out, seen = [], set()
    for o in objs:
        r = _root(o)
        if id(r) not in seen:
            seen.add(id(r))
            out.append(r)
    return out


def _rat(r):
    return r.at if isinstance(r, Group) else (r.s["x"], r.s["y"])


def _add(p, d):
    return (p[0] + d[0], p[1] + d[1])


def ungroup(*objs):
    """Take objects out of what holds them (a Group, or the shape a label belongs to): from the next beat they are
    separate objects that move on their own. Continuous: nothing jumps where they leave."""
    for o in _items(objs):
        if isinstance(o, Obj) and o.owner is not None:
            ow = o.owner
            ow.kids.remove(o)
            o.owner = None
            o.s["layer_of"] = None
        elif o.__dict__.get("grp") is not None:
            o.grp.items.remove(o)
            o.grp = None
        else:
            raise KvError("ungroup(%r): it is not in a group or on a shape" % (o,))


def _flat(objs, kids=False):
    out = []
    for o in objs:
        if o is None:
            continue
        if isinstance(o, _Coll):
            out += _flat(o.members, kids)
        elif isinstance(o, (list, tuple)):
            out += _flat(o, kids)
        elif isinstance(o, Obj):
            out.append(o)
            if kids:
                out += _flat(o.kids, kids)
        else:
            raise KvError("expected objects, got %r" % (o,))
    seen, res = set(), []
    for o in out:
        if o.uid not in seen:
            seen.add(o.uid)
            res.append(o)
    return res


def around(target, pad=16, stroke="accent", width=5, fill=None, radius=None):
    """A Rect drawn around an object, group or world box (x0, y0, x1, y1): a highlight frame. Hidden until shown."""
    b = target.box() if isinstance(target, (Obj, _Coll)) else target
    return Rect(b[2] - b[0] + 2 * pad, b[3] - b[1] + 2 * pad, at=((b[0] + b[2]) / 2, (b[1] + b[3]) / 2),
                fill=fill, stroke=stroke, width=width, radius=radius)


# ------------------------------------------------------------------ state geometry (works on snapshots)

def _box(s):
    if s["kind"] in ("line", "path") and "pts_c" in s:
        xs, ys = [p[0] for p in s["pts_c"]], [p[1] for p in s["pts_c"]]
        return (min(xs), min(ys), max(xs), max(ys))
    if s["kind"] == "path":
        xs, ys = [p[0] for p in s["pts"]], [p[1] for p in s["pts"]]
        return (min(xs), min(ys), max(xs), max(ys))
    w, h = s.get("w", 0), s.get("h", 0)
    return (s["x"] - w / 2, s["y"] - h / 2, s["x"] + w / 2, s["y"] + h / 2)


def _clip(s, toward, gap=0.0):
    """The point where a ray from the centre of state s toward `toward` leaves its outline (plus gap)."""
    x, y = s["x"], s["y"]
    dx, dy = toward[0] - x, toward[1] - y
    d = math.hypot(dx, dy) or 1.0
    ux, uy = dx / d, dy / d
    k = s["kind"]
    if k in ("shape", "dot") and s.get("shape") == "circle":
        t = s["w"] / 2
    elif k == "icon":
        t = s["w"] * 0.45
    elif k in ("shape", "text", "img", "html", "svg", "dot"):
        hw, hh = s["w"] / 2 + (6 if k == "text" else 0), s["h"] / 2 + (4 if k == "text" else 0)
        tx = hw / abs(ux) if abs(ux) > 1e-9 else 1e9
        ty = hh / abs(uy) if abs(uy) > 1e-9 else 1e9
        t = min(tx, ty)
        r = s.get("radius") or 0
        if k == "shape" and r >= min(hw, hh) - 1:   # pill ends
            t = min(t, _pill_t(hw, hh, ux, uy))
    else:
        t = 0.0
    t = min(t + gap, d * 0.49)
    return (x + ux * t, y + uy * t)


def _pill_t(hw, hh, ux, uy):
    r = min(hw, hh)
    lo, hi = 0.0, math.hypot(hw, hh)
    for _ in range(30):
        m = (lo + hi) / 2
        px, py = abs(ux * m), abs(uy * m)
        if hw >= hh:
            inside = (px <= hw - r and py <= hh) or math.hypot(max(0, px - (hw - r)), py) <= r
        else:
            inside = (py <= hh - r and px <= hw) or math.hypot(px, max(0, py - (hh - r))) <= r
        lo, hi = (m, hi) if inside else (lo, m)
    return lo


def _end(e, snaps):
    """Endpoint state (a dict with x, y and an outline) or a bare point."""
    if isinstance(e, _Coll):
        return dict(kind="pt", x=e.at[0], y=e.at[1])
    if isinstance(e, Obj):
        return snaps[e.uid] if snaps is not None else e.s
    x, y = _pt(e)
    return dict(kind="pt", x=x, y=y)


def _line_geo(line, snaps):
    """(start, control or None, end) of a Line in world coordinates, clipped to its ends' outlines."""
    s = snaps[line.uid] if snaps is not None else line.s
    A, B = _end(line.a, snaps), _end(line.b, snaps)
    pa, pb = (A["x"], A["y"]), (B["x"], B["y"])
    ctrl = None
    if s["bend"]:
        mx, my = (pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2
        dx, dy = pb[0] - pa[0], pb[1] - pa[1]
        ctrl = (mx - dy * s["bend"], my + dx * s["bend"])
    a = _clip(A, ctrl or pb, s["gap"]) if A["kind"] != "pt" else pa
    b = _clip(B, ctrl or pa, s["gap"]) if B["kind"] != "pt" else pb
    return a, ctrl, b


def _line_pts(line, snaps, n=24):
    a, c, b = _line_geo(line, snaps)
    if not c:
        return [a, b]
    out = []
    for i in range(n + 1):
        t = i / n
        out.append(((1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0],
                    (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]))
    return out


# ================================================================== layouts

class _Layout(_Set):
    def __init__(self):
        _Set.__init__(self)
        self.nodes = {}
        self.edges = {}

    def __getitem__(self, k):
        if isinstance(k, int) and k not in self.nodes and str(k) in self.nodes:
            k = str(k)
        if k not in self.nodes:
            if isinstance(k, int) and not self.nodes:
                return self.members[k]
            raise KvError("%s has no node %r; nodes are %s" % (self.__class__.__name__, k, ", ".join(map(repr, list(self.nodes)[:20]))))
        return self.nodes[k]

    def edge(self, a, b):
        """The Line between nodes a and b."""
        a, b = self._key(a), self._key(b)
        e = self.edges.get((a, b)) or self.edges.get((b, a))
        if e is None:
            raise KvError("no edge %r-%r; edges are %s" % (a, b, ", ".join("%s-%s" % k for k in list(self.edges)[:20])))
        return e

    def _key(self, k):
        return str(k) if str(k) in self.nodes else k

    def path(self, *keys):
        """World points through the centres of these nodes, in order: for travel()."""
        if len(keys) == 1 and isinstance(keys[0], (list, tuple)):
            keys = keys[0]
        return [self[k].at for k in keys]


def _node_factory(node, V):
    if node is None:
        return lambda k: Circle(label=str(k))
    return node


class Tree(_Layout):
    """A tidy tree. T[key] node, T.edge(a, b) line, T.path(*keys) points, T.add(key, parent), T.remove(key)."""

    def __init__(self, spec, node=None, at=(0, 0), gap=None, level=None, binary=None, edge=None, root=None):
        _Layout.__init__(self)
        V = _cur()
        self.at0 = _pt(at)
        self.gap = gap or {"short": 150, "long": 170, "square": 150}[V.fmt]
        self.level = level or {"short": 250, "long": 175, "square": 200}[V.fmt]
        self.auto_level = level is None    # then the level gap stretches so the tree has the frame's shape
        self.make = _node_factory(node, V)
        self.edge_make = edge or (lambda a, b: Line(a, b))
        self.kids_of = {}
        spec = {str(k): [None if c is None else str(c) for c in v] for k, v in spec.items()}
        children = {c for v in spec.values() for c in v if c is not None}
        roots = [k for k in spec if k not in children]
        self.root = str(root) if root is not None else (roots[0] if roots else None)
        if self.root is None:
            raise KvError("tree: could not find the root (a key that is nobody's child)")
        self.binary = binary if binary is not None else all(len(v) <= 2 for v in spec.values()) and any(
            len(v) == 2 or None in v for v in spec.values())
        order = [self.root]
        i = 0
        while i < len(order):
            k = order[i]
            i += 1
            for c in spec.get(k, []):
                if c is not None:
                    order.append(c)
        for k in order:
            self.kids_of[k] = list(spec.get(k, []))
            if self.binary:
                while len(self.kids_of[k]) < 2:
                    self.kids_of[k].append(None)
        for k in order:
            self.nodes[k] = self.make(k)
        for k in order:
            for c in self.kids_of[k]:
                if c is not None:
                    self.edges[(k, c)] = self.edge_make(self.nodes[k], self.nodes[c])
        self._members()
        self._layout()

    def _members(self):
        out = []
        for k in self._bfs():
            p = self.parent(k)
            if p is not None:
                out.append(self.edges[(p, k)])
            out.append(self.nodes[k])
        self.members = out

    def _bfs(self):
        order, i = [self.root], 0
        while i < len(order):
            for c in self.kids_of.get(order[i], []):
                if c is not None:
                    order.append(c)
            i += 1
        return order

    def parent(self, k):
        k = self._key(k)
        for p, cs in self.kids_of.items():
            if k in cs:
                return p
        return None

    def depth(self, k):
        d, k = 0, self._key(k)
        while self.parent(k) is not None:
            k = self.parent(k)
            d += 1
        return d

    def _layout(self):
        pos = {}
        if self.binary:
            seq = []

            def ino(k):
                if k is None:
                    return
                cs = self.kids_of.get(k, [None, None])
                ino(cs[0])
                seq.append(k)
                ino(cs[1])
            ino(self.root)
            for i, k in enumerate(seq):
                pos[k] = i
        else:
            nxt = [0]

            def place(k):
                cs = [c for c in self.kids_of.get(k, []) if c is not None]
                if not cs:
                    pos[k] = nxt[0]
                    nxt[0] += 1
                else:
                    for c in cs:
                        place(c)
                    pos[k] = (pos[cs[0]] + pos[cs[-1]]) / 2
            place(self.root)
        lo, hi = min(pos.values()), max(pos.values())
        depths = {k: self.depth(k) for k in pos}
        md = max(depths.values())
        if self.auto_level and md > 0:
            V = _cur()
            want = (hi - lo) * self.gap * (V.region_h / V.region_w) * 0.85 / md
            self.level = min(max(want, self.gap * 1.1), self.gap * 3.4)
        for k, p in pos.items():
            x = self.at0[0] + (p - (lo + hi) / 2) * self.gap
            y = self.at0[1] + (depths[k] - md / 2) * self.level
            self.nodes[k]._moveto(x, y)

    def add(self, key, parent, side=None):
        """Add a node under parent (side "left"/"right" in a binary tree). Re-lays out: other nodes move on the next
        beat. Returns the new node (hidden: show it, and draw T.edge(parent, key))."""
        key, parent = str(key), self._key(parent)
        if parent not in self.nodes:
            raise KvError("tree.add: no parent %r" % parent)
        if key in self.nodes:
            raise KvError("tree.add: %r is already in the tree" % key)
        cs = self.kids_of.setdefault(parent, [None, None] if self.binary else [])
        if self.binary:
            i = {"left": 0, "right": 1}.get(side)
            if i is None:
                i = 0 if cs[0] is None else 1
            if cs[i] is not None:
                raise KvError("tree.add: %r already has a %s child" % (parent, ("left", "right")[i]))
            cs[i] = key
            self.kids_of[key] = [None, None]
        else:
            cs.append(key)
            self.kids_of[key] = []
        n = self.make(key)
        n._moveto(*self.nodes[parent].at)
        self.nodes[key] = n
        self.edges[(parent, key)] = self.edge_make(self.nodes[parent], n)
        self._members()
        self._layout()
        return n

    def remove(self, key):
        """Remove a leaf (hide it and its edge yourself in the beat); re-lays out the rest."""
        key = self._key(key)
        if any(c is not None for c in self.kids_of.get(key, [])):
            raise KvError("tree.remove: %r has children; only leaves can be removed" % key)
        p = self.parent(key)
        if p is None:
            raise KvError("tree.remove: cannot remove the root")
        cs = self.kids_of[p]
        cs[cs.index(key)] = None if self.binary else cs.pop(cs.index(key))
        if not self.binary:
            pass
        self.kids_of.pop(key, None)
        node = self.nodes.pop(key)
        e = self.edges.pop((p, key))
        self._members()
        self._layout()
        return _Set(node, e)


def tree(spec, node=None, at=(0, 0), gap=None, level=None, binary=None, edge=None, root=None):
    """A tree from {parent: [children]} (None marks an empty slot in a binary tree). Hidden until shown."""
    return Tree(spec, node, at, gap, level, binary, edge, root)


class Graph(_Layout):
    def __init__(self, nodes, edges, layout="layered", node=None, at=(0, 0), gap=None, directed=False,
                 labels=None, edge=None, direction=None):
        _Layout.__init__(self)
        V = _cur()
        self.make = _node_factory(node, V)
        keys = [str(k) for k in nodes]
        for k in keys:
            self.nodes[k] = self.make(k)
        E = []
        for e in edges:
            a, b = str(e[0]), str(e[1])
            if a not in self.nodes or b not in self.nodes:
                raise KvError("graph edge %r-%r: unknown node" % (a, b))
            E.append((a, b, e[2] if len(e) > 2 else None))
        self.labels = {}
        gap = gap or {"short": 260, "long": 300, "square": 260}[V.fmt]
        at = _pt(at)
        pos = {}
        if isinstance(layout, dict):
            pos = {str(k): _pt(v) for k, v in layout.items()}
            missing = [k for k in keys if k not in pos]
            if missing:
                raise KvError("graph: no position for %s" % missing)
        elif layout == "circle":
            R = gap * len(keys) / (2 * math.pi) if len(keys) > 2 else gap / 2
            for i, k in enumerate(keys):
                a = -math.pi / 2 + 2 * math.pi * i / len(keys)
                pos[k] = (at[0] + R * math.cos(a), at[1] + R * math.sin(a))
        elif layout == "grid":
            cols = max(1, int(math.ceil(math.sqrt(len(keys)))))
            for i, k in enumerate(keys):
                pos[k] = (at[0] + (i % cols - (cols - 1) / 2) * gap, at[1] + (i // cols - (len(keys) - 1) // cols / 2) * gap)
        elif layout == "layered":
            layer = {k: 0 for k in keys}
            for _ in range(len(keys)):
                for a, b, _l in E:
                    if layer[b] < layer[a] + 1:
                        layer[b] = layer[a] + 1
            L = max(layer.values()) if layer else 0
            byl = [[k for k in keys if layer[k] == i] for i in range(L + 1)]
            for i in range(1, L + 1):   # order by the barycentre of the parents
                prev = byl[i - 1]
                byl[i].sort(key=lambda k: sum(prev.index(a) for a, b, _l in E if b == k and a in prev) /
                            max(1, sum(1 for a, b, _l in E if b == k and a in prev)))
            down = (direction or ("down" if V.fmt == "short" else "right")) == "down"
            for i, ks in enumerate(byl):
                for j, k in enumerate(ks):
                    u, w = (i - L / 2) * gap, (j - (len(ks) - 1) / 2) * gap * 0.8
                    pos[k] = (at[0] + w, at[1] + u) if down else (at[0] + u, at[1] + w)
        else:
            raise KvError("graph(layout=%r): use layered, circle, grid or a dict {node: (x, y)}" % (layout,))
        for k in keys:
            self.nodes[k]._moveto(*pos[k])
        for a, b, lab in E:
            ln = (edge or (lambda p, q: Line(p, q, head=directed)))(self.nodes[a], self.nodes[b])
            self.edges[(a, b)] = ln
            if lab is not None:
                t = Text(str(lab), size="label", color="ink", halo=True)
                t._edge = ln
                self.labels[(a, b)] = t
        self._place_labels()
        self.members = list(self.edges.values()) + list(self.nodes.values()) + list(self.labels.values())

    def _place_labels(self):
        for (a, b), t in self.labels.items():
            p = _line_pts(self.edges[(a, b)], None, 8)
            m = p[len(p) // 2] if len(p) > 2 else ((p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2)
            t._moveto(*m)

    def label(self, a, b):
        """The weight/label Text of edge a-b."""
        return self.labels.get((str(a), str(b))) or self.labels[(str(b), str(a))]

    def place(self, positions):
        """Move nodes to new world positions {key: (x, y)} (a re-layout); labels follow."""
        for k, p in positions.items():
            self[k]._moveto(*_pt(p))
        self._place_labels()


def graph(nodes, edges, layout="layered", node=None, at=(0, 0), gap=None, directed=False, edge=None, direction=None):
    """A graph. nodes: keys; edges: (a, b) or (a, b, label). layout: layered | circle | grid | {key: (x, y)}."""
    return Graph(nodes, edges, layout, node, at, gap, directed, None, edge, direction)


def _arrange(objs, positions):
    for o, p in zip(objs, positions):
        o._moveto(*p)


def _wh(o):
    b = o.box()
    return b[2] - b[0], b[3] - b[1]


def row(*objs, gap=40, at=(0, 0)):
    """Place objects left to right, centred on `at`. Call again to re-arrange (they move on the next beat)."""
    objs = [o for o in (objs[0] if len(objs) == 1 and isinstance(objs[0], (list, tuple, _Coll)) else objs)]
    at = _pt(at)
    ws = [_wh(o)[0] for o in objs]
    x = at[0] - (sum(ws) + gap * (len(objs) - 1)) / 2
    for o, w in zip(objs, ws):
        o._moveto(x + w / 2, at[1])
        x += w + gap
    return _Set(*objs)


def col(*objs, gap=30, at=(0, 0)):
    """Place objects top to bottom, centred on `at`."""
    objs = [o for o in (objs[0] if len(objs) == 1 and isinstance(objs[0], (list, tuple, _Coll)) else objs)]
    at = _pt(at)
    hs = [_wh(o)[1] for o in objs]
    y = at[1] - (sum(hs) + gap * (len(objs) - 1)) / 2
    for o, h in zip(objs, hs):
        o._moveto(at[0], y + h / 2)
        y += h + gap
    return _Set(*objs)


def grid(objs, cols=3, gap=30, at=(0, 0)):
    """Place objects in a grid of `cols` columns (cells sized to the largest object)."""
    objs = list(objs)
    at = _pt(at)
    cw = max(_wh(o)[0] for o in objs) + gap
    ch = max(_wh(o)[1] for o in objs) + gap
    rows = (len(objs) + cols - 1) // cols
    for i, o in enumerate(objs):
        o._moveto(at[0] + (i % cols - (min(cols, len(objs)) - 1) / 2) * cw, at[1] + (i // cols - (rows - 1) / 2) * ch)
    return _Set(*objs)


class Array(_Layout):
    """Cells in a row with index labels. A[i] cell (its value is A[i].label), A.idx[i] index text, A.slot(i) point."""

    def __init__(self, values, at=(0, 0), cell=None, index=True, fill="surface", stroke="line", color="ink",
                 size="label", gap=0, vertical=False, tall=None):
        _Layout.__init__(self)
        V = _cur()
        self.cell = cell or {"short": 120, "long": 130, "square": 120}[V.fmt]
        self.tall = tall or self.cell     # the cell's size across the row (height of a row, width of a column)
        self.gap, self.vertical, self.at0 = gap, vertical, _pt(at)
        self.cells, self.idx = [], []
        for i, v in enumerate(values):
            c = Rect(self.tall if vertical else self.cell, self.cell if vertical else self.tall, fill=fill, stroke=stroke, width=4, radius=min(V.look.radius, self.cell * 0.18),
                     label=str(v), size=size, color=color)
            c.s["_arr"] = True
            self.cells.append(c)
            self.nodes[i] = c
            if index:
                self.idx.append(Text(str(i), size="small", color="muted"))
        self.values = list(values)
        self._layout()
        self.members = self.cells + self.idx

    def slot(self, i):
        """World centre of slot i (also for i = len, one past the end)."""
        step = self.cell + self.gap
        n = len(self.cells)
        off = (i - (n - 1) / 2) * step
        return (self.at0[0], self.at0[1] + off) if self.vertical else (self.at0[0] + off, self.at0[1])

    def _layout(self):
        for i, c in enumerate(self.cells):
            c._moveto(*self.slot(i))
        for i, t in enumerate(self.idx):
            x, y = self.slot(i)
            if self.vertical:
                t._moveto(x - self.tall * 0.5 - 50, y)
            else:
                t._moveto(x, y + self.tall * 0.5 + 44)

    def __getitem__(self, i):
        return self.cells[i]


def array(values, at=(0, 0), cell=None, index=True, fill="surface", stroke="line", color="ink", size="label", gap=0,
          vertical=False, tall=None):
    """An array of cells with indices underneath. tall: the cells' size across the row (default: square)."""
    return Array(values, at, cell, index, fill, stroke, color, size, gap, vertical, tall)


class Bars(_Layout):
    def __init__(self, values, labels=None, at=(0, 0), w=None, h=None, top=None, color="accent", gap=None,
                 values_on=True):
        _Layout.__init__(self)
        V = _cur()
        n = len(values)
        self.W = w or (V.region_w * 0.9)
        self.H = h or (V.region_h * (0.5 if V.fmt == "short" else 0.62))
        self.top = top or max(values) or 1
        self.at0 = _pt(at)
        self.gap = gap if gap is not None else self.W / n * 0.25
        self.bw = (self.W - self.gap * (n - 1)) / n
        self.base = self.at0[1] + self.H / 2
        self.bars, self.vals, self.names = [], [], []
        for i, v in enumerate(values):
            x = self.at0[0] - self.W / 2 + self.bw / 2 + i * (self.bw + self.gap)
            hh = max(2.0, v / self.top * self.H)
            b = Rect(self.bw, hh, at=(x, self.base - hh / 2), fill=color, radius=min(V.look.radius, self.bw * 0.2))
            b.s["_bar"] = True
            self.bars.append(b)
            self.nodes[i] = b
            if values_on:
                t = Text(str(v), at=(x, self.base - hh - 40), size="label", color="ink", halo=V.look.halo)
                self.vals.append(b._attach(t))
            if labels:
                self.names.append(Text(str(labels[i]), at=(x, self.base + 44), size="small", color="muted"))
        self.values = list(values)
        self.members = self.bars + self.vals + self.names

    def set(self, i, value):
        """Change bar i's value: it grows or shrinks from the baseline on the next beat (its number changes too)."""
        b = self.bars[i]
        hh = max(2.0, value / self.top * self.H)
        b.s["h"] = hh
        b._moveto(b.s["x"], self.base - hh / 2)
        self.values[i] = value
        if self.vals:
            t = self.vals[i]
            t.s["text"] = str(value)
            _measure(t.s)
            t._moveto(b.s["x"], self.base - hh - 40)
        return b

    def __getitem__(self, i):
        return self.bars[i]


def bars(values, labels=None, at=(0, 0), w=None, h=None, top=None, color="accent", gap=None, values_on=True):
    """A bar chart: B[i] bar (Rect from a shared baseline), B.vals[i] number, B.names[i] label, B.set(i, v)."""
    return Bars(values, labels, at, w, h, top, color, gap, values_on)


class Plot(_Layout):
    def __init__(self, fn=None, x=(0, 10), y=(0, 10), at=(0, 0), w=None, h=None, color="accent", axes=True,
                 samples=48, xlabel=None, ylabel=None, points=None):
        _Layout.__init__(self)
        V = _cur()
        self.x, self.y = x, y
        self.W = w or V.region_w * 0.85
        self.H = h or V.region_h * (0.45 if V.fmt == "short" else 0.7)
        self.at0 = _pt(at)
        self.axes = []
        self.curves = []
        if axes:
            o, xe, ye = self.pt(x[0], y[0]), self.pt(x[1], y[0]), self.pt(x[0], y[1])
            self.axes = [Line((o[0] - 8, o[1]), (xe[0] + 30, xe[1]), color="muted", width=4, head=True),
                         Line((o[0], o[1] + 8), (ye[0], ye[1] - 30), color="muted", width=4, head=True)]
            if xlabel:
                self.axes.append(Text(xlabel, at=(xe[0], xe[1] + 56), size="small", color="muted"))
            if ylabel:
                self.axes.append(Text(ylabel, at=(ye[0], ye[1] - 70), size="small", color="muted"))
        if fn is not None or points is not None:
            self.curve(fn, color=color, samples=samples, points=points)
        self.members = self.axes + self.curves

    def pt(self, x, y):
        """World point of data coordinates (x, y)."""
        fx = (x - self.x[0]) / ((self.x[1] - self.x[0]) or 1)
        fy = (y - self.y[0]) / ((self.y[1] - self.y[0]) or 1)
        return (self.at0[0] - self.W / 2 + fx * self.W, self.at0[1] + self.H / 2 - fy * self.H)

    def curve(self, fn=None, color="accent", samples=48, points=None, width=None):
        """Add a curve (a function of x, or data points [(x, y)]): a Path, hidden until shown (draws on)."""
        if points is None:
            xs = [self.x[0] + (self.x[1] - self.x[0]) * i / samples for i in range(samples + 1)]
            points = [(x, fn(x)) for x in xs]
        p = Path([self.pt(a, b) for a, b in points], color=color, width=width or _cur().look.stroke + 2, smooth=True)
        self.curves.append(p)
        self.members.append(p)
        return p

    def dot(self, x, y, color="accent", r=14):
        """A Dot at data coordinates."""
        return Dot(self.pt(x, y), r=r, color=color)


def plot(fn=None, x=(0, 10), y=(0, 10), at=(0, 0), w=None, h=None, color="accent", axes=True, samples=48,
         xlabel=None, ylabel=None, points=None):
    """Axes plus a curve of fn(x) or points. P.pt(x, y) maps data to world; P.curve(...) adds curves; P.dot(x, y)."""
    return Plot(fn, x, y, at, w, h, color, axes, samples, xlabel, ylabel, points)


_KW = set(("def return if else elif for while in not and or class import from as with try except finally raise "
           "lambda yield None True False const let var function new this async await break continue switch case "
           "null true false struct fn pub mut impl int void public private static").split())


class Code(_Layout):
    def __init__(self, src, at=(0, 0), size="label", color="ink", lang=True, number=False):
        _Layout.__init__(self)
        V = _cur()
        lines = src.split("\n") if isinstance(src, str) else list(src)
        px, _ = _size(size)
        self.px, self.lh = px, px * 1.5
        self.at0 = _pt(at)
        self.src = lines
        width = max(len(l) for l in lines) * 0.6 * px
        self.left = self.at0[0] - width / 2
        self.lines = []
        top = self.at0[1] - len(lines) * self.lh / 2
        for i, l in enumerate(lines):
            t = Text(l if l.strip() else " ", size=px, color=color, font="mono", align="left")
            t.s["code"] = bool(lang)
            t.s["lh"] = 1.5
            _measure(t.s)
            t._moveto(self.left + t.s["w"] / 2, top + (i + 0.5) * self.lh)
            self.lines.append(t)
        self.width = width
        self.bar = Rect(width + px * 1.2, self.lh, at=(self.at0[0], top + self.lh / 2), fill=mix("accent", "bg", 0.78)
                        if _rgb(V.look.roles["accent"]) else "surface", radius=px * 0.25, z=-1)
        self.members = list(self.lines)

    def line(self, i):
        """Line i (1-based) as a Text object."""
        if not 1 <= i <= len(self.lines):
            raise KvError("code.line(%d): lines are 1..%d" % (i, len(self.lines)))
        return self.lines[i - 1]

    def __getitem__(self, i):
        return self.line(i)

    def token(self, i, text, nth=0):
        """World box (x0, y0, x1, y1) of the nth occurrence of `text` on line i: for around(), camera(fit=) or move."""
        l = self.src[i - 1]
        k = -1
        for _ in range(nth + 1):
            k = l.find(text, k + 1)
            if k < 0:
                raise KvError("code.token: %r not on line %d (%r)" % (text, i, l))
        t = self.lines[i - 1]
        x0 = t.s["x"] - t.s["w"] / 2 + k * 0.6 * self.px
        return (x0, t.s["y"] - self.lh / 2, x0 + len(text) * 0.6 * self.px, t.s["y"] + self.lh / 2)

    def mark(self, i, j=None):
        """Actions that put the highlight bar (self.bar) behind lines i..j (shows it the first time)."""
        j = j or i
        a, b = self.lines[i - 1].s["y"] - self.lh / 2, self.lines[j - 1].s["y"] + self.lh / 2
        if not self.bar.s["visible"]:
            self.bar.s["h"] = b - a
            self.bar._moveto(self.bar.s["x"], (a + b) / 2)
            return show(self.bar, how="grow")
        return _Act("move", [self.bar], dict(to=(self.bar.s["x"], (a + b) / 2), h=b - a))


def code(src, at=(0, 0), size="label", color="ink", lang=True):
    """A code listing (mono). C.line(i) / C[i] (1-based) Text, C.token(i, "x") box, C.mark(i, j) highlight action."""
    return Code(src, at, size, color, lang)


class Stack(_Layout):
    def __init__(self, at=(0, 0), w=300, h=90, gap=12, up=True, fill="surface", stroke="line", size="label"):
        _Layout.__init__(self)
        self.at0, self.w, self.h, self.gap, self.up = _pt(at), w, h, gap, up
        self.fill, self.stroke, self.size_ = fill, stroke, size
        self.items = []

    def slot(self, i):
        d = -1 if self.up else 1
        return (self.at0[0], self.at0[1] + d * i * (self.h + self.gap))

    def push(self, label):
        """A new box on top (hidden: show it). Returns the box."""
        b = Rect(self.w, self.h, at=self.slot(len(self.items)), fill=self.fill, stroke=self.stroke, label=str(label),
                 size=self.size_)
        self.items.append(b)
        self.members.append(b)
        return b

    def pop(self):
        """Remove and return the top box (hide it yourself)."""
        if not self.items:
            raise KvError("stack.pop: the stack is empty")
        return self.items.pop()


def stack(at=(0, 0), w=300, h=90, gap=12, up=True, fill="surface", stroke="line", size="label"):
    """A stack of labelled boxes: S.push(label) -> box (hidden), S.pop() -> box, S.items."""
    return Stack(at, w, h, gap, up, fill, stroke, size)


# ================================================================== verbs (actions)

class _Act:
    def __init__(self, verb, objs, opts):
        self.verb, self.objs, self.o = verb, objs, opts

    def __repr__(self):
        return "<%s %s>" % (self.verb, self.objs)


def _delay(at):
    try:
        at = float(at or 0)
    except (TypeError, ValueError):
        raise KvError("at= must be seconds (a number), got %r" % (at,))
    if at < 0:
        raise KvError("at= must be >= 0 seconds")
    return at


HOWS = ("auto", "pop", "rise", "grow", "fade", "draw", "type", "write")


def show(*objs, how="auto", frm=None, at=0, stagger=None, sfx=None):
    """Make objects appear. how: auto|pop|rise|grow|fade|draw|type|write. frm: an object they emerge from.
    stagger: seconds between consecutive objects (default 0.07 for several)."""
    if how not in HOWS:
        raise KvError("show(how=%r): use %s" % (how, ", ".join(HOWS)))
    return _Act("show", _flat(objs), dict(how=how, frm=frm, at=_delay(at), stagger=stagger, sfx=sfx))


def hide(*objs, to=None, how="fade", at=0, stagger=0):
    """Make objects leave. how: fade|shrink|drop|erase (lines). to: an object they shrink into."""
    if how not in ("fade", "shrink", "drop", "erase"):
        raise KvError("hide(how=%r): use fade, shrink, drop or erase" % how)
    return _Act("hide", _flat(objs), dict(to=to, how=how, at=_delay(at), stagger=stagger))


def move(obj, to=None, by=None, scale=None, at=0):
    """Move an object or group to a point/object (its centre), by (dx, dy), and/or scale it."""
    if to is None and by is None and scale is None:
        raise KvError("move: give to=, by= or scale=")
    return _Act("move", [obj], dict(to=to, by=by, scale=scale, at=_delay(at)))


_STYLE = ("fill", "stroke", "color", "width", "opacity", "size", "text", "label", "r", "w", "h", "radius", "weight", "dash")


def style(*objs, **props):
    """Change look or text: fill, stroke, color, width, opacity, size, text, label (a shape's label text), r, w, h,
    radius, weight. A changed text fades out and the new one fades in (no overlay).
    On lines and paths, sweep=True (or "start"; "end" runs from the far end) makes a new color/width travel along the
    line during the hold (a coloured stroke draws over it, `at` s in, over dur= s with ease=, as in draw()); from the
    next beat the line simply has the new look."""
    bad = [k for k in props if k not in _STYLE + ("at", "sweep", "dur", "ease")]
    if bad:
        raise KvError("style(%s): unknown; use %s" % (", ".join(bad), ", ".join(_STYLE)))
    at = _delay(props.pop("at", 0))
    sweep = props.pop("sweep", None)
    dur, ease = _dur("style", props.pop("dur", None)), _tease("style", props.pop("ease", None))
    if sweep not in (None, False, True, "start", "end"):
        raise KvError("style(sweep=%r): use True, \"start\" or \"end\"" % (sweep,))
    if sweep:
        objs = _flat(objs)
        for x in objs:
            if not isinstance(x, (Line, Path)):
                raise KvError("style(sweep=...): only lines and paths sweep; %r is not one" % (x,))
        if any(k not in ("color", "width") for k in props):
            raise KvError("style(sweep=...): a sweep changes color= and width= only")
        return _Act("sweep", objs, dict(props=props, at=at, end=sweep == "end", dur=dur or 0.9, ease=ease or "inout"))
    if dur is not None or ease is not None:
        raise KvError("style(dur=, ease=): only with sweep=")
    return _Act("style", _flat(objs), dict(props=props, at=at))


def focus(*objs, dim=0.22):
    """Dim everything else on screen (world objects) to `dim` opacity until undim() or the next focus()."""
    return _Act("focus", _flat(objs, kids=True), dict(dim=dim))


def undim():
    """End focus(): everything returns to full opacity."""
    return _Act("undim", [], {})


_TEASES = ("inout", "out", "in", "linear")


def _tease(verb, ease):
    if ease is not None and ease not in _TEASES:
        raise KvError("%s(ease=%r): use inout, out, in or linear" % (verb, ease))
    return ease


def _dur(verb, dur):
    if dur is None:
        return None
    try:
        dur = float(dur)
    except (TypeError, ValueError):
        raise KvError("%s(dur=%r): seconds, a number" % (verb, dur))
    if not 0.05 <= dur <= 30:
        raise KvError("%s(dur=%r): use 0.05..30 seconds" % (verb, dur))
    return dur


def draw(*lines, at=0, stagger=None, dur=None, ease=None):
    """Draw lines/paths on (stroke grows from start to end). Shows them if hidden. Without dur/ease the stroke draws
    with the morph into the beat; with dur= (seconds) and/or ease= (inout|out|in|linear) it draws during the hold,
    `at` s in, over exactly `dur` s with that ease (the same curves as travel). To draw a line under a moving dot, use
    travel(dot, along, draw=line)."""
    return _Act("draw", _flat(lines), dict(at=_delay(at), stagger=stagger, dur=_dur("draw", dur),
                                            ease=_tease("draw", ease)))


def erase(*lines, at=0, dur=None, ease=None):
    """Undraw lines/paths (the stroke retracts toward its start); they stay hidden-in-place until drawn again.
    dur=/ease= time it during the hold, as in draw()."""
    return _Act("erase", _flat(lines), dict(at=_delay(at), dur=_dur("erase", dur), ease=_tease("erase", ease)))


def travel(obj, along, dur=None, at=0, ease="inout", sfx=None, draw=None):
    """Move obj along a route during the beat's hold: a list of points/objects, a Line/Path, or T.path(...).
    It ends at the last point and stays there. ease: inout|out|in|linear.
    draw=line (or a list of lines, or True for the Line/Path given as `along`): those lines draw on behind the
    object, their tip on it at every frame (same start, duration and ease)."""
    if ease not in _TEASES:
        raise KvError("travel(ease=%r): use inout, out, in or linear" % ease)
    if draw is True:
        if not isinstance(along, (Line, Path)):
            raise KvError("travel(draw=True): only when along= is a Line or Path; else pass the lines: draw=line")
        draw = [along]
    lines = _flat([draw]) if draw not in (None, False) else []
    for x in lines:
        if not isinstance(x, (Line, Path)):
            raise KvError("travel(draw=%r): only lines and paths draw" % (x,))
    return _Act("travel", [obj], dict(along=along, dur=_dur("travel", dur), at=_delay(at), ease=ease, sfx=sfx,
                                      draw=lines))


def flow(*lines, n=3, speed=1.0, color=None, on=True, reverse=False):
    """Dots stream along lines/paths during holds, from this beat on, until flow(..., on=False) or the line hides."""
    return _Act("flow", _flat(lines), dict(n=n, speed=speed, color=color, on=on, reverse=reverse))


def pulse(*objs, loop=False, color=None, at=0):
    """Rings ripple out from objects during this beat, `at` s into the hold (loop=True: on every beat until
    pulse(..., loop=False))."""
    return _Act("pulse", _flat(objs), dict(loop=loop, color=color, at=_delay(at)))


def count(obj, to, frm=None, dur=None, at=0, fmt="{}"):
    """A Text counts from frm (its current number) to `to` during the hold. fmt: e.g. "{}%", "${}", "{} steps"."""
    if not isinstance(obj, Text):
        raise KvError("count: needs a Text object (e.g. n = Text(\"0\", size=\"hero\"))")
    if "{}" not in fmt:
        raise KvError("count(fmt=%r): fmt needs {} where the number goes" % fmt)
    return _Act("count", [obj], dict(to=int(to), frm=frm, dur=dur, at=_delay(at), fmt=fmt))


def _type_verb(obj, text=None, at=0, cps=None):
    """Type a Text on, character by character (shows it; text= replaces its text first). cps: characters/s."""
    if not isinstance(obj, Text):
        raise KvError("type: needs a Text object")
    return _Act("type", [obj], dict(text=text, at=_delay(at), cps=cps))


def write(obj, at=0, dur=None):
    """Handwrite a Text on (a pen-edge wipe, left to right). One line; looks best with font="hand"."""
    if not isinstance(obj, Text):
        raise KvError("write: needs a Text object")
    return _Act("write", [obj], dict(at=_delay(at), dur=dur))


def spin(obj, period=4.0, ccw=False):
    """Keep an object turning (one turn per `period` s) from this beat on; period=0 stops it."""
    return _Act("spin", _one(obj), dict(period=period, ccw=ccw))


def shake(obj, at=0, strength=14):
    """A short horizontal shake (an error, a 'no')."""
    return _Act("shake", _one(obj), dict(at=_delay(at), strength=strength))


def animate(obj, keyframes, dur=1.0, at=0, ease="cubic-bezier(.16,1,.3,1)", loop=False, fill="both", start="hold"):
    """Free CSS motion on an object (kinetic type, promo moves): `keyframes` is a CSS @keyframes body, e.g.
    "from{transform:scale(3) rotate(-8deg);opacity:0} to{transform:none}". It plays on the object's inner layer
    (so it composes with kv's moves), `dur` seconds, starting `at` s into the beat's hold (start="enter": at the
    start of the transition into the beat). loop=True repeats it while the beat is on screen. Animate transform,
    opacity, filter, colours, letter-spacing, clip-path, background-position... not width/height/left/top."""
    if not isinstance(keyframes, str) or "{" not in keyframes:
        raise KvError("animate: keyframes must be a CSS @keyframes body like \"from{opacity:0} to{opacity:1}\"")
    if start not in ("hold", "enter"):
        raise KvError("animate(start=%r): use hold or enter" % start)
    return _Act("animate", _one(obj), dict(kf=keyframes, dur=float(dur), at=_delay(at), ease=ease, loop=loop,
                                             fill=fill, start=start))


def _one(obj):
    return [obj] if isinstance(obj, Group) else _flat([obj])


def split(obj, into, at=0):
    """obj breaks into the objects `into` (already placed where they should land): obj hides, they emerge from it."""
    return [_Act("hide", _flat([obj]), dict(to=None, how="fade", at=_delay(at), stagger=0)),
            _Act("show", _flat([into]), dict(how="auto", frm=obj, at=_delay(at), stagger=0.06, sfx=None))]


def copy(obj, to=None, at=0):
    """A copy of obj comes out of it and moves to `to`. Returns the action; the new object is .new (or use
    c = obj.copy(at=...) and show(c, frm=obj))."""
    c = obj.copy(at=to)
    a = _Act("show", _flat([c]), dict(how="auto", frm=obj, at=_delay(at), stagger=None, sfx=None))
    a.new = c
    return a


def swap(a, b, at=0, dur=None):
    """Two objects trade places along arcs (during the hold)."""
    return _Act("swap", [a, b], dict(at=_delay(at), dur=dur))


def camera(fit=None, zoom=None, center=None, pad=0.06):
    """Set the camera from this beat on: fit= objects/group/box (fills the frame), or zoom= (1 = world px) with
    center= a point/object. camera() or camera("auto") returns to automatic framing."""
    if fit == "auto" or (fit is None and zoom is None and center is None):
        return _Act("camera", [], dict(auto=True))
    if zoom is not None and not 0.1 <= zoom <= 8:
        raise KvError("camera(zoom=%r): use 0.1..8" % zoom)
    return _Act("camera", [], dict(fit=fit, zoom=zoom, center=center, pad=pad, auto=False))


# the verb is exported as `type` (see __all__); kept under another name here so the builtin stays usable inside kv
globals()["type"] = _type_verb


# ================================================================== the video

class _Beat:
    pass


class Video:
    """One video. format: short (1080x1920) | long (1920x1080) | square | (w, h). target: seconds wanted."""

    def __init__(self, format="short", look=None, music=None, voice=None, target=None, fps=30, silent=None,
                 sfx=True, ambient=True, zoom_max=None, css=""):
        global _V
        if isinstance(format, str):
            if format not in FORMATS:
                raise KvError("Video(format=%r): use short, long, square or (width, height)" % format)
            f = FORMATS[format]
            self.fmt, self.W, self.H, m = format, f["w"], f["h"], f["m"]
        else:
            w, h = int(format[0]), int(format[1])
            if w % 2 or h % 2 or not (16 <= w <= 8192 and 16 <= h <= 8192):
                raise KvError("Video(format=(w, h)): even whole numbers 16..8192")
            self.fmt = "short" if h > w * 1.2 else "long" if w > h * 1.2 else "square"
            self.W, self.H, m = w, h, FORMATS[self.fmt]["m"]
        if fps not in (24, 25, 30, 60):
            raise KvError("Video(fps=%r): use 24, 25, 30 or 60" % fps)
        k = min(self.W, self.H) / min(FORMATS[self.fmt]["w"], FORMATS[self.fmt]["h"])
        self.sizes = {n: round(v * k) for n, v in SIZES[self.fmt].items()}
        self.mins = tuple(round(v * k) for v in MINS[self.fmt])
        self.safe = (round(self.W * m[0]), round(self.H * m[1]), round(self.W * (1 - m[2])), round(self.H * (1 - m[3])))
        self.region_w, self.region_h = self.safe[2] - self.safe[0], self.safe[3] - self.safe[1]
        self.look = look or Look()
        if not isinstance(self.look, Look):
            raise KvError("Video(look=...): pass a Look(...)")
        self.music, self.voice, self.target, self.fps = music, voice, target, fps
        env = os.environ.get("KV_SILENT", "")
        self.silent = silent if silent is not None else env not in ("", "0")
        self.sfx_auto, self.ambient = sfx, ambient
        self.zmax = zoom_max or 2.4
        self.css = [css] if css else []
        self.objs, self.beats, self.scenes, self.groups = [], [], [], []
        self._n = 0
        self._focus = None
        self._focus_dim = 0.22
        self._cam = dict(auto=True)
        self._swept = []
        _V = self

    def _uid(self):
        self._n += 1
        return self._n

    # ---------------------------------------------------------------- authoring
    def scene(self, name=None, transition=None, keep=None):
        """Start a new scene (a new shot and a new narration take). transition: how it arrives (cut, fade, zoom-in,
        zoom-out, zoom-in cut, zoom-out cut, push-left/right/up/down, morph, or an s2v transition string). keep:
        objects carried over (with transition morph they glide on); everything else leaves."""
        keep_objs = _flat([keep] if keep is not None and not isinstance(keep, (list, tuple)) else (keep or []), kids=True)
        keep_ids = {o.uid for o in keep_objs}
        for o in self.objs:
            if o.uid not in keep_ids:
                o.s["visible"] = False
                o.s["flow"] = None
                o.s["ping"] = False
                o.s["spin"] = 0
        for g in self.groups:
            if not any(m.uid in keep_ids for m in g.members):
                g.spin = 0
        self._focus = None
        self._cam = dict(auto=True)
        tr = _scene_tr(transition, bool(keep_objs), len(self.scenes))
        self.scenes.append(dict(name=name or "scene %d" % (len(self.scenes) + 1), tr=tr, first=len(self.beats)))
        return self

    def beat(self, say=None, *actions, hold=None, sfx=None, transition=None):
        """One beat = one keyframe. say: the narration line (None = silent; then hold= seconds, default 1.2).
        actions: verbs (show, move, ...); a bare object means show(obj). hold: minimum seconds on screen after the
        transition. sfx: a sound when it arrives ("pop", "whoosh", "ding", ...; "none" for no automatic sound).
        transition: override how this beat arrives (e.g. "morph 1.2 ease=expo.out", "cut")."""
        if say is not None and not isinstance(say, str):
            actions = (say,) + actions
            say = None
        if say is not None and not say.strip():
            say = None
        if not self.scenes:
            self.scene("main")
        b = _Beat()
        b.n = len(self.beats) + 1
        b.say, b.hold, b.sfx, b.tr_user = say, hold, sfx, transition
        b.scene = len(self.scenes) - 1
        b.scene_first = self.scenes[-1]["first"] == len(self.beats)
        b.ev = {}            # uid -> list of events
        b.verbs = []
        b.media_need = 0.0   # seconds of hold the media effects need
        acts = []

        def add(a):
            if isinstance(a, (list, tuple)):
                for x in a:
                    add(x)
            elif isinstance(a, _Act):
                acts.append(a)
            elif isinstance(a, (Obj, _Coll)):
                acts.append(show(a))
            elif a is None:
                pass
            else:
                raise KvError("beat %d: %r is not an action; use verbs like show(x), move(x, to=...), draw(line)" % (b.n, a))
        add(actions)
        b.cam_req = None
        # colour sweeps of the beat before: the line takes its new look, the overlay that drew it leaves
        for x, props, ov in self._swept:
            for k, val in props.items():
                if k == "width":
                    x.s["sw"] = float(val)
                elif k == "color":
                    x.s["color"] = _chk(val)
                else:
                    x.s[k] = val
            ov.s["visible"] = False
        self._swept = []
        for a in acts:
            self._apply(b, a)
        # snapshot of every object (lines are resolved at build)
        for o in self.objs:
            if o.s["anchor"]:
                _anchor(o, self)
        b.snap = {}
        for o in self.objs:
            st = dict(o.s)
            if isinstance(o, Line):
                st["_a"], st["_b"] = o.a, o.b
            r = _root(o)
            if r is not o and isinstance(o, Line) and any(isinstance(e, (Obj, _Coll)) and _root(e) is not r for e in (o.a, o.b)):
                r = o        # a line to something outside its group is drawn on its own (it follows both ends)
            st["root"] = r.uid
            b.snap[o.uid] = st
        b.gsnap = {g.uid: dict(x=g.ox, y=g.oy, g=g.g, spin=g.spin, screen=any(m.s["screen"] for m in g.members))
                   for g in self.groups}
        b.focus = set(self._focus) if self._focus else None
        b.dim = self._focus_dim if self._focus else 1.0
        b.cam_mode = dict(self._cam)
        self.beats.append(b)
        return b

    def _ev(self, b, o, kind, **kw):
        b.ev.setdefault(o.uid, []).append(dict(kind=kind, **kw))

    def _apply(self, b, a):
        v = a.verb
        o = a.o
        if v not in b.verbs:
            b.verbs.append(v)
        if v == "show":
            objs = a.objs
            st = o["stagger"]
            if st is None:
                st = 0.07 if len(objs) > 1 else 0
            tops = [x for x in objs if x.owner is None or x.owner not in objs]
            for i, x in enumerate(tops):
                d = o["at"] + min(i * st, 1.0)
                how = o["how"] if o["how"] != "auto" else _auto_how(x)
                for y in [x] + _flat(x.kids, kids=True):
                    if y.s["visible"] and not (isinstance(y, (Line, Path)) and y.s["drawn"] < 1):
                        continue
                    h = how
                    if y is not x and h not in ("pop", "fade", "rise"):
                        h = "fade" if h != "grow" else "rise"
                    if h in ("type", "write") and not isinstance(y, Text):
                        h = "fade"
                    if h == "draw" and not isinstance(y, (Line, Path)):
                        h = "pop" if y.kind in ("shape", "dot", "icon") else "rise"
                    y.s["visible"] = True
                    if self._focus is not None:
                        self._focus.add(y.uid)      # what arrives during a focus is part of it
                    if isinstance(y, (Line, Path)) and h == "draw":
                        y.s["drawn"] = 1.0
                    self._ev(b, y, "enter", how=h, frm=o["frm"], delay=d, sfx=o["sfx"] if y is x else None)
                    if h == "type":
                        n = len(y.s["text"])
                        b.media_need = max(b.media_need, d + n / 22 + 0.4)
                    if h == "write":
                        b.media_need = max(b.media_need, d + _write_dur(y) + 0.4)
        elif v == "hide":
            for i, x in enumerate(a.objs):
                for y in [x] + _flat(x.kids, kids=True):
                    if not y.s["visible"]:
                        continue
                    y.s["visible"] = False
                    y.s["flow"] = None
                    y.s["ping"] = False
                    self._ev(b, y, "exit", how=o["how"], to=o["to"], delay=o["at"] + i * (o["stagger"] or 0))
        elif v == "move":
            x = a.objs[0]
            part = x
            if isinstance(x, (Obj, Group)):
                x = _root(x)        # a part of a group moves its group (the part goes where it is told)
            if o.get("to") is not None:
                tx, ty = _pt(o["to"])
                px, py = _pt(part) if isinstance(part, _Coll) else (part.s["x"], part.s["y"]) if isinstance(part, Obj) else _pt(part)
                rx, ry = _pt(x) if isinstance(x, _Set) else _rat(x)
                x._moveto(rx + tx - px, ry + ty - py)
            if o.get("by") is not None:
                dx, dy = _pt(o["by"])
                cx, cy = _pt(x)
                x._moveto(cx + dx, cy + dy)
            if o.get("scale") is not None:
                for y in ([x] if isinstance(x, (Obj, Group)) else _roots(_flat([x]))):
                    y._scale(float(o["scale"]))
            if o.get("h") is not None:
                x.s["h"] = o["h"]
            for y in _flat([x], kids=True) + [g for g in _groups_in(x)]:
                self._ev(b, y, "move", delay=o.get("at", 0))
        elif v == "style":
            P = dict(o["props"])
            for x in a.objs:
                tgt = x
                if "label" in P:
                    lab = getattr(x, "label", None)
                    if lab is None:
                        raise KvError("style(label=...): %r has no label; use text= on a Text" % x)
                    _set_text(lab, P["label"])
                for k, val in P.items():
                    if k == "label":
                        continue
                    if k == "text":
                        if not isinstance(x, Text):
                            lab = getattr(x, "label", None)
                            if lab is None:
                                raise KvError("style(text=...): %r is not a Text; use label= for a shape's label" % x)
                            _set_text(lab, val)
                        else:
                            _set_text(x, val)
                    elif k in ("fill", "stroke", "color"):
                        tgt.s[k] = _chk(val) if val else None
                    elif k == "width":
                        tgt.s["sw"] = float(val)
                    elif k == "size":
                        if not isinstance(x, Text):
                            raise KvError("style(size=...): only for Text; use move(x, scale=...) for shapes")
                        x.s["size"], x.s["role"] = _size(val)
                        _measure(x.s)
                    elif k == "r":
                        tgt.s["w"] = tgt.s["h"] = 2.0 * val
                    elif k == "opacity":
                        for y in [tgt] + _flat(tgt.kids, kids=True):
                            y.s["opacity"] = float(val)
                    else:
                        tgt.s[k] = val
                    if k in ("weight",) and isinstance(x, Text):
                        _measure(x.s)
                self._ev(b, x, "style", delay=o["at"])
        elif v == "sweep":
            for x in a.objs:
                ov = x.copy()
                if o["end"]:
                    if isinstance(x, Line):
                        object.__setattr__(ov, "a", x.b)
                        object.__setattr__(ov, "b", x.a)
                    else:
                        ov.s["pts"] = list(reversed(ov.s["pts"]))
                for k, val in o["props"].items():
                    if k == "width":
                        ov.s["sw"] = float(val)
                    elif k == "color":
                        ov.s["color"] = _chk(val)
                    else:
                        ov.s[k] = val
                ov.s["visible"] = True
                ov.s["drawn"] = 1.0
                ov.s["opacity"] = x.s["opacity"]
                self._ev(b, ov, "enter", how="draw", frm=None, delay=o["at"], sfx=None,
                         timed=dict(dur=o["dur"], ease=o["ease"]))
                b.media_need = max(b.media_need, o["at"] + o["dur"] + 0.3)
                # from the next beat the line itself has the new look and the overlay goes (see beat())
                b.sweeps = getattr(b, "sweeps", set()) | {x.uid, ov.uid}
                self._swept.append((x, dict(o["props"]), ov))
        elif v == "focus":
            self._focus = {x.uid for x in a.objs} | {u for u, es in b.ev.items() if any(e["kind"] == "enter" for e in es)}
            self._focus_dim = o["dim"]
            for x in a.objs:
                self._ev(b, x, "focus")
        elif v == "undim":
            self._focus = None
        elif v == "draw":
            st = o["stagger"] if o["stagger"] is not None else (0.08 if len(a.objs) > 1 else 0)
            for i, x in enumerate(a.objs):
                if not isinstance(x, (Line, Path)):
                    raise KvError("draw(%r): only lines and paths draw; use show() for other objects" % x)
                if not x.s["visible"] or x.s["drawn"] < 1:
                    x.s["visible"] = True
                    x.s["drawn"] = 1.0
                    timed = dict(dur=o.get("dur"), ease=o.get("ease")) if (o.get("dur") or o.get("ease")) else None
                    self._ev(b, x, "enter", how="draw", frm=None, delay=o["at"] + i * st, sfx=None, timed=timed)
                    if timed:
                        b.media_need = max(b.media_need, o["at"] + i * st + (o.get("dur") or 0.9) + 0.3)
        elif v == "erase":
            for x in a.objs:
                if not isinstance(x, (Line, Path)):
                    raise KvError("erase(%r): only lines and paths" % x)
                x.s["drawn"] = 0.0
                timed = dict(dur=o.get("dur"), ease=o.get("ease")) if (o.get("dur") or o.get("ease")) else None
                self._ev(b, x, "erase", delay=o["at"], timed=timed)
                if timed:
                    b.media_need = max(b.media_need, o["at"] + (o.get("dur") or 0.9) + 0.3)
        elif v == "travel":
            x = a.objs[0]
            part = x
            if isinstance(x, (Obj, Group)):
                x = _root(x)        # a part of a group travels with its group (the part follows the route)
            if not isinstance(x, (Obj, Group)) or isinstance(x, (Line, Path)):
                raise KvError("travel: move one object or Group (a Dot, Circle, Icon, Pill, Text...), not %r" % (x,))
            pts = _route(o["along"])
            if part is not x:
                dx, dy = _rat(x)[0] - _rat(part)[0], _rat(x)[1] - _rat(part)[1]
                pts = [(q[0] + dx, q[1] + dy) for q in pts]
            if not any(y.s["visible"] for y in _flat([x])):
                x._moveto(*pts[0])
                for y in _flat([x], kids=True):
                    y.s["visible"] = True
                    self._ev(b, y, "enter", how="pop", frm=None, delay=0, sfx=None)
            elif math.hypot(pts[0][0] - _rat(x)[0], pts[0][1] - _rat(x)[1]) > 1:
                pts = [_rat(x)] + pts
            # the rest pose is the END of the route: the object is there in this beat's snapshot (and every later
            # one); the build plays the route as an offset that ends at 0
            x._moveto(*pts[-1])
            lines = [ln for ln in o.get("draw") or [] if not ln.s["visible"] or ln.s["drawn"] < 1]
            if lines and "draw" not in b.verbs:
                b.verbs.append("draw")
            for ln in lines:
                ln.s["visible"] = True
                ln.s["drawn"] = 1.0
                self._ev(b, ln, "enter", how="draw", frm=None, delay=o["at"], sfx=None, timed=dict(sync=x.uid))
            self._ev(b, x, "travel", pts=list(pts), dur=o["dur"], delay=o["at"], ease=o["ease"],
                     draw=[ln.uid for ln in lines])
            b.travel_sfx = o.get("sfx")
        elif v == "swap":
            p, q = a.objs
            P, Q = p.at, q.at
            dx, dy = Q[0] - P[0], Q[1] - P[1]
            L = math.hypot(dx, dy) or 1
            nx, ny = -dy / L, dx / L
            lift = 0.35 * L
            m1 = ((P[0] + Q[0]) / 2 + nx * lift, (P[1] + Q[1]) / 2 + ny * lift)
            m2 = ((P[0] + Q[0]) / 2 - nx * lift, (P[1] + Q[1]) / 2 - ny * lift)
            arc1 = [_qb(P, m1, Q, t / 12) for t in range(13)]
            arc2 = [_qb(Q, m2, P, t / 12) for t in range(13)]
            self._apply(b, _Act("travel", [p], dict(along=arc1, dur=o["dur"], at=o["at"], ease="inout")))
            self._apply(b, _Act("travel", [q], dict(along=arc2, dur=o["dur"], at=o["at"], ease="inout")))
        elif v == "flow":
            for x in a.objs:
                if not isinstance(x, (Line, Path)):
                    raise KvError("flow(%r): only lines and paths carry a flow" % x)
                x.s["flow"] = dict(n=o["n"], speed=o["speed"], color=o["color"], reverse=o["reverse"]) if o["on"] else None
        elif v == "pulse":
            for x in a.objs:
                if o["loop"]:
                    x.s["ping"] = dict(color=o["color"])
                else:
                    x.s["ping"] = False
                    self._ev(b, x, "pulse", color=o["color"], delay=o["at"])
        elif v == "count":
            x = a.objs[0]
            frm = o["frm"]
            if frm is None:
                m = _re.search(r"-?\d+", x.s["text"]) if x.s["value"] is None else None
                frm = x.s["value"] if x.s["value"] is not None else (int(m.group()) if m else 0)
            x.s["counter"] = True
            x.s["fmt"] = o["fmt"]
            x.s["value"] = o["to"]
            x.s["text"] = o["fmt"].format(o["to"])
            _measure(x.s)
            x._counter_ever = True
            if not x.s["visible"]:
                x.s["visible"] = True
                self._ev(b, x, "enter", how="fade", frm=None, delay=0, sfx=None)
            self._ev(b, x, "count", frm=int(frm), to=o["to"], dur=o["dur"], delay=o["at"])
        elif v == "type":
            x = a.objs[0]
            if o["text"] is not None:
                _set_text(x, o["text"])
            x.s["visible"] = True
            self._ev(b, x, "type", delay=o["at"], cps=o["cps"])
        elif v == "write":
            x = a.objs[0]
            x.s["visible"] = True
            self._ev(b, x, "write", delay=o["at"], dur=o["dur"])
        elif v == "spin":
            for x in a.objs:
                if isinstance(x, Group):
                    x.spin = (-1 if o["ccw"] else 1) * float(o["period"] or 0)
                else:
                    x.s["spin"] = (-1 if o["ccw"] else 1) * float(o["period"] or 0)
        elif v == "shake":
            for x in _roots(a.objs):
                self._ev(b, x, "shake", delay=o["at"], strength=o["strength"])
        elif v == "animate":
            for x in a.objs:
                self._ev(b, x, "animate", **o)
                for y in ([x] if isinstance(x, Obj) else x.members):
                    if not y.s["visible"]:
                        y.s["visible"] = True
                if not o["loop"]:
                    b.media_need = max(b.media_need, o["at"] + o["dur"] + 0.2)
        elif v == "camera":
            if o.get("auto"):
                self._cam = dict(auto=True)
            else:
                self._cam = dict(auto=False, fit=o["fit"], zoom=o["zoom"], center=o["center"], pad=o["pad"])
            b.cam_req = True
        else:
            raise KvError("unknown verb %r" % v)

    # ---------------------------------------------------------------- build
    def build(self, path="deck.html"):
        """Write deck.html (+ beats.json), print the fonts line, a summary and the CHECK."""
        self._builder = _Builder(self)
        return self._builder.run(path)


def _qb(a, c, b, t):
    return ((1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1])


def _route(along):
    if isinstance(along, Line):
        return along.points(24)
    if isinstance(along, Path):
        return along.points()
    if isinstance(along, (list, tuple)):
        pts = [_pt(p) for p in along]
        if len(pts) < 2:
            raise KvError("travel(along=...): give at least 2 points")
        return pts
    raise KvError("travel(along=%r): give a Line, a Path, or a list of points/objects (e.g. T.path(\"50\", \"70\"))" % (along,))


def _auto_how(o):
    if isinstance(o, (Line, Path)):
        return "draw"
    if o.kind in ("dot", "icon") or (o.kind == "shape" and o.s.get("shape") == "circle"):
        return "pop"
    if o.kind == "shape" and o.s.get("_bar"):
        return "grow"
    if o.kind in ("img", "html", "svg"):
        return "fade"
    return "rise"


def _set_text(t, text):
    text = str(text)
    if t.s.get("counter"):
        m = _re.fullmatch(r"(.*?)(-?\d+)(.*)", text, _re.S)
        if m and t.s.get("fmt", "{}").replace("{}", m.group(2)) == text:
            t.s["value"] = int(m.group(2))
        else:
            t.s["counter"], t.s["value"] = False, None    # not a number in its format any more: plain text
    t.s["text"] = text
    _measure(t.s)


def _write_dur(t):
    return min(2.6, max(0.8, len(t.s["text"]) * 0.09))


def _anchor(o, V):
    a = o.s["anchor"]
    x0, y0, x1, y1 = V.safe
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    w, h = o.s.get("w", 0), o.s.get("h", 0)
    m = 12
    pts = {"top": (0, y0 - cy + h / 2 + m), "bottom": (0, y1 - cy - h / 2 - m), "center": (0, 0),
           "left": (x0 - cx + w / 2 + m, 0), "right": (x1 - cx - w / 2 - m, 0)}
    if a in pts:
        p = pts[a]
    elif "-" in a and all(k in pts for k in a.split("-")):
        v, hz = a.split("-")
        p = (pts[hz][0], pts[v][1])
    else:
        raise KvError("at=%r: named places are top, bottom, center, left, right, top-left, top-right, bottom-left, "
                      "bottom-right" % a)
    o._moveto(*p)


_SCENE_TR = {"cut": "cut", "fade": "fade 0.5", "zoom-in": "zoom-in 0.7 amount=1.3", "zoom-out": "zoom-out 0.7 amount=1.3",
             "zoom-in cut": "zoom-in 0.7 amount=1.8 cut ease=expo.inOut",
             "zoom-out cut": "zoom-out 0.7 amount=1.8 cut ease=expo.inOut",
             "push-left": "move-left 0.6 ease=power3.inOut", "push-right": "move-right 0.6 ease=power3.inOut",
             "push-up": "move-up 0.6 ease=power3.inOut", "push-down": "move-down 0.6 ease=power3.inOut",
             "whip": "move-left 0.45 ease=expo.inOut", "morph": "morph 1.0 ease=power3.inOut"}
_KINDS = ("cut", "fade", "zoom-in", "zoom-out", "morph", "move-left", "move-right", "move-up", "move-down")


def _scene_tr(t, keep, i):
    if t is None:
        return _SCENE_TR["morph"] if keep else (None if i == 0 else _SCENE_TR["zoom-in cut"])
    t = t.strip()
    if t in _SCENE_TR:
        return _SCENE_TR[t]
    k = t.split()[0].lower()
    if k not in _KINDS:
        raise KvError("transition %r: use %s, or an s2v transition like \"zoom-in 0.6 amount=1.5 cut ease=expo.inOut\""
                      % (t, ", ".join(_SCENE_TR)))
    if k.startswith("zoom") and " cut" in t and "ease=" not in t:
        t += " ease=expo.inOut"   # a cut zoom needs a symmetric ease (the cut lands mid-move)
    return t


# ================================================================== build

_EASE_CSS = {"pop": "cubic-bezier(.34,1.56,.64,1)", "rise": "cubic-bezier(.16,1,.3,1)", "fade": "cubic-bezier(.33,1,.68,1)",
             "grow": "cubic-bezier(.16,1,.3,1)", "draw": "cubic-bezier(.65,0,.35,1)"}
_EASE_S2V = {"pop": "back.out", "rise": "expo.out", "fade": "power2.out", "grow": "expo.out", "draw": "power2.inOut",
             "frm": "expo.out", "type": "power2.out", "write": "power2.out"}


def _ease_fn(name):
    if name == "linear":
        return lambda t: t
    if name == "out":
        return lambda t: 1 - (1 - t) ** 3
    if name == "in":
        return lambda t: t ** 3
    return lambda t: 4 * t ** 3 if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2


def _inv(f, s):
    lo, hi = 0.0, 1.0
    for _ in range(40):
        m = (lo + hi) / 2
        lo, hi = (m, hi) if f(m) < s else (lo, m)
    return (lo + hi) / 2


def _words(s):
    return len(_re.findall(r"[A-Za-z0-9']+", s or ""))


def _swords(s):
    """Words on screen: tokens with a letter (numbers in a diagram are data, not reading)."""
    return len(_re.findall(r"[A-Za-z0-9']*[A-Za-z][A-Za-z0-9']*", s or ""))


def _line_secs(say):
    """Spoken length estimate: ~165 words a minute plus pauses at punctuation."""
    w = _words(say)
    return w / 2.75 + 0.28 * len(_re.findall(r"[.!?]", say)) + 0.12 * len(_re.findall(r"[,;:]", say)) + 0.15


def _tr_len(tr):
    if not tr or tr.startswith("cut"):
        return 0.0
    p = tr.split()
    try:
        return float(p[1])
    except (IndexError, ValueError):
        return {"fade": 0.5, "morph": 0.8}.get(p[0], 0.6)


def _f(v):
    return ("%.2f" % v).rstrip("0").rstrip(".") if abs(v - round(v)) > 0.004 else "%d" % round(v)


class _Builder:
    def __init__(self, V):
        self.V = V
        self.css = []
        self.kf = 0

    # ---------------------------------------------------------------- camera
    def cameras(self):
        V = self.V
        cams, prev = [], None
        for i, b in enumerate(V.beats):
            reg = self.region(b)
            boxes = [self.wbox(b, u) for u in self.vis(b) if not b.snap[u]["screen"]]
            boxes = [x for x in boxes if x]
            mode = b.cam_mode
            cam = None
            if not mode.get("auto"):
                cam = self.cam_explicit(b, mode, reg, prev, boxes)
            elif boxes:
                ub = _union(boxes)
                wv = [u for u in self.vis(b) if not b.snap[u]["screen"]]
                typo = all(b.snap[u]["kind"] == "text" for u in wv)
                fit = self.fit(ub, reg, pad=0.02 if typo else 0.06)   # type alone runs nearly edge to edge
                if prev is None or b.scene_first or b.cam_req:
                    cam = fit
                else:
                    pc = (prev[0], prev[1], prev[2], (reg[0] + reg[2]) / 2, (reg[1] + reg[3]) / 2)
                    cb = self.to_canvas_box(ub, pc)
                    rw, rh = reg[2] - reg[0], reg[3] - reg[1]
                    tol = 0.015 * max(rw, rh)
                    out = cb[0] < reg[0] - tol or cb[1] < reg[1] - tol or cb[2] > reg[2] + tol or cb[3] > reg[3] + tol
                    # refit when something left the frame or the fitted view would be clearly closer (by width
                    # AND height: a tall narrow picture on a wide frame counts as under-filled)
                    # ... or the picture sits clearly off-centre (more than 12% of the region away)
                    ocx, ocy = (cb[0] + cb[2]) / 2 - pc[3], (cb[1] + cb[3]) / 2 - pc[4]
                    off = abs(ocx) > 0.12 * rw or abs(ocy) > 0.12 * rh
                    cam = fit if (out or off or fit[2] > 1.25 * pc[2]) else pc
            else:
                cam = prev or (0.0, 0.0, 1.0, (reg[0] + reg[2]) / 2, (reg[1] + reg[3]) / 2)
            cams.append(cam)
            prev = cam
        return cams

    def cam_explicit(self, b, m, reg, prev, boxes):
        rcx, rcy = (reg[0] + reg[2]) / 2, (reg[1] + reg[3]) / 2
        if m.get("fit") is not None:
            f = m["fit"]
            bx = f if (isinstance(f, tuple) and len(f) == 4) else _union([self.wbox_obj(b, o) for o in _flat([f], kids=True)])
            cam = self.fit(bx, reg, pad=m.get("pad", 0.06), zmax=8)
            if m.get("zoom"):
                cam = (cam[0], cam[1], m["zoom"], cam[3], cam[4])
            return cam
        z = m.get("zoom") or (prev[2] if prev else 1.0)
        if m.get("center") is not None:
            c = m["center"]
            if isinstance(c, Obj):
                st = b.snap[c.uid]
                c = (st["x"], st["y"])
            elif isinstance(c, _Coll):
                c = c.at
            cx, cy = _pt(c)
        elif prev:
            cx, cy = prev[0], prev[1]
        else:
            cx, cy = 0.0, 0.0
        return (cx, cy, z, rcx, rcy)

    def fit(self, ub, reg, pad=0.06, zmax=None):
        rw, rh = (reg[2] - reg[0]) * (1 - 2 * pad), (reg[3] - reg[1]) * (1 - 2 * pad)
        bw, bh = max(ub[2] - ub[0], 1), max(ub[3] - ub[1], 1)
        z = min(rw / bw, rh / bh, zmax or self.V.zmax)
        z = max(z, 0.12)
        return ((ub[0] + ub[2]) / 2, (ub[1] + ub[3]) / 2, z, (reg[0] + reg[2]) / 2, (reg[1] + reg[3]) / 2)

    def region(self, b):
        """The part of the safe area the world may use: minus bands taken by screen objects at the top/bottom."""
        V = self.V
        x0, y0, x1, y1 = V.safe
        cy = (y0 + y1) / 2
        top, bot = y0, y1
        for u in self.vis(b):
            s = b.snap[u]
            if not s["screen"] or s["kind"] in ("line", "path"):
                continue
            bx = self.screen_box(s)
            if bx[2] - bx[0] < 0.5 * (x1 - x0) and V.fmt == "long":
                continue   # a corner chip does not take a whole band
            m = 28
            if (bx[1] + bx[3]) / 2 < cy:
                top = max(top, bx[3] + m)
            else:
                bot = min(bot, bx[1] - m)
        if bot - top < 0.4 * (y1 - y0):
            top, bot = y0, y1
        return (x0, top, x1, bot)

    def screen_box(self, s):
        V = self.V
        cx, cy = (V.safe[0] + V.safe[2]) / 2, (V.safe[1] + V.safe[3]) / 2
        b = _box(s)
        return (b[0] + cx, b[1] + cy, b[2] + cx, b[3] + cy)

    def vis(self, b):
        return [u for u, s in b.snap.items() if s["visible"]]

    def wbox(self, b, u):
        s = b.snap[u]
        if s["kind"] == "line":
            return _union([(p[0], p[1], p[0], p[1]) for p in self.line_world(b, u)])
        return _box(s)

    def wbox_obj(self, b, o):
        return self.wbox(b, o.uid)

    def line_world(self, b, u):
        s = b.snap[u]
        ln = self.obj[u]
        a, c, e = _line_geo(ln, b.snap)
        return [a, c, e] if c else [a, e]

    def to_canvas_box(self, bx, cam):
        p, q = self.C(cam, (bx[0], bx[1])), self.C(cam, (bx[2], bx[3]))
        return (p[0], p[1], q[0], q[1])

    @staticmethod
    def C(cam, p):
        return ((p[0] - cam[0]) * cam[2] + cam[3], (p[1] - cam[1]) * cam[2] + cam[4])

    # ---------------------------------------------------------------- parts
    def parts(self, i, b, cam):
        """Canvas parts of every visible object of beat b under camera cam. The parts of a group (a Group, a shape
        and its label, a bar and its number) become one unit part: one element, its parts inside it."""
        out, units = [], {}
        for u in self.vis(b):
            p = self.part(b, u, cam)
            if not p:
                continue
            r = b.snap[u].get("root", u)
            if r in self.units:
                units.setdefault(r, []).append(p)
            else:
                out.append(p)
        for r, ks in units.items():
            out.append(self.unit(b, r, ks, cam))
        return out

    def part_any(self, b, u, cam):
        """The part of uid u (a unit when u is a group's root) in beat b under camera cam, or None."""
        if u in self.units:
            ks = [self.part(b, m, cam) for m in self.vis(b) if b.snap[m].get("root", m) == u]
            ks = [k for k in ks if k]
            return self.unit(b, u, ks, cam) if ks else None
        return self.part(b, u, cam)

    def unit(self, b, r, kids, cam):
        """One element for a group: its frame is the root shape's box (or, for a Group, a square of 100 px x its
        scale around its origin); its parts keep canvas coordinates here and are placed inside it at emit."""
        V = self.V
        if r in self.obj:
            rp = self.part(b, r, cam)
            scr, z = rp["screen"], rp["z"]
            if rp["t"] == "path" or rp.get("w", 0) < 1 or rp.get("h", 0) < 1:
                ub = _union([_pbox(k) for k in kids])
                cx, cy, w, h = (ub[0] + ub[2]) / 2, (ub[1] + ub[3]) / 2, max(1.0, ub[2] - ub[0]), max(1.0, ub[3] - ub[1])
            else:
                cx, cy, w, h = rp["cx"], rp["cy"], rp["w"], rp["h"]
            spin = None
        else:
            gs = b.gsnap[r]
            scr = gs["screen"]
            cm = (0.0, 0.0, 1.0, (V.safe[0] + V.safe[2]) / 2, (V.safe[1] + V.safe[3]) / 2) if scr else cam
            z = cm[2]
            cx, cy = self.C(cm, (gs["x"], gs["y"]))
            w = h = 100.0 * gs["g"] * z
            spin = gs.get("spin")
        kids = sorted(kids, key=lambda k: k["order"])
        ops = {round(k["op"], 3) for k in kids}
        uop = kids[0]["op"] if len(ops) == 1 else 1.0
        U = dict(t="unit", uid=r, kids=kids, cx=cx, cy=cy, w=w, h=h, z=z, screen=scr, op=uop,
                 order=(max(k["order"][0] for k in kids), r, r))
        tk = [k for k in kids if k["t"] == "text"]
        U["fs"] = tk[0]["size"] if tk else None
        rk = next((k for k in kids if k["uid"] == r), None)
        if rk is not None:
            if rk.get("spin"):
                U["spin"] = rk.pop("spin")
            if rk.get("ping"):
                U["ping"] = rk.pop("ping")
        elif spin:
            U["spin"] = spin
        return U

    def events(self, b, p):
        """A part's events in beat b; a unit also takes the enter/exit of its first part that has one."""
        evs = list(b.ev.get(p["uid"], []))
        if p["t"] == "unit":
            for kind in ("enter", "exit"):
                if not any(e["kind"] == kind for e in evs):
                    for k in p["kids"]:
                        e = next((e for e in b.ev.get(k["uid"], []) if e["kind"] == kind), None)
                        if e:
                            evs.append(e)
                            break
        return evs

    def part(self, b, u, cam, snapshot=None):
        V = self.V
        s = (snapshot or b.snap)[u]
        o = self.obj[u]
        scr = s["screen"]
        if scr:
            cx, cy = (V.safe[0] + V.safe[2]) / 2, (V.safe[1] + V.safe[3]) / 2
            cm = (0.0, 0.0, 1.0, cx, cy)
        else:
            cm = cam
        z = cm[2]
        P = dict(uid=u, kind=s["kind"], z=z, screen=scr, op=s["opacity"])
        layer = _LAYER.get(s["kind"], 2)
        if s.get("layer_of"):
            layer = max(layer, _LAYER["text"])
        if s.get("z") is not None:
            layer = s["z"]
        own = s.get("layer_of") or u
        P["order"] = (layer + (10 if scr else 0), own, u)
        if b.focus is not None and not scr and u not in b.focus and (s.get("layer_of") not in b.focus):
            P["op"] = P["op"] * b.dim
        k = s["kind"]
        if k in ("line", "path"):
            if k == "line":
                a, c, e = _line_geo(o, snapshot or b.snap)
                pts = [a, c, e] if c else [a, e]
            else:
                pts = list(s["pts"])
            cp = [self.C(cm, p) for p in pts]
            P.update(t="path", pts=cp, curved=(k == "line" and len(pts) == 3), smooth=s.get("smooth"),
                     closed=s.get("closed"), color=_col(s["color"]), sw=s["sw"] * z, fill=_col(s.get("fill")),
                     dash=s.get("dash"), head=s.get("head"), drawn=s["drawn"], flow=s.get("flow"))
            return P
        x, y = self.C(cm, (s["x"], s["y"]))
        w, h = s.get("w", 0) * z, s.get("h", 0) * z
        P.update(cx=x, cy=y, w=w, h=h)
        if k in ("shape", "dot"):
            r = (w / 2) if s["shape"] == "circle" else (s["radius"] if s.get("radius") is not None else V.look.radius) * z
            P.update(t="box", fill=_col(s["fill"]), stroke=_col(s.get("stroke")), sw=s.get("sw", 0) * z,
                     radius=min(r, min(w, h) / 2), glow=s.get("glow"), circle=s["shape"] == "circle")
        elif k == "text":
            P.update(t="text", text=s["text"], lines=s["lines"], size=s["size"] * z, color=_col(s["color"]),
                     family=s["family"], weight=s["weight"], align=s["align"], role=s["role"],
                     halo=s["halo"] if s["halo"] is not None else (V.look.halo and not s.get("layer_of")),
                     mono=s.get("mono"), code=s.get("code"), counter=s.get("counter"), value=s.get("value"),
                     fmt=s.get("fmt"), accent=_col(s.get("accent") or "accent"), lh=s.get("lh", 1.18))
        elif k == "icon":
            P.update(t="icon", name=s["name"], color=_col(s["color"]))
        elif k == "img":
            P.update(t="img", src=s["src"], radius=(s["radius"] if s["radius"] is not None else V.look.radius) * z)
        elif k == "html":
            P.update(t="html", markup=s["markup"])
        elif k == "svg":
            P.update(t="svg", markup=s["markup"], viewbox=s["viewbox"])
        if s.get("spin"):
            P["spin"] = s["spin"]
        if s.get("ping"):
            P["ping"] = s["ping"]
        if u in self.staged:
            # it travels, shakes or is animated in some beat: it paints on its inner layer in every beat, so a
            # morph never tweens its paint between the element and the layer (a dot faded out and in after a travel)
            P["inner"] = True
        return P

    # ---------------------------------------------------------------- run
    def run(self, path):
        V = self.V
        if not V.beats:
            raise KvError("no beats: add v.beat(...) calls before v.build()")
        self.obj = {o.uid: o for o in V.objs}
        self.grp = {g.uid: g for g in V.groups}
        n = len(V.beats)
        # groups compile to one element each: every Group, and every object that ever carries another (a label)
        self.units = set(self.grp) | {s["root"] for b in V.beats for u, s in b.snap.items() if s.get("root", u) != u}
        self.counters = {o.uid for o in V.objs if getattr(o, "_counter_ever", False)}
        self.staged = {u for b in V.beats for u, es in b.ev.items() if any(e["kind"] in ("travel", "shake", "animate") for e in es)}

        cams = self.cameras()
        self.cams = cams
        self.sweeps = [getattr(b, "sweeps", set()) for b in V.beats] + [set()]
        parts = [self.parts(i, b, cams[i]) for i, b in enumerate(V.beats)]
        self.assign_ids(parts)
        self.text_modes(parts)
        # transitions into each beat
        trs = [None] * n
        kinds = [None] * n
        camchg = [False] * n
        for i in range(1, n):
            b = V.beats[i]
            c0, c1 = cams[i - 1], cams[i]
            camchg[i] = abs(c0[2] - c1[2]) / max(c0[2], c1[2]) > 0.03 or math.hypot(
                self.C(c0, (0, 0))[0] - self.C(c1, (0, 0))[0], self.C(c0, (0, 0))[1] - self.C(c1, (0, 0))[1]) > 0.02 * V.W
            if b.tr_user:
                tr = _scene_tr(b.tr_user, True, 1)
            elif b.scene_first:
                tr = V.scenes[b.scene]["tr"] or _SCENE_TR["zoom-in cut"]
            else:
                tr = self.morph_for(b, V.beats[i - 1], camchg[i])
            trs[i] = tr
            kinds[i] = tr.split()[0].lower()
        self.trs, self.kinds, self.camchg = trs, kinds, camchg
        self.T = [_tr_len(t) for t in trs]
        self.drawable = set()
        for b in V.beats:
            for u, evs in b.ev.items():
                if any(e["kind"] in ("erase",) or (e["kind"] == "enter" and e["how"] == "draw") for e in evs):
                    self.drawable.add(u)
        for o in V.objs:
            if o.kind in ("line", "path") and any(b.snap.get(o.uid, {}).get("drawn", 1) < 1 for b in V.beats):
                self.drawable.add(o.uid)
        self.travels(parts)
        # morph pairs: copies of leaving parts and ghosts of entering parts, then the parts inside each group
        for i in range(1, n):
            if kinds[i] == "morph":
                self.pair(i, parts)
        for i in range(1, n):
            if kinds[i] == "morph":
                self.inner(i, parts)
        self.media = [[] for _ in range(n)]
        for i in range(n):
            self.animate(i, parts)
        self.out_parts = parts
        html = self.emit(parts, path)
        self.report(parts, html, path)

    def morph_for(self, b, pb, cam):
        evs = [e for es in b.ev.values() for e in es]
        kinds = {e["kind"] for e in evs}
        moved = self.structural(b, pb)
        if cam:
            return "morph 1 ease=power3.inOut"
        if moved or "move" in kinds:
            return "morph 0.8 ease=power3.inOut"
        if "enter" in kinds or "exit" in kinds or "erase" in kinds:
            return "morph 0.7 ease=power2.inOut"
        if "style" in kinds or "focus" in kinds or b.focus != pb.focus:
            return "morph 0.5 ease=power2.inOut"
        return "morph 0.35 ease=power2.out"

    def structural(self, b, pb):
        trav = {u for u, es in b.ev.items() if any(e["kind"] == "travel" for e in es)}
        for u in self.vis(b):
            s, p = b.snap[u], pb.snap.get(u)
            if not p or not p["visible"] or s["kind"] in ("line",):
                continue
            if math.hypot(s["x"] - p["x"], s["y"] - p["y"]) > 3 or abs(s.get("w", 0) - p.get("w", 0)) > 3:
                if u not in trav and s.get("root", u) not in trav:
                    return True
        return False

    def assign_ids(self, parts):
        """data-ids: k<uid>, a new version when a text changes or a line's diagonal flips (parts inside a group have
        no data-id, but a changed text is still marked)."""
        ver, last = {}, {}
        prev_vis = set()
        V = self.V
        for i, ps in enumerate(parts):
            now = set()
            # a line drawn with a timed draw over an undrawn one, or the beat after a timed erase or a colour sweep,
            # gets a new element: the old one's rest pose (undrawn by data-draw, or hidden by its own animation)
            # must not be what the next morph starts from
            fresh = set()
            for p in ps:
                if p["t"] != "path":
                    continue
                u = p["uid"]
                if u in prev_vis and (self.timed_ev(V.beats[i], u, "enter") or (
                        i > 0 and (self.timed_ev(V.beats[i - 1], u, "erase") or u in self.sweeps[i - 1]))):
                    fresh.add(u)
            for p in _leaves(ps):
                u = p["uid"]
                now.add(u)
                if u in fresh:
                    ver[u] = ver.get(u, 0) + 1
                    p["rever"] = True
                key = None
                if p["t"] == "text" and not (u in self.counters):
                    key = ("t", "\n".join(p["lines"]))
                elif p["t"] == "path":
                    a, e = p["pts"][0], p["pts"][-1]
                    dx, dy = e[0] - a[0], e[1] - a[1]
                    sx = 0 if abs(dx) < 3 else (1 if dx > 0 else -1)
                    sy = 0 if abs(dy) < 3 else (1 if dy > 0 else -1)
                    key = ("p", sx, sy, len(p["pts"]))
                if key is not None and u in last and u in prev_vis:
                    old = last[u]
                    changed = old != key
                    if key[0] == "p" and changed:
                        # a flip of the box diagonal (or a reversed arrow) needs a new element; an axis at 0 is free
                        fx, fy = old[1] * key[1] < 0, old[2] * key[2] < 0
                        changed = old[3] != key[3] or (bool(p.get("head")) if (fx and fy) else (fx or fy))
                    if changed:
                        ver[u] = ver.get(u, 0) + 1
                        p["newver"] = True
                if key is not None:
                    last[u] = key
                p["pid"] = "k%d" % u + ("v%d" % ver[u] if ver.get(u) else "")
            for p in ps:
                if p["t"] == "unit":
                    p["pid"] = "k%d" % p["uid"]
            prev_vis = now

    def text_modes(self, parts):
        """A group's text is real text (measured by s2v as text) only when it is the same text at the same place in
        the group in every beat; otherwise it is drawn from an attribute (::after), so the group's element never
        changes its text content (s2v would cross-fade the whole group) and its parts can change on their own."""
        sigs = {}
        for ps in parts:
            for p in ps:
                if p["t"] != "unit":
                    continue
                w, h = max(p["w"], 1e-6), max(p["h"], 1e-6)
                tk = tuple(sorted((k["uid"], "\n".join(k["lines"]), round(k["size"] / w, 4), round((k["cx"] - p["cx"]) / w, 3),
                                   round((k["cy"] - p["cy"]) / h, 3), bool(k.get("counter"))) for k in p["kids"] if k["t"] == "text"))
                sigs.setdefault(p["uid"], set()).add((round(w / h, 3), tk))
        self.realtext = {r for r, s in sigs.items() if len(s) == 1 and next(iter(s))[1]}
        # a root shape paints its group's element when it does so in every beat (see root_paint); its label is then
        # drawn from an attribute too: s2v's fast renderer refuses to fade a box that holds real text
        ok = {}
        for ps in parts:
            for p in ps:
                if p["t"] != "unit" or p["uid"] not in self.obj:
                    continue
                rk = next((k for k in p["kids"] if k["uid"] == p["uid"]), None)
                good = rk is not None and rk["t"] == "box" and abs(rk["op"] - p["op"]) < 1e-3 and p["uid"] not in self.staged
                ok[p["uid"]] = ok.get(p["uid"], True) and good
        self.painted = {r for r, g in ok.items() if g}
        self.realtext -= self.painted

    def travels(self, parts):
        """travel: in its beat the object rests where the route STARTS and the route plays on its inner layer during
        the hold (so nothing has to happen during the transition in). Its place from then on is the END. If a morph
        follows, the next beat gives it a new element id: a hidden ghost of the new element sits at the END in this
        beat, and the old element is hidden in the next one, so the morph starts exactly where the travel ended (s2v
        starts a morph from the rest pose, not from where an animation left the element)."""
        V = self.V
        scr = (0.0, 0.0, 1.0, (V.safe[0] + V.safe[2]) / 2, (V.safe[1] + V.safe[3]) / 2)
        tv = {}
        n = len(V.beats)
        for i, b in enumerate(V.beats):
            if b.scene_first and self.kinds[i] != "morph":
                tv = {}
            for p in parts[i]:
                if tv.get(p["uid"]):
                    p["pid"] += "t%d" % tv[p["uid"]]
            for p in parts[i]:
                if p["t"] == "path":
                    continue
                tr = [e for e in b.ev.get(p["uid"], []) if e["kind"] == "travel"]
                if not tr:
                    continue
                cam = scr if p["screen"] else self.cams[i]
                pts = [self.C(cam, q) for q in tr[-1]["pts"]]
                S = pts[0]
                end = _copy_part(p)
                _shift_part(p, S[0] - p["cx"], S[1] - p["cy"])
                p["travel"] = dict(rel=[(q[0] - S[0], q[1] - S[1]) for q in pts], ev=tr[-1], end=end, S=S)
                if i + 1 < n and self.kinds[i + 1] == "morph":
                    tv[p["uid"]] = tv.get(p["uid"], 0) + 1

    # ---------------------------------------------------------------- morph pairs
    def pair(self, i, parts):
        V = self.V
        A, B = parts[i - 1], parts[i]
        b, pb = V.beats[i], V.beats[i - 1]
        T = self.T[i]
        N = max(1, _jr(T * V.fps))
        cam_move = self.camchg[i]
        apid = {p["pid"]: p for p in A}
        bpid = {p["pid"]: p for p in B}
        Amap, Bmap = _lmap(A), _lmap(B)
        # after a travel: the new element starts from the END (a ghost there in A); the old one is hidden in B
        for p in [q for q in A if q.get("travel") and not q.get("ghost") and not q.get("copy")]:
            q = next((x for x in B if x["uid"] == p["uid"] and not x.get("copy") and x["pid"] != p["pid"]), None)
            if q is None or q["pid"] in apid:
                continue
            g = _copy_part(p["travel"]["end"])
            g.update(pid=q["pid"], ghost=True, bridge=True, op=q["op"], inner=True, istatic="opacity:0;")
            g.pop("travel", None)
            g.pop("rings", None)
            A.append(g)
            apid[g["pid"]] = g
            c = _copy_part(p)
            c.pop("travel", None)
            c.pop("ianim", None)
            c.update(copy=True, inner=True, istatic="opacity:0;")
            for k in c.get("kids", ()):
                k.pop("lay", None)
                k.pop("canim", None)
            B.append(c)
            bpid[c["pid"]] = c
        # parts that ended this beat hidden by their own animation (a timed exit, a timed erase, a swept line): the
        # next morph draws B's copy only, so a hidden copy in B keeps them hidden (their rest pose is visible)
        for p in A:
            if p["pid"] in bpid or p.get("ghost") or not (p.get("endhidden") or p["uid"] in self.sweeps[i - 1]):
                continue
            c = _copy_part(p)
            c.update(copy=True)
            _hide_part(c)
            B.append(c)
            bpid[c["pid"]] = c
        # leaving parts: a copy in B at opacity 0 (drawn in B's clip, at its stacking place)
        bvis = {u: s for u, s in b.snap.items() if s["visible"]}
        for p in A:
            if p["pid"] in bpid or p.get("ghost") or p.get("copy"):
                continue
            u = p["uid"]
            ex = next((e for e in self.events(b, p) if e["kind"] == "exit"), None)
            # re-render the old state with B's camera so it rides the camera while it fades (a line between objects
            # still on screen in B follows them to where they are in B)
            if p["t"] == "path" and self.obj[u].kind == "line":
                snap = dict(pb.snap)
                snap.update({k: v for k, v in bvis.items() if k != u})
                c = self.part(pb, u, self.cams[i], snapshot=snap)
            else:
                c = self.part_any(pb, u, self.cams[i])
            if c is None:
                continue
            c["pid"] = p["pid"]
            if "newver" in p:
                c["newver"] = p["newver"]
            if c["t"] == "unit":
                # parts that went on to another place in B leave it at once (they glide there on their own)
                c["kids"] = [k for k in c["kids"] if k["uid"] not in Bmap]
            elif u in Bmap and Bmap[u][1] is not None:
                # joined a group: it continues inside the group's element from this exact pose; this copy is hidden
                c["op"] = p["op"]
                c["copy"] = True
                c["inner"] = True
                c["istatic"] = "opacity:0;"
                B.append(c)
                bpid[c["pid"]] = c
                continue
            # it moves (the camera, or the things it hangs on): it travels with them, on the transition's own ease
            # and window, and fades on the way; a still one fades fast where it is
            moving = cam_move or _moved(p, c)
            c["op"] = 0.0
            c["copy"] = True
            c["ease"] = None if moving else "power2.out"
            if ex:
                if ex["to"] is not None:
                    c["delay"] = ex["delay"]
                    tgt = self.target_point(b, ex["to"], self.cams[i])
                    _scale_part(c, 0.15)
                    _move_part(c, tgt)
                    c["ease"] = "power3.in"
                    c["op"] = 0.0
                elif moving and ex["delay"] > 1e-3:
                    # a delay would hold it at the old place while everything else moves (s2v delays the whole
                    # track): it rides the morph whole and leaves during the hold, by its own animation
                    c["op"] = p["op"]
                    c["endhidden"] = True
                    t0 = T + ex["delay"]
                    if c["t"] == "path":
                        if ex["how"] == "erase":
                            c["tdraw"] = self.dash_anim([(t0, 1.0), (t0 + 0.6, 0.0)], c, ease="inout")
                        else:
                            c["sanim"] = self.paint_fade(t0, 0.35, 1.0, 0.0)
                    else:
                        self.inner_fade(c, t0, 0.35, 1.0, 0.0, pop=ex["how"] == "shrink")
                    b.media_need = max(b.media_need, ex["delay"] + 0.7)
                else:
                    if not moving:
                        c["delay"] = ex["delay"]
                    if ex["how"] == "shrink":
                        _scale_part(c, 0.2)
                        c["ease"] = c["ease"] if moving else "power3.in"
                    elif ex["how"] == "drop":
                        _shift_part(c, 0, 0.06 * V.H)
                        c["ease"] = c["ease"] if moving else "power2.in"
                    elif ex["how"] == "erase" and c["t"] == "path":
                        c["op"] = p["op"]
                        c["drawn"] = 0.0
                        self.drawable.add(u)
            elif p.get("t") == "text" and u in bpid_uids(B) and c["t"] == "text":
                # the old text of a changed text: it fades out fast (expo.out over the whole transition: 6% left at
                # 40%); the new one waits (power3.in from 30% + 15%): never both at once
                c["ease"] = "expo.out"
            if c["t"] == "path" and u in self.drawable and not c.get("tdraw"):
                c["drawn"] = c.get("drawn", 1) if c["op"] > 0 else p["drawn"]
            if p.get("travel"):
                # it travelled in A: A's element rests at the START (its travel runs on the inner layer), so a copy
                # with the same id would fly back over the route while it fades. The copy gets its own id and starts
                # from a ghost at the travel's END; the old element stays where it is, hidden
                c["pid"] = p["pid"] + "x"
                g = _copy_part(p["travel"]["end"])
                g.update(pid=c["pid"], ghost=True, bridge=True, op=p["op"], inner=True, istatic="opacity:0;")
                g.pop("travel", None)
                g.pop("rings", None)
                A.append(g)
                apid[g["pid"]] = g
                h = _copy_part(p)
                h.pop("travel", None)
                h.pop("ianim", None)
                h.update(copy=True, inner=True, istatic="opacity:0;")
                B.append(h)
                bpid[h["pid"]] = h
            B.append(c)
            bpid[c["pid"]] = c
        # entering parts: a ghost in A at opacity 0, where B's pose sits under A's camera (it rides the camera in)
        for p in list(B):
            if p["pid"] in apid or p.get("copy"):
                continue
            u = p["uid"]
            e = next((x for x in self.events(b, p) if x["kind"] == "enter"), None)
            if p["t"] != "unit" and u in Amap and Amap[u][1] is not None:
                # left a group: it starts exactly where it was drawn inside the group
                g = _copy_part(Amap[u][0])
                g.update(pid=p["pid"], ghost=True, op=p["op"], inner=True, istatic="opacity:0;")
                g.pop("lay", None)
                g.pop("canim", None)
                A.append(g)
                apid[g["pid"]] = g
                continue
            if p["t"] == "unit" and any(k["uid"] in Amap for k in p["kids"]):
                # a group made of (or joined by) objects already on screen: they glide into it from where they were
                g = _copy_part(p)
                g["ghost"], g["joined"], g["inner"], g["istatic"] = True, True, True, "opacity:0;"
                g.pop("rings", None)
                known = [k for k in p["kids"] if k["uid"] in Amap]
                dx = sum(Amap[k["uid"]][0].get("cx", k.get("cx", 0)) - k.get("cx", 0) for k in known) / len(known)
                dy = sum(Amap[k["uid"]][0].get("cy", k.get("cy", 0)) - k.get("cy", 0) for k in known) / len(known)
                g["cx"], g["cy"] = g["cx"] + dx, g["cy"] + dy
                g["kids"] = [_copy_part(Amap[k["uid"]][0]) for k in known]
                A.append(g)
                apid[g["pid"]] = g
                continue
            g = self.old_pose(i, p)
            g["ghost"] = True
            g.pop("travel", None)
            moving = _moved(g, p)
            if p.get("rever") and p["uid"] in self.sweeps[i - 1]:
                # a swept line takes its new colour: B's copy is drawn from frame 0, over the sweep that drew it
                g.update(op=p["op"], hidepath=True)
                A.append(g)
                apid[g["pid"]] = g
                continue
            if p.get("newver"):
                # a changed text: the new text starts where the old one was (same size), hidden on its inner layer,
                # and fades in from 50% of the transition, after the old one has gone
                g["op"] = p["op"]
                old = next((q for q in A if q["uid"] == u and not q.get("ghost") and q["t"] == p["t"]), None)
                if p["t"] == "path":
                    if old is not None and self.moved_part(A, p):
                        g["pts"] = old["pts"]
                    g["drawn"] = 0.0
                    self.drawable.add(u)
                    p["ease"] = None if cam_move else "power2.inOut"
                else:
                    if old is not None:
                        if p["t"] == "text" and old.get("size") and p.get("size"):
                            _scale_part(g, old["size"] / p["size"])
                        _move_part(g, (old["cx"], old["cy"]))
                    g["op"] = 0.0
                    p["ease"] = "power3.in"
                    if not cam_move:
                        p["delay"] = round(0.3 * T, 3)
                A.append(g)
                apid[g["pid"]] = g
                continue
            how = e["how"] if e else "fade"
            delay = e["delay"] if e else 0.0
            if cam_move and delay <= 0.25:
                delay = 0.0     # a stagger: it comes in with the camera move rather than after it
            frm = e["frm"] if e else None
            g["op"] = 0.0
            if p["t"] == "path":
                if how == "draw":
                    spec = self.timed_spec(b, p, e)
                    if spec is None and cam_move and delay > 1e-3:
                        spec = dict(t0=T + delay, dur=0.6, ease="inout")     # a draw that waits: in the hold
                    if spec is not None:
                        # drawn by its own animation in the hold: the element rides the morph whole, hidden
                        g.update(op=p["op"], hidepath=True)
                        g.pop("drawn", None)
                        p["tdraw_req"] = spec
                        p["ease"] = None
                    else:
                        g["op"] = p["op"]
                        g["drawn"] = 0.0
                        p["drawn"] = p.get("drawn", 1.0)
                        self.drawable.add(u)
                        p["ease"] = None if (cam_move or moving) else "power2.inOut"
                        if delay and not cam_move:
                            p["delay"] = round(delay, 3)
                elif cam_move and delay > 1e-3:
                    g.update(op=p["op"], hidepath=True)
                    p["sanim"] = self.paint_fade(T + delay, 0.35, 0.0, 1.0)
                    p["shidden"] = True
                    p["ease"] = None
                else:
                    p["ease"] = None if (cam_move or moving) else "power2.out"
                    if delay:
                        p["delay"] = round(delay, 3)
                A.append(g)
                apid[g["pid"]] = g
                continue
            if frm is not None:
                src = self.target_point(pb, frm, self.cams[i - 1])
                _scale_part(g, 0.25 if p["t"] != "text" else 0.4)
                _move_part(g, src)
                p["ease"] = "expo.out"
                delay = 0.0 if cam_move else delay
            elif cam_move and delay > 1e-3:
                # an entrance that waits, in a camera move: the element rides the morph hidden (on its inner layer)
                # and comes in during the hold; a delay on the element would hold it at the old place
                g["op"] = p["op"]
                g.update(inner=True, istatic="opacity:0;", hid=True)
                g.pop("ianim", None)
                self.inner_fade(p, T + delay, 0.45 if how == "pop" else 0.4, 0.0, 1.0, pop=how == "pop")
                p["ease"] = None
                b.media_need = max(b.media_need, delay + 0.6)
                delay = 0.0
            else:
                if how == "pop":
                    _scale_part(g, 0.3)
                elif how == "rise":
                    _shift_part(g, 0, 0.022 * V.H)
                elif how == "grow":
                    _grow_part(g, uniform=g["uid"] in self.realtext)
                # in a camera move it rides the transition's ease (its place is the camera's); else its own
                p["ease"] = None if cam_move else _EASE_S2V.get(how, "power2.out")
            if delay:
                p["delay"] = round(delay, 3)
            A.append(g)
            apid[g["pid"]] = g
        # draws and erases of lines that stay on screen (draw() after erase(), erase())
        for p in B:
            if p["t"] == "path" and p["pid"] in apid and not p.get("copy"):
                q = apid[p["pid"]]
                e = next((x for x in b.ev.get(p["uid"], []) if x["kind"] in ("enter", "erase")), None)
                if e is None or q.get("ghost"):
                    continue
                spec = self.timed_spec(b, p, e)
                if spec is None and cam_move and e.get("delay"):
                    spec = dict(t0=T + e["delay"], dur=0.6, ease="inout")
                if spec is not None and e["kind"] == "erase":
                    # undrawn by its own animation in the hold; the element rides the morph drawn
                    spec["erase"] = True
                    p["tdraw_req"] = spec
                    p["endhidden"] = True
                    p["ease"] = None
                    continue
                if q.get("drawn", 1) != p.get("drawn", 1):
                    if e.get("delay") and not cam_move:
                        p["delay"] = e["delay"]
                    p["ease"] = None if cam_move else "power2.inOut"
        # a group hidden or faded on its inner layer cannot paint its own element (the paint would stay visible)
        for q in A + B:
            if q["t"] == "unit" and (q.get("hid") or q.get("xin") or (q.get("endhidden") and q.get("inner"))):
                self.painted.discard(q["uid"])
        # draws wait for entering nodes: a line drawn in the same beat as its endpoints appear starts after them
        # (not in a camera move: a delay would hold the line at the old place while its ends move)
        ent = [p for p in B if p["pid"] not in {q["pid"] for q in A if not q.get("ghost")} and p["t"] != "path"
               and not p.get("copy")]
        if ent and not cam_move:
            for p in B:
                if p["t"] == "path" and apid.get(p["pid"], {}).get("ghost") and apid[p["pid"]].get("drawn") == 0 \
                        and not p.get("tdraw_req"):
                    p["delay"] = round(max(p.get("delay", 0), 0.25 * T + p.get("delay", 0)), 3)

    # ---------------------------------------------------------------- timed draws, exits and entrances
    @staticmethod
    def timed_ev(b, u, kind):
        """Beat b's timed draw (kind "enter") or timed erase ("erase") of uid u, or None."""
        return next((e for e in b.ev.get(u, []) if e["kind"] == kind and e.get("timed")
                     and (kind != "enter" or e.get("how") == "draw")), None)

    def timed_spec(self, b, p, e):
        """How a path part draws or erases by its own animation in beat b: dict(t0, dur, ease) or dict(t0, sync), with
        t0 in seconds from the slide's mount; None for a draw s2v plays with the morph."""
        if e is None or not e.get("timed") or p["t"] != "path" or p.get("dash"):
            return None
        T = self.T[b.n - 1]
        t = e["timed"]
        if t.get("sync") is not None:
            return dict(t0=T + e["delay"], sync=t["sync"])
        return dict(t0=T + e["delay"], dur=t.get("dur") or 0.9, ease=t.get("ease") or "inout")

    def old_pose(self, i, p):
        """B's part p as the outgoing keyframe's camera draws it: the pose an entering element's ghost takes, so it
        rides the camera in with everything else. A line takes its ends from where they were in A."""
        V = self.V
        ca, cb = self.cams[i - 1], self.cams[i]
        g = _copy_part(p)
        u = p["uid"]
        if p["t"] == "path" and u in self.obj and self.obj[u].kind == "line" and not p.get("screen"):
            b, pb = V.beats[i], V.beats[i - 1]
            snap = dict(b.snap)
            snap.update({k: v for k, v in pb.snap.items() if v["visible"] and k != u})
            try:
                q = self.part(b, u, ca, snapshot=snap)
            except KeyError:
                q = None
            if q is not None and len(q["pts"]) == len(p["pts"]):
                (a0, a1), (b0, b1) = (q["pts"][0], q["pts"][-1]), (p["pts"][0], p["pts"][-1])
                flip = any((a1[k] - a0[k]) * (b1[k] - b0[k]) < 0 and abs(a1[k] - a0[k]) > 3 and abs(b1[k] - b0[k]) > 3
                           for k in (0, 1))
                if not flip:
                    g["pts"], g["sw"] = q["pts"], q["sw"]
                    return g
        return _recam(g, cb, ca)

    def dash_anim(self, keys, p, ease=None, steps=24):
        """A path drawn by its own stroke-dashoffset animation (pathLength 1), from the slide's mount. keys: (seconds
        from the mount, drawn fraction), linear between them; with ease (inout|out|in|linear) two keys become a
        sampled curve. Returns (animation, rest dashoffset): the rest pose is the first key's (held until it)."""
        if ease is not None and len(keys) == 2:
            (ta, fa), (tb, fb) = keys
            f = _ease_fn(ease)
            keys = [(ta + (tb - ta) * j / steps, fa + (fb - fa) * f(j / steps)) for j in range(steps + 1)]
        L = max(_plen(p), 1.0)
        eps = min(0.5, (p.get("sw") or 4) / L)        # past the round cap: nothing shows at "undrawn"
        # dash 4, gap 8 (pathLength 1): drawn fraction f shows [0, f] with offset 4 - f; drawn whole, the dash runs
        # [-1, 3], past the end, so a morph that scales the line up never shows its end (see html)
        off = lambda fr: 4 + eps if fr <= 1e-4 else (1.0 if fr >= 0.9999 else 4 - fr)
        total = max(keys[-1][0], 1e-3)
        self.kf += 1
        nm = "kvdr%d" % self.kf
        ks = ["0%%{stroke-dashoffset:%s}" % _f4(off(keys[0][1]))]
        ks += ["%.3f%%{stroke-dashoffset:%s}" % (t / total * 100, _f4(off(fr))) for t, fr in keys]
        self.css.append("@keyframes %s{%s}" % (nm, "".join(ks)))
        return ("%s %.4fs linear 0s 1 both" % (nm, total), off(keys[0][1]))

    def paint_fade(self, t0, dur, a, c):
        """A path's stroke (and fill) opacity from a to c over dur s, starting t0 s after the mount (s2v does not
        drive these, so a matched path can fade by itself)."""
        self.kf += 1
        nm = "kvpf%d" % self.kf
        tot = t0 + dur
        e = "cubic-bezier(.33,1,.68,1)" if c > a else "cubic-bezier(.32,0,.67,0)"
        self.css.append("@keyframes %s{0%%{stroke-opacity:%s;fill-opacity:%s}%.3f%%{stroke-opacity:%s;fill-opacity:%s;"
                        "animation-timing-function:%s}100%%{stroke-opacity:%s;fill-opacity:%s}}"
                        % (nm, _f3(a), _f3(a), t0 / tot * 100, _f3(a), _f3(a), e, _f3(c), _f3(c)))
        return "%s %.4fs linear 0s 1 both" % (nm, tot)

    def inner_fade(self, p, t0, dur, a, c, pop=False):
        """A part's inner layer fades from a to c (and pops in or shrinks out) over dur s, t0 s after the mount; its
        rest pose is the start (the morph carries the element; the layer decides whether it shows)."""
        self.kf += 1
        nm = "kvif%d" % self.kf
        tot = t0 + dur
        s0, s1 = (0.3, 1.0) if (pop and c > a) else ((1.0, 0.2) if pop else (1.0, 1.0))
        e = _EASE_CSS["pop"] if (pop and c > a) else ("cubic-bezier(.33,1,.68,1)" if c > a else "cubic-bezier(.32,0,.67,0)")
        sc = lambda v: ("scale:%s;" % _f3(v)) if pop else ""
        self.css.append("@keyframes %s{0%%{opacity:%s;%s}%.3f%%{opacity:%s;%sanimation-timing-function:%s}100%%{opacity:%s;%s}}"
                        % (nm, _f3(a), sc(s0), t0 / tot * 100, _f3(a), sc(s0), e, _f3(c), sc(s1)))
        p["inner"] = True
        p["istatic"] = p.get("istatic", "") + "opacity:%s;" % _f3(a)
        p.setdefault("ianim", []).append("%s %.4fs linear 0s 1 both" % (nm, tot))
        p["xin"] = True

    def fade_css(self, N, f0, f1, a, c, total=None):
        """An opacity ramp from a (until frame f0) to c (from frame f1), frames counted from the slide's mount."""
        fps = self.V.fps
        f1 = max(f1, f0 + 1)
        tot = max(total or f1, f1)
        self.kf += 1
        nm = "kvo%d" % self.kf
        pc = lambda f: "%.3f%%" % (f / tot * 100)
        ks = ["0%%{opacity:%s}" % _f3(a), "%s{opacity:%s;animation-timing-function:ease-in-out}" % (pc(f0), _f3(a)),
              "%s{opacity:%s}" % (pc(f1), _f3(c))]
        if tot > f1:
            ks.append("100%%{opacity:%s}" % _f3(c))
        self.css.append("@keyframes %s{%s}" % (nm, "".join(ks)))
        return "%s %.4fs linear 0s 1 both" % (nm, tot / fps)

    def ecurve(self, i, p):
        """The eased progress s2v gives a matched element in the transition into beat i, per frame from the mount:
        its data-ease, else the transition's ease, over 15-85% (an .out ease: 0-100%), shifted by its data-delay."""
        V = self.V
        N = max(1, _jr(self.T[i] * V.fps))
        m = _re.search(r"ease=(\S+)", self.trs[i] or "")
        ease = p.get("ease") or (m.group(1) if m else "power2.inOut")
        if ease not in _GSAP:
            ease = "power2.inOut"
        a, c = (0.0, 1.0) if ease.endswith(".out") else (0.15, 0.85)
        st, en = _jr(a * N), _jr(c * N)
        ln = max(1, en - st)
        if st + ln > N:
            st = max(0, N - ln)
        d = st + _jr((p.get("delay") or 0) * V.fps)
        return (lambda k: _gsap(ease, (k - d) / ln)), d + ln, N

    def inner(self, i, parts):
        """The parts inside a group's element: s2v draws only B's copy of a matched element, so a part that moves,
        resizes, recolours, fades, appears or leaves inside its group plays that change itself, frame by frame,
        against the group's own morph (same ease and window), from exactly where it was drawn in A."""
        V = self.V
        A, B = parts[i - 1], parts[i]
        apid = {p["pid"]: p for p in A}
        Amap, Bmap = _lmap(A), _lmap(B)
        for U in B:
            if U["t"] != "unit" or U.get("copy"):
                continue
            UA = apid.get(U["pid"])
            if UA is None:
                continue
            f, nend, N = self.ecurve(i, U)
            plain_ghost = UA.get("ghost") and not UA.get("joined") and not UA.get("bridge")
            sx0 = UA["w"] / U["w"] if U["w"] else 1.0
            sy0 = UA["h"] / U["h"] if U["h"] else 1.0
            WA, WB = (UA["cx"], UA["cy"]), (U["cx"], U["cy"])
            uA = UA["op"] if not UA.get("ghost") else U["op"]
            uB = U["op"]
            akids = {k["uid"]: k for k in UA["kids"]}
            ids = {k["uid"] for k in U["kids"]}
            extra = []
            evs = V.beats[i].ev
            rpB, colB = self.root_paint(U), self.common_color(U)
            rpA, colA = (self.root_paint(UA), self.common_color(UA)) if not plain_ghost else (None, None)
            for k in U["kids"]:
                u = k["uid"]
                if rpB is not None and k is rpB and (plain_ghost or rpA is not None):
                    continue          # the element's own paint: s2v morphs it
                src = akids.get(u)
                if src is None and u in Amap and not plain_ghost:
                    src = Amap[u][0]
                if src is None or src["t"] != k["t"]:
                    e = next((x for x in evs.get(u, []) if x["kind"] == "enter"), None)
                    if not plain_ghost:
                        d = _jr((e["delay"] if e else 0) * V.fps)
                        k["lay"] = self.kid_fade(_jr(0.55 * N) + d, N + d, 0.0, min(1.0, k["op"] / uB) if uB > 0 else 1.0,
                                                 pop=bool(e and e["how"] == "pop"))
                    continue
                changed_text = k["t"] == "text" and src["lines"] != k["lines"]
                if changed_text and not plain_ghost:
                    old = _copy_part(src)
                    self.exit_kid(old, UA, U, sx0, sy0, N, 0, _jr(0.4 * N))
                    extra.append(old)
                rows, cols = [], []
                for fr in range(0, nend + 1):
                    e = f(fr)
                    sx, sy = sx0 * (1 - e) + e, sy0 * (1 - e) + e
                    tx = ((src["cx"] + (k["cx"] - src["cx"]) * e) - (WA[0] + (WB[0] - WA[0]) * e)) / sx - (k["cx"] - WB[0])
                    ty = ((src["cy"] + (k["cy"] - src["cy"]) * e) - (WA[1] + (WB[1] - WA[1]) * e)) / sy - (k["cy"] - WB[1])
                    if k["t"] == "text":
                        zA, zB = src["size"], k["size"]
                        gx = gy = (zA + (zB - zA) * e) / zB
                    elif k["t"] == "path":
                        gx = gy = 1.0
                    else:
                        gx = (src["w"] + (k["w"] - src["w"]) * e) / max(k["w"], 1e-6)
                        gy = (src["h"] + (k["h"] - src["h"]) * e) / max(k["h"], 1e-6)
                    gx, gy = gx / sx, gy / sy
                    if plain_ghost:
                        o = k["op"] / uB if uB > 0 else 1.0
                    else:
                        ua = uA + (uB - uA) * e
                        o = (src["op"] + (k["op"] - src["op"]) * e) / ua if ua > 1e-3 else k["op"]
                    o = min(1.0, max(0.0, o))
                    if changed_text and not plain_ghost:
                        ramp = min(1.0, max(0.0, (fr - _jr(0.5 * N)) / max(1, _jr(0.85 * N) - _jr(0.5 * N))))
                        o *= ramp
                    rows.append((fr, tx, ty, gx, gy, o))
                    if not plain_ghost:
                        cols.append((fr, _lerp_cols(src, k, e)))
                if changed_text and not plain_ghost and nend < _jr(0.85 * N):
                    for fr in range(nend + 1, _jr(0.85 * N) + 1):
                        ramp = min(1.0, max(0.0, (fr - _jr(0.5 * N)) / max(1, _jr(0.85 * N) - _jr(0.5 * N))))
                        rows.append((fr, 0.0, 0.0, 1.0, 1.0, min(1.0, k["op"] / uB if uB > 0 else 1.0) * ramp))
                rel = min(1.0, k["op"] / uB) if uB > 0 else 1.0
                if any(abs(r[1]) > 0.3 or abs(r[2]) > 0.3 or abs(r[3] - 1) > 0.004 or abs(r[4] - 1) > 0.004 or abs(r[5] - rel) > 0.01 for r in rows):
                    k["lay"] = self.kid_rows(rows)
                if k["t"] == "text" and colB and colA:
                    cols = []         # the element's colour, inherited: s2v morphs it
                if cols and any(c[1] for c in cols) and not k.get("inner"):
                    k["canim"] = self.kid_cols(cols)
            if not plain_ghost:
                for ak in UA["kids"]:
                    if ak["uid"] in ids or ak["uid"] in Bmap:
                        continue      # still here, or went on to another place (it glides there itself)
                    e = next((x for x in evs.get(ak["uid"], []) if x["kind"] == "exit"), None)
                    d = _jr((e["delay"] if e else 0) * V.fps)
                    old = _copy_part(ak)
                    self.exit_kid(old, UA, U, sx0, sy0, N, d, d + _jr(0.45 * N))
                    extra.append(old)
            if extra:
                U["kids"] = sorted(U["kids"] + extra, key=lambda k: k["order"])

    def exit_kid(self, k, UA, U, sx0, sy0, N, f0, f1):
        """A part of A that is gone in B, kept in B's element at the place that the group's morph carries to where
        it was drawn in A, fading out between frames f0 and f1."""
        k["cx"] = U["cx"] + (k["cx"] - UA["cx"]) / sx0
        k["cy"] = U["cy"] + (k["cy"] - UA["cy"]) / sy0
        if k["t"] != "path":
            _scale_part(k, 1.0 / sx0 if abs(sx0 - sy0) < 1e-3 else 1.0)
        uA = UA["op"] if not UA.get("ghost") else U["op"]
        rel = min(1.0, k["op"] / uA) if uA > 1e-3 else 1.0
        k["exitkid"] = True
        k["lay"] = self.kid_fade(f0, max(f1, f0 + 1), rel, 0.0)
        k["op"] = 0.0

    def kid_rows(self, rows):
        fps = self.V.fps
        tot = max(1, rows[-1][0])
        self.kf += 1
        nm = "kvk%d" % self.kf
        out = []
        for fr, tx, ty, gx, gy, o in rows:
            out.append("%.3f%%{translate:%spx %spx;scale:%s %s;opacity:%s}" % (fr / tot * 100, _f3(tx), _f3(ty), _f4(gx), _f4(gy), _f3(o)))
        self.css.append("@keyframes %s{%s}" % (nm, "".join(out)))
        return "%s %.4fs linear 0s 1 both" % (nm, tot / fps)

    def kid_cols(self, cols):
        fps = self.V.fps
        tot = max(1, cols[-1][0])
        self.kf += 1
        nm = "kvc%d" % self.kf
        out = []
        for fr, c in cols:
            out.append("%.3f%%{%s}" % (fr / tot * 100, ";".join("%s:%s" % kv_ for kv_ in c)))
        self.css.append("@keyframes %s{%s}" % (nm, "".join(out)))
        return "animation:%s %.4fs linear 0s 1 both;" % (nm, tot / fps)

    def kid_fade(self, f0, f1, a, c, pop=False):
        """A part's own fade (and pop) inside its group's element, from opacity a (until frame f0) to c (at f1),
        frames counted from the mount."""
        fps = self.V.fps
        f1 = max(f1, f0 + 1)
        self.kf += 1
        nm = "kvk%d" % self.kf
        pc = lambda f: "%.3f%%" % (f / f1 * 100)
        s0 = "scale:.5;" if pop else ""
        ks = ["0%%{opacity:%s;%s}" % (_f3(a), s0)]
        if f0 > 0:
            ks.append("%s{opacity:%s;%s}" % (pc(f0), _f3(a), s0))
        steps = 8
        for j in range(1, steps + 1):
            t = j / steps
            e = 1 - (1 - t) ** 3 if c > a else t * t
            sc = ("scale:%s;" % _f4(0.5 + 0.5 * (1 - (1 - t) ** 3))) if pop else ""
            ks.append("%s{opacity:%s;%s}" % (pc(f0 + (f1 - f0) * t), _f3(a + (c - a) * e), sc))
        self.css.append("@keyframes %s{%s}" % (nm, "".join(ks)))
        return "%s %.4fs linear 0s 1 both" % (nm, f1 / fps)

    def moved_part(self, A, p):
        q = next((x for x in A if x["uid"] == p["uid"]), None)
        if not q or q["t"] == "path" or p["t"] == "path":
            return False
        return math.hypot(q["cx"] - p["cx"], q["cy"] - p["cy"]) > 4

    def target_point(self, b, t, cam):
        if isinstance(t, Obj):
            s = b.snap.get(t.uid, t.s)
            if s["screen"]:
                V = self.V
                return (s["x"] + (V.safe[0] + V.safe[2]) / 2, s["y"] + (V.safe[1] + V.safe[3]) / 2)
            return self.C(cam, (s["x"], s["y"]))
        return self.C(cam, _pt(t))

    # ---------------------------------------------------------------- media (CSS animations played by s2v)
    def animate(self, i, parts):
        V = self.V
        b = V.beats[i]
        P = parts[i]
        T = self.T[i]
        first = self.kinds[i] != "morph"
        avail = self.avail(i)
        anim = False
        todo = []
        for p in P:
            if p.get("copy") or p.get("ghost"):
                continue
            evs = self.events(b, p)
            todo.append((p, evs, None))
            if p["t"] == "unit":
                wrapped_in = any(e["kind"] == "enter" for e in evs) and first
                for k in p["kids"]:
                    if k["uid"] == p["uid"] or k.get("exitkid"):
                        continue        # the root's own events belong to the whole group
                    kev = [e for e in b.ev.get(k["uid"], []) if e["kind"] in ("pulse", "count", "type", "write", "animate")
                           or (e["kind"] == "enter" and first and not wrapped_in)]
                    if kev:
                        todo.append((k, kev, p))
        for p, evs, unit in todo:
            if first and unit is None and p["t"] == "path" and not p.get("tdraw_req"):
                e = next((x for x in evs if x["kind"] in ("enter", "erase")), None)
                spec = self.timed_spec(b, p, e) if e is not None and (e["kind"] == "erase" or e.get("how") == "draw") else None
                if spec is not None:
                    spec["erase"] = e["kind"] == "erase"
                    p["tdraw_req"] = spec
            for e in evs:
                k = e["kind"]
                if k == "enter" and first and p.get("tdraw_req"):
                    anim = True
                elif k == "enter" and first:
                    self.entrance(p, e, T)
                    anim = True
                elif k == "travel" and p.get("travel"):
                    dur = e["dur"] or max(0.8, min(2.4, avail - e["delay"] - 0.35))
                    p.setdefault("ianim", []).append(self.travel_css(i, p, parts, e, dur))
                    p["inner"] = True
                    b.media_need = max(b.media_need, e["delay"] + dur + 0.3)
                    anim = True
                elif k == "count":
                    dur = e["dur"] or max(0.6, min(1.8, avail - e["delay"] - 0.4))
                    st = T + e["delay"]
                    self.kf += 1
                    nm = "kvc%d" % self.kf
                    self.css.append("@keyframes %s{from{--kvn:%d}to{--kvn:%d}}" % (nm, e["frm"], e["to"]))
                    # kvj: a no-op opacity ramp beside the counter; without it the compose renderer can treat the
                    # custom-property-only animation's states as equal and freeze the number (seen on a 0->20 count)
                    p["count_anim"] = "%s %.3fs cubic-bezier(.33,1,.68,1) %.3fs forwards,kvj %.3fs linear %.3fs forwards" % (nm, dur, st, dur, st)
                    p["count_from"] = e["frm"]
                    b.media_need = max(b.media_need, e["delay"] + dur + 0.4)
                    anim = True
                elif k == "type":
                    cps = e["cps"] or max(14, min(30, len(p["text"]) / max(0.6, avail - e["delay"] - 0.5)))
                    p["type"] = dict(start=T * (0.5 if first else 1) + e["delay"], cps=cps)
                    b.media_need = max(b.media_need, e["delay"] + len(p["text"]) / cps + 0.4)
                    anim = True
                elif k == "write":
                    dur = e["dur"] or _write_dur(self.obj[p["uid"]])
                    p["write"] = dict(start=T * (0.5 if first else 1) + e["delay"], dur=dur)
                    b.media_need = max(b.media_need, e["delay"] + dur + 0.4)
                    anim = True
                elif k == "shake":
                    self.kf += 1
                    nm = "kvs%d" % self.kf
                    s = e["strength"] * (p["z"])
                    kf = ("0%%,100%%{transform:none}15%%{transform:translateX(%gpx)}30%%{transform:translateX(%gpx)}"
                          "45%%{transform:translateX(%gpx)}60%%{transform:translateX(%gpx)}80%%{transform:translateX(%gpx)}"
                          % (-s, s, -s * 0.7, s * 0.5, -s * 0.25)).replace("%%", "%")
                    st = T + e["delay"]
                    self.css.append("@keyframes %s{%s}" % (nm, _shift_kf(kf, st, 0.55)))
                    p.setdefault("ianim", []).append("%s %.3fs linear 0s 1 both" % (nm, st + 0.55))
                    p["inner"] = True
                    anim = True
                elif k == "pulse":
                    tgt = p
                    if p["t"] == "unit":
                        tgt = next((q for q in p["kids"] if q["uid"] == p["uid"]), p)
                    self.put_ring(i, p if unit is None else unit, tgt, e.get("color"), T + e.get("delay", 0), once=True)
                    anim = True
                elif k == "animate":
                    self.kf += 1
                    nm = "kva%d" % self.kf
                    kf = e["kf"]
                    st = (0 if e["start"] == "enter" else T) + e["at"]
                    dur = e["dur"]
                    if not e["loop"] and e["fill"] in ("both", "backwards") and st > 0.001:
                        # no delay: the compose renderer ignores a backwards fill before an animation starts (and shows
                        # the end state during the transition in), so the wait becomes a leading hold in the keyframes
                        kf = _shift_kf(kf, st, dur)
                        dur, st = dur + st, 0.0
                    self.css.append("@keyframes %s{%s}" % (nm, kf))
                    p.setdefault("ianim", []).append("%s %.3fs %s %.3fs %s %s" % (
                        nm, dur, e["ease"], st, "infinite" if e["loop"] else "1", "forwards" if e["fill"] != "none" else "none"))
                    p["inner"] = True
                    anim = True
            if p["t"] in ("html", "svg") and ("animation" in p["markup"] or "<animate" in p["markup"]):
                if any(e["kind"] == "enter" for e in b.ev.get(p["uid"], [])) or self.kinds[i] != "morph":
                    anim = True
                else:
                    p["done"] = True     # its own CSS animations played when it came in: show their end state
                    anim = anim or "infinite" in p["markup"]
            if p.get("ping") and unit is None:
                tgt = p
                if p["t"] == "unit":
                    tgt = next((q for q in p["kids"] if q["uid"] == p["uid"]), p)
                self.put_ring(i, p, tgt, p["ping"].get("color") if isinstance(p["ping"], dict) else None, T)
                anim = True
            if p["t"] == "path" and p.get("flow") and p["op"] > 0.3:
                self.media[i] += self.flow_dots(p, T)
                anim = True
            if p["t"] == "path" and first and p.get("enter_draw"):
                anim = True
            rq = p.get("tdraw_req")
            if p["t"] == "path" and rq and rq.get("sync") is None and not p.get("tdraw"):
                ks = [(rq["t0"], 1.0), (rq["t0"] + rq["dur"], 0.0)] if rq.get("erase") else \
                     [(rq["t0"], 0.0), (rq["t0"] + rq["dur"], 1.0)]
                p["tdraw"] = self.dash_anim(ks, p, ease=rq["ease"])
                if rq.get("erase"):
                    p["endhidden"] = True
            if p.get("tdraw") or p.get("sanim") or p.get("xin") or rq:
                anim = True
        anim = anim or any(q.get("tdraw") or q.get("sanim") or q.get("xin") for q in P)
        # a draw tied to a traveller that did not travel here: it draws over the beat's first second
        for p in P:
            rq = p.get("tdraw_req")
            if p["t"] == "path" and rq and rq.get("sync") is not None and not p.get("tdraw"):
                p["tdraw"] = self.dash_anim([(rq["t0"], 0.0), (rq["t0"] + 0.9, 1.0)], p, ease="inout")
        # ambient life: a soft ping on the one thing a long beat is about, when nothing else moves
        if V.ambient and not anim and not first:
            est = self.est_beat(i)
            if est >= 2.6:
                cand = self.focus_parts(i, parts)
                if len(cand) == 1 and cand[0]["t"] in ("box", "icon", "unit"):
                    c = cand[0]
                    if c["t"] == "unit":
                        c = next((q for q in c["kids"] if q["uid"] == c["uid"] and q["t"] == "box"), None)
                    if c is not None:
                        self.put_ring(i, cand[0], c, None, T, soft=True)
                        anim = True
        b.anim = anim or bool(self.media[i])

    def focus_parts(self, i, parts):
        b = self.V.beats[i]
        if b.focus:
            ps = [p for p in parts[i] if (p["uid"] in b.focus or any(k["uid"] in b.focus for k in p.get("kids", ())))
                  and not p.get("copy") and not p.get("ghost")]
        else:
            ps = [p for p in parts[i] if not p.get("copy") and not p.get("ghost") and any(
                e["kind"] in ("enter", "style", "move", "travel") for e in self.events(b, p))]
        owners = [p for p in ps if not b.snap.get(p["uid"], {}).get("layer_of")]
        return owners

    def entrance(self, p, e, T):
        """Scene-first beats (no morph in): entrances play as CSS animations on a wrapper."""
        how = e["how"]
        d = T + e["delay"]
        if p["t"] == "path":
            if how == "draw":
                p["enter_draw"] = "kv-draw .9s %s %.3fs forwards" % (_EASE_CSS["draw"], d)
            else:
                p["wrap"] = "kv-fade .5s %s %.3fs forwards" % (_EASE_CSS["fade"], d)
            return
        nm = {"pop": "kv-pop", "rise": "kv-rise", "grow": "kv-grow", "fade": "kv-fade", "type": "kv-fade",
              "write": "kv-fade", "draw": "kv-fade"}.get(how, "kv-rise")
        if how in ("type", "write"):
            return
        dur = {"kv-pop": 0.6, "kv-rise": 0.7, "kv-grow": 0.7, "kv-fade": 0.5}[nm]
        if nm == "kv-grow" and p["t"] == "unit" and p["uid"] in self.realtext:
            nm, dur = "kv-pop", 0.6
        p["wrap"] = "%s %.2fs %s %.3fs forwards" % (nm, dur, _EASE_CSS.get(how, _EASE_CSS["rise"]), d)
        if nm == "kv-grow":
            p["wrap_origin"] = (p["cx"], p["cy"] + p["h"] / 2)
        else:
            p["wrap_origin"] = (p["cx"], p["cy"])

    def travel_css(self, i, p, parts, e, dur):
        """The route as an offset on the inner layer from the slide's mount: 0 (the START, its rest pose here) until
        the hold reaches the travel's delay, then along the route to the END, where it stays. Lines drawn with it
        (travel(..., draw=)) get dash keyframes at the same moments, so their tip is on the traveller every frame."""
        rel = p["travel"]["rel"]
        t0 = self.T[i] + e["delay"]
        f = _ease_fn(e["ease"])
        L = [0.0]
        for a, c in zip(rel, rel[1:]):
            L.append(L[-1] + math.hypot(c[0] - a[0], c[1] - a[1]))
        tot = L[-1] or 1.0
        S = p["travel"].get("S", (p.get("cx", 0.0), p.get("cy", 0.0)))
        route = [(S[0] + q[0], S[1] + q[1]) for q in rel]
        # the lines drawn along: each covers the stretch of route between the points nearest its two ends
        syn = []
        for u in e.get("draw") or []:
            q = next((x for x in parts[i] if x["uid"] == u and x["t"] == "path" and not x.get("copy")
                      and not x.get("ghost")), None)
            if q is None or not q.get("tdraw_req") or q["tdraw_req"].get("sync") is None:
                continue
            lp = _poly(q)
            s0 = _route_at(route, L, lp[0])
            s1 = _route_at(route, L, lp[-1], after=s0)
            syn.append((q, s0, s1))
        marks = {j / 48 * tot for j in range(49)} | set(L)
        for _, s0, s1 in syn:
            marks |= {s0, s1}
        marks = sorted(m for m in marks if 0 <= m <= tot)
        keys = [(0.0, 0.0, 0.0)]
        if t0 > 1e-6:
            keys.append((t0, 0.0, 0.0))
        times = []
        j = 0
        for d in marks:
            while j < len(L) - 2 and L[j + 1] < d:
                j += 1
            seg = (L[j + 1] - L[j]) or 1.0
            t = min(1.0, max(0.0, (d - L[j]) / seg))
            a, c = rel[j], rel[j + 1]
            tm = t0 + (_inv(f, d / tot) if 0 < d < tot else d / tot) * dur
            times.append((tm, d))
            keys.append((tm, a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t))
        keys[-1] = (t0 + dur, rel[-1][0], rel[-1][1])
        total = t0 + dur
        self.kf += 1
        nm = "kvt%d" % self.kf
        self.css.append("@keyframes %s{%s}" % (nm, "".join("%.3f%%{translate:%spx %spx}" % (k[0] / total * 100, _f3(k[1]), _f3(k[2]))
                                                            for k in keys)))
        for q, s0, s1 in syn:
            span = max(s1 - s0, 1e-6)
            dk = [(0.0, 0.0)] + ([(t0, 0.0)] if t0 > 1e-6 else []) + \
                 [(tm, min(1.0, max(0.0, (d - s0) / span))) for tm, d in times]
            dk[-1] = (total, 1.0)
            q["tdraw"] = self.dash_anim(dk, q)
        return "%s %.4fs linear 0s 1 both" % (nm, total)

    def put_ring(self, i, owner, tgt, color, T, soft=False, once=False):
        """A ring goes inside the element it rings when it can (a group, a box, an icon): one media host instead of two
        overlapping ones (the fast renderer refuses two overlapping hosts on one slide)."""
        if owner["t"] in ("unit", "box", "icon"):
            owner.setdefault("rings", []).append((tgt, color, T, soft, once))
        else:
            self.media[i].append(self.ring(tgt, color, T, soft=soft, once=once))

    def ring(self, p, color, T, soft=False, once=False, origin=(0.0, 0.0)):
        if p["t"] == "path":
            return ""
        col = _col(color) if color else _col("accent")
        w, h = p["w"], p["h"]
        cx, cy = p["cx"], p["cy"]
        r = p.get("radius", min(w, h) * 0.2) if p["t"] == "box" else min(w, h) * 0.5
        bw = max(3, 4 * p["z"])
        rings = []
        for k in range(2):
            rings.append('<div class="kvr-i" style="border:%gpx solid %s;border-radius:%gpx;animation:kv-ping %ss cubic-bezier(.2,.6,.35,1) %.2fs %s"></div>'
                         % (bw, col, r, "2.4" if soft else "1.6", T + 0.1 + k * (1.2 if soft else 0.8), "1" if once else "infinite"))
        return ('<div class="kvr" style="left:%gpx;top:%gpx;width:%gpx;height:%gpx;%s">%s</div>'
                % (_r(cx - w / 2 - origin[0]), _r(cy - h / 2 - origin[1]), _r(w), _r(h), "--kvo:.35" if soft else "--kvo:.6", "".join(rings)))

    def rings_in(self, p, origin):
        return "".join(self.ring(t, c, T, soft=s, once=o, origin=origin) for t, c, T, s, o in p.get("rings", ()))

    def flow_dots(self, p, T):
        f = p["flow"]
        pts = _poly(p)
        if f.get("reverse"):
            pts = pts[::-1]
        L = [0.0]
        for a, c in zip(pts, pts[1:]):
            L.append(L[-1] + math.hypot(c[0] - a[0], c[1] - a[1]))
        tot = L[-1]
        if tot < 20:
            return []
        n = max(1, int(f["n"]))
        period = max(0.6, tot / (260 * p["z"] * f["speed"]))
        self.kf += 1
        nm = "kvf%d" % self.kf
        S = pts[0]
        fr = []
        for k, (q, l) in enumerate(zip(pts, L)):
            pc = l / tot * 100
            o = 1 if 8 < pc < 92 else 0
            fr.append("%.2f%%{translate:%.1fpx %.1fpx;opacity:%d}" % (pc, q[0] - S[0], q[1] - S[1], o))
        if len(pts) == 2:
            a, c = pts
            fr = ["0%%{translate:0 0;opacity:0}", "10%%{opacity:1}", "90%%{opacity:1}",
                  "100%%{translate:%.1fpx %.1fpx;opacity:0}" % (c[0] - a[0], c[1] - a[1])]
            fr = [x.replace("%%", "%") for x in fr]
        self.css.append("@keyframes %s{%s}" % (nm, "".join(fr)))
        r = max(5, p["sw"] * 1.25)
        col = _col(f["color"]) if f.get("color") else _col("accent")
        out = []
        for k in range(n):
            out.append('<div class="kvd" style="left:%gpx;top:%gpx;width:%gpx;height:%gpx"><div class="kvd-i" style="background:%s;'
                       'box-shadow:0 0 %gpx %s;animation:%s %.2fs linear %.2fs infinite"></div></div>'
                       % (_r(S[0] - r), _r(S[1] - r), _r(2 * r), _r(2 * r), col, _r(r * 1.6), col, nm, period,
                          T - period * k / n))
        return out

    # ---------------------------------------------------------------- timing
    def avail(self, i):
        b = self.V.beats[i]
        if b.say:
            return max(0.6, _line_secs(b.say) - self.T[i])
        return b.hold if b.hold else 1.2

    def est_beat(self, i):
        b = self.V.beats[i]
        T = self.T[i]
        need = max(getattr(b, "media_need", 0), b.hold or 0)
        if b.say:
            return max(_line_secs(b.say), T + max(need, 0.35))
        return T + max(need, b.hold or 1.2)

    def min_hold(self, i):
        """data-duration: silent beats always; narrated beats only when effects or a short line need it."""
        b = self.V.beats[i]
        T = self.T[i]
        need = getattr(b, "media_need", 0)
        last = i == len(self.V.beats) - 1
        if b.say:
            if self.V.silent:
                h = max(_line_secs(b.say) - T, 0.5, need, b.hold or 0)
            else:
                h = max(need, b.hold or 0)
                if _line_secs(b.say) - T < 0.6:
                    h = max(h, 0.6)
                if last:
                    h = max(h, 1.6)
                if h <= 0:
                    return None
            return round(h, 2)
        h = max(b.hold if b.hold else 1.2, need)
        if last:
            h = max(h, 1.6)
        return round(h, 2)

    # ---------------------------------------------------------------- emit
    def emit(self, parts, path):
        V = self.V
        L = V.look
        n = len(V.beats)
        secs = []
        takes = 0
        for i, b in enumerate(V.beats):
            attrs = []
            if i + 1 < n:
                attrs.append('data-transition="%s"' % self.trs[i + 1])
            h = self.min_hold(i)
            if h is not None:
                attrs.append('data-duration="%s"' % _f(h))
            if b.say and not V.silent:
                attrs.append('data-say="%s"' % _h.escape(b.say.strip(), quote=True))
                first_say = not any(V.beats[j].say for j in range(V.scenes[b.scene]["first"], i))
                if first_say:
                    attrs.append("data-take")
                    takes += 1
            sfx = self.sfx_of(i)
            if sfx and not V.silent:
                attrs.append('data-sfx="%s"' % sfx)
            body = []
            if L.texture:
                body.append('<div data-id="kvbg" class="kvbg"></div>')
            ps = sorted(parts[i], key=lambda p: p["order"])
            inner = []
            ring_html = self.media[i]
            # media hosts: after a morph, each animated element is its own (s2v then renders it frame by frame inside
            # the morph too); after a cut, fade or zoom nothing is matched, and one host for the slide keeps
            # entrances that overlap from making the fast renderer refuse the slide
            each = i > 0 and self.kinds[i] == "morph" and any(
                k.get("lay") or k.get("canim") for q in ps if q["t"] == "unit" for k in q["kids"])
            for p in ps:
                s = self.html(p)
                inner.append(_media(s) if each else s)
            ring_html = [(_media(x) if each else x) for x in ring_html if x]
            media = ' data-media data-media-start="enter"' if (b.anim and not each) else ""
            body.append('<div class="kvm"%s>\n%s%s\n</div>' % (media, "\n".join(inner), ("\n" + "\n".join(ring_html)) if ring_html else ""))
            secs.append('<section data-slide class="kvs"%s>\n%s\n</section>' % ((" " + " ".join(attrs)) if attrs else "", "\n".join(body)))
        self.takes = takes
        css = self.deck_css()
        root = 'data-width="%d" data-height="%d" data-fps="%d" data-background="%s"' % (V.W, V.H, V.fps, L.roles["bg"])
        if V.music and not V.silent:
            root += ' data-music="%s"' % _h.escape(V.music, quote=True)
        if V.voice and not V.silent:
            root += ' data-voice="%s"' % _h.escape(V.voice, quote=True)
        doc = ('<!doctype html>\n<html><head><meta charset="utf-8"><link rel="stylesheet" href="fonts/fonts.css">\n<style>\n%s\n</style></head>\n'
               '<body><main data-deck %s>\n%s\n</main></body></html>\n' % (css, root, "\n".join(secs)))
        d = os.path.dirname(path)
        if d:
            os.makedirs(d, exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(doc)
        return doc

    def sfx_of(self, i):
        V = self.V
        b = V.beats[i]
        if b.sfx == "none" or b.sfx is False:
            return None
        if b.sfx:
            return b.sfx
        for es in b.ev.values():
            for e in es:
                if e.get("sfx"):
                    return e["sfx"]
        if getattr(b, "travel_sfx", None):
            return b.travel_sfx
        if V.sfx_auto and i > 0 and b.scene_first and self.kinds[i] != "morph":
            return "swoosh-soft"
        return None

    def deck_css(self):
        V, L = self.V, self.V.look
        R = L.roles
        tex = []
        for t in L.texture:
            if t == "dots":
                tex.append(("radial-gradient(%s 2px,transparent 2.5px)" % mix(R["bg"], R["ink"], 0.13), "44px 44px"))
            elif t == "grid":
                c = mix(R["bg"], R["ink"], 0.07)
                tex.append(("linear-gradient(%s 1.5px,transparent 1.5px)" % c, "72px 72px"))
                tex.append(("linear-gradient(90deg,%s 1.5px,transparent 1.5px)" % c, "72px 72px"))
            elif t == "lines":
                tex.append(("linear-gradient(%s 1.5px,transparent 1.5px)" % mix(R["bg"], R["ink"], 0.07), "100% 64px"))
            elif t == "glow":
                tex.append(("radial-gradient(60% 45% at 50% 40%," + mix(R["bg"], R["accent"], 0.14) + ",transparent 70%)", "100% 100%"))
            elif t == "vignette":
                tex.append(("radial-gradient(75% 75% at 50% 50%,transparent 55%," + mix(R["bg"], "#000000", 0.45) + ")", "100% 100%"))
        tex = tex[::-1]
        bgimg = ",".join(t[0] for t in tex)
        bgsize = ",".join(t[1] for t in tex)
        fam = lambda f: "'%s'" % f
        css = [
            ".kvs{background:%s;color:%s;font-family:%s,sans-serif}" % (R["bg"], R["ink"], fam(L.font)),
            ".kvm{position:absolute;left:0;top:0;width:%dpx;height:%dpx}" % (V.W, V.H),
            ".kvbg{position:absolute;left:0;top:0;width:%dpx;height:%dpx;background-image:%s;background-size:%s}" % (V.W, V.H, bgimg or "none", bgsize or "auto"),
            ".k{position:absolute;box-sizing:border-box;margin:0}",
            ".ki{position:absolute;left:0;top:0;width:100%;height:100%;box-sizing:border-box}",
            ".kt{white-space:nowrap;letter-spacing:-.01em;font-kerning:normal}",
            ".kt.mono{letter-spacing:0;font-variant-ligatures:none}",
            ".kn{font-variant-numeric:tabular-nums}",
            ".kl{position:absolute;left:0;top:0;overflow:visible}",
            ".kw{position:absolute;left:0;top:0;width:%dpx;height:%dpx}" % (V.W, V.H),
            ".kvr,.kvd{position:absolute}",
            ".kvr-i{position:absolute;left:0;top:0;width:100%;height:100%;box-sizing:border-box;opacity:0}",
            ".kvd-i{position:absolute;left:0;top:0;width:100%;height:100%;border-radius:50%;opacity:0}",
            ".kc::after{content:counter(kvn)}",
            ".kk{position:absolute}",
            ".kx::after{content:attr(data-t);white-space:pre}",
            ".kc{counter-reset:kvn var(--kvn)}",
            "@property --kvn{syntax:'<integer>';inherits:false;initial-value:0}",
            # rest states are the START (opacity 0 / undrawn), animations fill forwards: the compose renderer shows a
            # slide's rest state during its incoming transition, so a backwards fill would flash the end state
            ".kw{opacity:0}",
            "@keyframes kv-pop{from{opacity:0;scale:.25}to{opacity:1;scale:1}}",
            "@keyframes kv-rise{from{opacity:0;translate:0 %dpx}to{opacity:1;translate:0 0}}" % round(0.025 * V.H),
            "@keyframes kv-fade{from{opacity:0}to{opacity:1}}",
            "@keyframes kv-grow{from{opacity:1;scale:1 0}to{opacity:1;scale:1 1}}",
            "@keyframes kv-draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}",
            "@keyframes kv-ch{to{opacity:1}}",
            "@keyframes kvj{from{opacity:.999}to{opacity:1}}",
            ".kvdone *{animation-delay:-600s!important}",
            "@keyframes kv-ping{0%{scale:1;opacity:var(--kvo,.6)}100%{scale:1.9;opacity:0}}",
            ".hw{display:inline-block;white-space:nowrap;--hw-lean:15deg;mask-image:linear-gradient(calc(90deg + var(--hw-lean)),#000 0 49%,transparent 51%);"
            "mask-size:300% 100%;mask-repeat:no-repeat;mask-position:100% 0;animation:hw-write var(--hw-dur,2s) var(--hw-delay,0s) both}",
            "@keyframes hw-write{0%{mask-position:100% 0;animation-timing-function:cubic-bezier(.3,0,.4,1)}18%{mask-position:84% 0}"
            "22%{mask-position:84% 0;animation-timing-function:cubic-bezier(.3,0,.4,1)}44%{mask-position:56% 0}"
            "48%{mask-position:56% 0;animation-timing-function:cubic-bezier(.3,0,.4,1)}70%{mask-position:27% 0}"
            "74%{mask-position:27% 0;animation-timing-function:cubic-bezier(.3,0,.4,1)}100%{mask-position:0% 0}}",
        ]
        return "\n".join(css + self.css + ([L.css] if L.css else []) + V.css)

    def html(self, p, did=True):
        V = self.V
        if p["t"] == "unit":
            return self.unit_html(p)
        a = ['data-id="%s"' % p["pid"]] if did else []
        if did and p.get("ease") and not p.get("ghost"):
            a.append('data-ease="%s"' % p["ease"])
        if did and p.get("delay"):
            a.append('data-delay="%s"' % _f(p["delay"]))
        if p.get("spin"):
            a.append('data-animate="%s %s"' % ("spin-ccw" if p["spin"] < 0 else "spin", _f(abs(p["spin"]))))
        op = p["op"]
        ops = "" if op >= 0.999 else "opacity:%s;" % _f3(op)
        t = p["t"]
        if t == "path":
            d = _d(p)
            dr = ""
            own = p.get("enter_draw") or p.get("tdraw") or p.get("hidepath")
            if p["uid"] in self.drawable and not own and p.get("drawn", 1) < 0.999:
                # only an undrawn stroke carries data-draw (missing = drawn to s2v): s2v turns every data-draw
                # into a pathLength-1 dash, and the Hyperframes renderer lays that dash out at the unscaled length
                # under non-scaling-stroke, so a fully drawn line the morph scales up (a zoom-out) stopped short
                dr = ' data-draw="%s"' % _f3(p.get("drawn", 1))
            extra = ""
            st = ops
            anims = []
            if p.get("tdraw"):
                # drawn by its own dash animation (pathLength 1), not by s2v's data-draw; a long dash (4) so that a
                # drawn line stays whole while a morph scales it up (see dash_anim)
                extra = ' pathLength="1" stroke-dasharray="4 8"'
                st += "stroke-dashoffset:%s;" % _f4(p["tdraw"][1])
                anims.append(p["tdraw"][0])
            elif p.get("enter_draw"):
                extra = ' pathLength="1" stroke-dasharray="1 2"'
                st += "stroke-dashoffset:1;"
                anims.append(p["enter_draw"])
            if p.get("hidepath") or p.get("shidden"):
                st += "stroke-opacity:0;fill-opacity:0;"
            if p.get("sanim"):
                anims.append(p["sanim"])
            if anims:
                st += "animation:%s;" % ",".join(anims)
            if p.get("dash"):
                st += "stroke-dasharray:%g %g;" % (p["sw"] * 2.2, p["sw"] * 2.2)
            fill = p["fill"] or "none"
            box = "0 0 %d %d" % (V.W, V.H)
            svgst, sw_, sh_ = "", V.W, V.H
            if anims:
                # an animated path is a media host: its own tight box, so two of them on a slide need not overlap
                pts = _poly(p)
                m = p["sw"] + (max(14.0, p["sw"] * 3.6) if p.get("head") else 0) + 4
                x0, y0 = math.floor(min(q[0] for q in pts) - m), math.floor(min(q[1] for q in pts) - m)
                x1, y1 = math.ceil(max(q[0] for q in pts) + m), math.ceil(max(q[1] for q in pts) + m)
                sw_, sh_ = x1 - x0, y1 - y0
                box = "%d %d %d %d" % (x0, y0, sw_, sh_)
                svgst = ' style="left:%dpx;top:%dpx"' % (x0, y0)
            s = ('<svg class="kl"%s width="%d" height="%d" viewBox="%s"><path %s%s%s d="%s" fill="%s" stroke="%s" '
                 'stroke-width="%s" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" style="%s"/></svg>'
                 % (svgst, sw_, sh_, box, " ".join(a), dr, extra, d, fill, p["color"], _f3(p["sw"]), st))
            return self.wrapped(p, s)
        x, y, w, h = p["cx"] - p["w"] / 2, p["cy"] - p["h"] / 2, p["w"], p["h"]
        geo = "left:%spx;top:%spx;width:%spx;height:%spx;" % (_f3(x), _f3(y), _f3(w), _f3(h))
        if t == "box":
            paint = "background:%s;" % (p["fill"] or "transparent")
            if p["stroke"] and p["sw"] > 0:
                paint += "border:%spx solid %s;" % (_f3(p["sw"]), p["stroke"])
            paint += "border-radius:%spx;" % _f3(p["radius"])
            if p.get("glow") and p["fill"]:
                paint += "box-shadow:0 0 %spx %spx %s;" % (_f3(p["w"] * 0.5), _f3(p["w"] * 0.08), _alpha(p["fill"], 0.45))
            s = self.shell(p, a, geo, ops, paint, "")
        elif t == "text":
            s = self.text_html(p, a, geo, ops)
        elif t == "icon":
            line, _, fill = ICONS[p["name"]].partition("*")
            svg = ('<svg viewBox="0 0 100 100" width="100%%" height="100%%" style="overflow:visible;display:block"><g fill="none" stroke="currentColor" '
                   'stroke-width="7" stroke-linecap="round" stroke-linejoin="round">%s</g><g fill="currentColor">%s</g></svg>' % (line, fill))
            s = self.shell(p, a, geo, ops, "color:%s;" % p["color"], svg)
        elif t == "img":
            if p.get("inner"):
                s = self.shell(p, a, geo, ops, "border-radius:%spx;overflow:hidden;" % _f3(p["radius"]),
                               '<img src="%s" style="width:100%%;height:100%%;object-fit:cover;display:block">' % _h.escape(p["src"]))
            else:
                s = '<img %s class="k" src="%s" style="%s%sobject-fit:cover;border-radius:%spx">' % (" ".join(a), _h.escape(p["src"]), geo, ops, _f3(p["radius"]))
        elif t == "html":
            s = self.shell(p, a, geo, ops, "", '<div%s style="width:%spx;height:%spx;transform:scale(%s);transform-origin:0 0">%s</div>'
                           % (' class="kvdone"' if p.get("done") else "", _f3(w / p["z"]), _f3(h / p["z"]), _f3(p["z"]), p["markup"]))
        elif t == "svg":
            s = self.shell(p, a, geo, ops, "", '<svg%s viewBox="%s" width="100%%" height="100%%" style="overflow:visible;display:block">%s</svg>'
                           % (' class="kvdone"' if p.get("done") else "", p["viewbox"], p["markup"]))
        else:
            raise KvError("internal: unknown part %r" % t)
        return self.wrapped(p, s)

    def unit_html(self, p):
        """A group: one matched element (its frame), a stage inside it (travel, shake, animate on the group), and its
        parts placed relative to the frame, without data-ids. A part that changes inside the group carries its own
        animation on a layer (.kk): place and size against the group's morph, opacity; colours on its paint."""
        a = ['data-id="%s"' % p["pid"]]
        if p.get("ease") and not p.get("ghost"):
            a.append('data-ease="%s"' % p["ease"])
        if p.get("delay"):
            a.append('data-delay="%s"' % _f(p["delay"]))
        if p.get("spin"):
            a.append('data-animate="%s %s"' % ("spin-ccw" if p["spin"] < 0 else "spin", _f(abs(p["spin"]))))
        x0, y0, w, h = p["cx"] - p["w"] / 2, p["cy"] - p["h"] / 2, p["w"], p["h"]
        real = p["uid"] in self.realtext
        st = "left:%spx;top:%spx;width:%spx;height:%spx;" % (_f3(x0), _f3(y0), _f3(w), _f3(h))
        if p["op"] < 0.999:
            st += "opacity:%s;" % _f3(p["op"])
        if real and p.get("fs"):
            st += "font-size:%spx;" % _f3(p["fs"])
        uop = p["op"]
        # the root shape paints the element itself and one text colour is set on it: s2v then morphs those colours
        # (and the radius and border) itself, with no animation inside the group
        rp, col = self.root_paint(p), self.common_color(p)
        if rp is not None:
            st += "background:%s;" % (rp["fill"] or "transparent")
            if rp["stroke"] and rp["sw"] > 0:
                st += "border:%spx solid %s;" % (_f3(rp["sw"]), rp["stroke"])
            st += "border-radius:%spx;" % _f3(rp["radius"])
            if rp.get("glow") and rp["fill"]:
                st += "box-shadow:0 0 %spx %spx %s;" % (_f3(rp["w"] * 0.5), _f3(rp["w"] * 0.08), _alpha(rp["fill"], 0.45))
            bw = rp["sw"] if (rp["stroke"] and rp["sw"] > 0) else 0.0
            x0, y0 = x0 + bw, y0 + bw
        if col:
            st += "color:%s;" % col
        out = []
        for k in p["kids"]:
            if rp is not None and k is rp:
                continue
            kc = _copy_part(k)
            if col and kc["t"] == "text":
                kc["color"] = "inherit"
            _shift_part(kc, -x0, -y0)
            if kc.get("wrap_origin"):
                kc["wrap_origin"] = (kc["wrap_origin"][0] - x0, kc["wrap_origin"][1] - y0)
            rel = min(1.0, kc["op"] / uop) if uop > 1e-3 else kc["op"]
            kc["op"] = 1.0
            s = self.html(kc, did=False)
            if kc.get("canim"):
                s = s.replace('style="', 'style="' + kc["canim"], 1)
            if rel < 0.999 or kc.get("lay"):
                # the layer is the part's own box (a tight region for the fast renderer), turning about its centre
                bx = _pbox(kc)
                if kc["t"] == "text":
                    bx = (kc["cx"] - kc["w"] * 0.56 - kc["size"] * 0.15, bx[1], kc["cx"] + kc["w"] * 0.56 + kc["size"] * 0.15, bx[3])
                kc2 = _copy_part(k)
                if col and kc2["t"] == "text":
                    kc2["color"] = "inherit"
                _shift_part(kc2, -x0 - bx[0], -y0 - bx[1])
                if kc2.get("wrap_origin"):
                    kc2["wrap_origin"] = (kc2["wrap_origin"][0] - x0 - bx[0], kc2["wrap_origin"][1] - y0 - bx[1])
                kc2["op"] = 1.0
                s = self.html(kc2, did=False)
                if kc.get("canim"):
                    s = s.replace('style="', 'style="' + kc["canim"], 1)
                ls = "left:%spx;top:%spx;width:%spx;height:%spx;" % (_f3(bx[0]), _f3(bx[1]), _f3(max(1, bx[2] - bx[0])), _f3(max(1, bx[3] - bx[1])))
                if rel < 0.999:
                    ls += "opacity:%s;" % _f3(rel)
                if kc.get("lay"):
                    ls += "animation:%s;" % kc["lay"]
                s = '<div class="kk" style="%s">%s</div>' % (ls, s)
            out.append(s)
        inner = "".join(out) + self.rings_in(p, (x0, y0))
        if not real:
            inner = _re.sub(r">([^<>]*[^<>\s][^<>]*)<", lambda m: '><span class="kx" data-t="%s"></span><' % m.group(1), inner)
        ist = p.get("istatic", "")
        if p.get("ianim"):
            ist += "animation:%s;" % ",".join(p["ianim"])
        s = '<div %s class="k kg" style="%s"><div class="ki" style="%s">%s</div></div>' % (" ".join(a), st, ist, inner)
        return self.wrapped(p, s)

    def root_paint(self, U):
        """The root shape of a group (a node's circle, a cell's box), when it can paint the group's element itself:
        never for a group that ever travels, shakes or is animated as a whole (those move the inner stage, which the
        element's own paint would not follow), and the same choice in every beat."""
        if U["uid"] not in self.painted:
            return None
        rk = next((k for k in U["kids"] if k["uid"] == U["uid"]), None)
        if rk is None or rk["t"] != "box" or rk.get("ianim") or rk.get("exitkid"):
            return None
        return rk

    def common_color(self, U):
        cs = {k["color"] for k in U["kids"] if k["t"] == "text" and not k.get("exitkid")}
        return next(iter(cs)) if len(cs) == 1 else None

    def wrapped(self, p, s):
        if p.get("wrap"):
            ox, oy = p.get("wrap_origin", (0, 0))
            return '<div class="kw" style="transform-origin:%spx %spx;animation:%s">%s</div>' % (_f3(ox), _f3(oy), p["wrap"], s)
        return s

    def shell(self, p, a, geo, ops, paint, content):
        """A positioned element; objects that travel/shake paint on an inner child that carries the animation."""
        if p.get("rings"):
            sw = p.get("sw", 0) if (p["t"] == "box" and p.get("stroke")) else 0
            content += self.rings_in(p, (p["cx"] - p["w"] / 2 + sw, p["cy"] - p["h"] / 2 + sw))
        if p.get("inner"):
            ist = paint + p.get("istatic", "")
            if p.get("ianim"):
                ist += "animation:%s;" % ",".join(p["ianim"])
            return '<div %s class="k" style="%s%s"><div class="ki" style="%s">%s</div></div>' % (" ".join(a), geo, ops, ist, content)
        return '<div %s class="k" style="%s%s%s">%s</div>' % (" ".join(a), geo, ops, paint, content)

    def text_html(self, p, a, geo, ops):
        V = self.V
        L = V.look
        size = p["size"]
        fam = "'%s'" % p["family"]
        fallback = "monospace" if p.get("mono") else ("cursive" if p["family"] == L.hand else "sans-serif")
        # the box: measured width plus slack, aligned so the text sits where it was measured
        w = p["w"] * 1.12 + size * 0.3
        h = p["h"]
        if p["align"] == "left":
            x = p["cx"] - p["w"] / 2
        elif p["align"] == "right":
            x = p["cx"] + p["w"] / 2 - w
        else:
            x = p["cx"] - w / 2
        y = p["cy"] - h / 2
        geo = "left:%spx;top:%spx;width:%spx;height:%spx;" % (_f3(x), _f3(y), _f3(w), _f3(h))
        st = "font-family:%s,%s;font-size:%spx;font-weight:%d;color:%s;text-align:%s;line-height:%s;" % (
            fam, fallback, _f3(size), p["weight"], p["color"], p["align"], _f3(p["lh"]))
        if p["halo"]:
            bg = L.roles["bg"]
            k = max(1.5, size * 0.06)
            st += "text-shadow:0 0 %spx %s,0 0 %spx %s,0 0 %spx %s;" % (_f3(k), bg, _f3(k * 2), bg, _f3(k * 3), bg)
        cls = "k kt" + (" mono" if p.get("mono") else "")
        if p.get("counter"):
            cls += " kn"
            pre, _, suf = (p.get("fmt") or "{}").partition("{}")
            span = '<span class="kc" style="--kvn:%d;%s"></span>' % (p["count_from"] if p.get("count_anim") else (p.get("value") or 0), ("animation:%s" % p["count_anim"]) if p.get("count_anim") else "")
            content = _h.escape(pre) + span + _h.escape(suf)
        elif p.get("type"):
            ty = p["type"]
            chars = []
            t0 = ty["start"]
            k = 0
            lines = p["lines"]
            for li, line in enumerate(lines):
                for ch in _plain(line):
                    chars.append('<span style="opacity:0;animation:kv-ch .01s linear %.3fs forwards">%s</span>' % (t0 + k / ty["cps"], _h.escape(ch)))
                    k += 1
                if li < len(lines) - 1:
                    chars.append("<br>")
            content = "".join(chars)
        elif p.get("write"):
            wr = p["write"]
            content = '<span class="hw" style="--hw-dur:%.2fs;--hw-delay:%.3fs">%s</span>' % (wr["dur"], wr["start"], _h.escape(_plain(p["text"])))
        elif p.get("code"):
            content = "<br>".join(_code_html(l, L) for l in p["lines"])
        else:
            content = "<br>".join(_markup(l, p["accent"]) for l in p["lines"])
        if p.get("inner"):
            ist = p.get("istatic", "")
            if p.get("ianim"):
                ist += "animation:%s;" % ",".join(p["ianim"])
            return '<div %s class="%s" style="%s%s%s"><div class="ki" style="%s">%s</div></div>' % (" ".join(a), cls, geo, ops, st, ist, content)
        return '<div %s class="%s" style="%s%s%s">%s</div>' % (" ".join(a), cls, geo, ops, st, content)

    # ---------------------------------------------------------------- beats.json + CHECK
    def report(self, parts, html, path):
        V = self.V
        n = len(V.beats)
        x0, y0, x1, y1 = V.safe
        sw, sh = x1 - x0, y1 - y0
        rows, beats_json, problems = [], [], []
        still_run = 0
        tot = 0.4 + 1.0 + 0.35 * max(0, self.takes - 1) if any(b.say for b in V.beats) else 0.0
        tool = dict(camera=0, draw=0, travel=0, count=0, type=0, write=0, flow=0, pulse=0, focus=0, split=0, swap=0,
                    spin=0, shake=0, scene=dict())
        flows_seen = set()
        for i, b in enumerate(V.beats):
            # measured where things are at the end of the hold (a traveller at the end of its route)
            ps = [p for p in _leaves([(p["travel"]["end"] if p.get("travel") else p) for p in parts[i] if not p.get("copy")
                                      and not p.get("ghost")]) if not p.get("exitkid")]
            secs = self.est_beat(i)
            tot += secs
            texts = [p for p in ps if p["t"] == "text"]
            words = sum(_swords(_plain(p["text"])) for p in texts if not p.get("code") and p["op"] > 0.3)
            # sizes after the camera
            mins = [(p["size"], p) for p in texts if p["op"] > 0.3]
            minpx = min([m[0] for m in mins]) if mins else 0
            for px, p in mins:
                lim = V.mins[0] if p["role"] in ("body", "title", "hero") else V.mins[1]
                if px < lim - 0.5:
                    problems.append("beat %d: %s is %dpx after the camera (min %d); zoom in (camera(fit=...)), make it bigger, or show less at once"
                                    % (b.n, _q(p["text"]), px, lim))
                    break
            # frame fill: the box of everything visible, within the safe area
            boxes = [_pbox(p) for p in ps if p["op"] > 0.05]
            fill, band, span = 0.0, 1.0, 0.0
            if boxes:
                # fill: the area of the union box of everything visible, as a share of the safe area
                ub = _union(boxes)
                fw = max(0, min(ub[2], x1) - max(ub[0], x0)) / sw
                fh = max(0, min(ub[3], y1) - max(ub[1], y0)) / sh
                fill = fw * fh
                span = max(fw, fh)     # a line of huge type spans the frame without covering much area                # band: the widest empty strip across the safe area (horizontal or vertical), as a share of it
                band = max(_gap([(bx[1], bx[3]) for bx in boxes], y0, y1), _gap([(bx[0], bx[2]) for bx in boxes], x0, x1))
            # nothing in the unsafe margins (captions, counters and world objects alike)
            for p in ps:
                if p["op"] <= 0.3 or (not p["screen"] and not b.cam_mode.get("auto")):
                    continue
                bx = _tbox(p) if p["t"] == "text" else _pbox(p)
                if bx[2] < 0 or bx[0] > V.W or bx[3] < 0 or bx[1] > V.H:
                    continue
                t = 4
                if bx[0] < x0 - t or bx[1] < y0 - t or bx[2] > x1 + t or bx[3] > y1 + t:
                    what = _q(p["text"]) if p["t"] == "text" else "a %s" % p["t"]
                    side = "top" if bx[1] < y0 - t else "bottom" if bx[3] > y1 + t else "side"
                    problems.append("beat %d: %s is in the unsafe %s margin (safe area %d-%d x %d-%d px); move it in"
                                    % (b.n, what, side, x0, x1, y0, y1))
                    break
            # focus: what changed
            ch = [p for p in ps if any(e["kind"] in ("enter", "move", "style", "travel", "count", "type", "write", "focus",
                                                     "erase", "shake", "pulse") for e in b.ev.get(p["uid"], []))]
            fb = _union([_pbox(p) for p in ch]) if ch else (_union(boxes) if boxes else (0, 0, 0, 0))
            # text off frame / overlapping text
            for p in texts:
                bx = _pbox(p)
                cut = bx[0] < -2 or bx[1] < -2 or bx[2] > V.W + 2 or bx[3] > V.H + 2
                gone = bx[2] < 0 or bx[0] > V.W or bx[3] < 0 or bx[1] > V.H
                if cut and not b.cam_mode.get("auto") and not p["screen"]:
                    cut = False      # an explicit camera may crop the world on purpose
                if p["op"] > 0.3 and cut and not gone:
                    problems.append("beat %d: text %s runs off the frame" % (b.n, _q(p["text"])))
                    break
            ov = None
            vis_t = [p for p in texts if p["op"] > 0.3 and not p.get("code")]
            for a_ in range(len(vis_t)):
                for c_ in range(a_ + 1, len(vis_t)):
                    A, C = _tbox(vis_t[a_]), _tbox(vis_t[c_])
                    ix = min(A[2], C[2]) - max(A[0], C[0])
                    iy = min(A[3], C[3]) - max(A[1], C[1])
                    if ix > 6 and iy > 6 and ix * iy > 0.12 * min((A[2] - A[0]) * (A[3] - A[1]), (C[2] - C[0]) * (C[3] - C[1])):
                        ov = (vis_t[a_], vis_t[c_])
                        break
                if ov:
                    break
            if ov:
                problems.append("beat %d: text %s overlaps %s" % (b.n, _q(ov[0]["text"]), _q(ov[1]["text"])))
            # something must change
            changed = bool(b.ev) or (i > 0 and self.camchg[i]) or b.scene_first
            kinds = {e["kind"] for es in b.ev.values() for e in es}
            physical = kinds & {"enter", "exit", "move", "travel", "count", "type", "write", "erase", "shake", "pulse"}
            if i > 0 and not changed:
                problems.append("beat %d: nothing changes; give it a verb (show, move, draw, travel, count, camera...)" % b.n)
            if i > 0 and not physical and not self.camchg[i] and not b.scene_first:
                still_run += 1
                if still_run == 2:
                    problems.append("beat %d: second beat in a row with only style/focus changes; make something move, appear or travel" % b.n)
            else:
                still_run = 0
            if words > 8:
                problems.append("beat %d: %d words on screen (aim for 8 or fewer: the voice tells, the picture shows)" % (b.n, words))
            if b.say:
                said = _keyw(b.say)
                for p in texts:
                    k = _keyw(_plain(p["text"]))
                    new = any(e["kind"] in ("enter", "type", "write", "style") for e in b.ev.get(p["uid"], []))
                    if new and len(k) >= 3 and len(k & said) / len(k) >= 0.6:
                        problems.append("beat %d: on-screen text %s repeats the narration; cut it to 1-2 words or drop it" % (b.n, _q(p["text"])))
                        break
            typo = all(p["t"] == "text" for p in ps if p["op"] > 0.05)
            if boxes and fill < 0.45 and not (typo and span >= 0.75) and not (self.T[i] + secs < 0.6):
                problems.append("beat %d: the picture covers %d%% of the safe area; make things bigger or spread them (min 45%%)" % (b.n, fill * 100))
            elif boxes and band > 0.35 and not typo:
                problems.append("beat %d: an empty strip %d%% of the safe area wide; fill it (bigger objects, a vertical layout, a caption) or close it up"
                                % (b.n, band * 100))
            if not boxes and secs > 0.6:
                problems.append("beat %d: the frame is empty for %.1f s" % (b.n, secs))
            vb = sorted(set(b.verbs + (["camera"] if i > 0 and self.camchg[i] else [])))
            if i > 0 and self.camchg[i]:
                tool["camera"] += 1
            for k in ("travel", "count", "type", "write", "focus", "swap", "shake"):
                if k in kinds or k in b.verbs:
                    tool[k] += 1
            tool["draw"] += sum(1 for es in b.ev.values() for e in es if e["kind"] == "enter" and e["how"] == "draw")
            tool["pulse"] += 1 if ("pulse" in kinds or any(p.get("ping") for p in ps)) else 0
            for p in ps:
                if p["t"] == "path" and p.get("flow"):
                    flows_seen.add(p["uid"])
            if b.scene_first and i > 0:
                kk = " ".join(w for w in self.trs[i].split() if not _re.match(r"^[\d.]+$|^amount=|^ease=", w))
                tool["scene"][kk] = tool["scene"].get(kk, 0) + 1
            rows.append("%2d %4.1fs %2dw %3d%% %3d%% %3dpx %s" % (b.n, secs, words, round(fill * 100), round(band * 100) if boxes else 100,
                                                                round(minpx), " ".join(vb) or "-"))
            beats_json.append(dict(n=b.n, slide=b.n, scene=V.scenes[b.scene]["name"], say=b.say or "", verbs=vb,
                                   focus=[round(fb[0]), round(fb[1]), round(fb[2] - fb[0]), round(fb[3] - fb[1])],
                                   words=words, minText=round(minpx), seconds=round(secs, 2),
                                   transition=self.trs[i] or "", fill=round(fill, 2)))
        tool["flow"] = len(flows_seen)
        problems += self.split_check(parts)
        if V.target:
            if abs(tot - V.target) > 0.15 * V.target:
                problems.append("length: ~%d s estimated vs target %d s; %s" % (round(tot), V.target,
                                "add beats or longer lines (~2.75 spoken words per second)" if tot < V.target else "cut beats or shorten lines"))
        if tool["camera"] == 0 and n >= 6:
            problems.append("camera: never moves; push in on details (camera(fit=x)) and pull back for the payoff")
        if tool["draw"] + tool["travel"] + tool["count"] + tool["flow"] + tool["type"] + tool["write"] == 0 and n >= 6:
            problems.append("toolbox: no draw, travel, count, type, write or flow; use the verbs that show the idea acting")
        with open(os.path.join(os.path.dirname(path) or ".", "beats.json"), "w", encoding="utf-8") as fh:
            _j.dump(dict(version=1, canvas=dict(w=V.W, h=V.H), target=V.target, seconds=round(tot, 1), beats=beats_json), fh, indent=1)
        print("fonts for render: %s" % _j.dumps(self.fonts(html)))
        tl = ", ".join("%s %d" % (k, v) for k, v in tool.items() if k != "scene" and v)
        sc = ", ".join("%s x%d" % (k, v) for k, v in tool["scene"].items())
        print("kv: %s %dx%d, %d beats, %d scenes, ~%d s%s%s" % (V.fmt, V.W, V.H, n, len(V.scenes), round(tot),
              " (target %d)" % V.target if V.target else "", ", SILENT (estimated timing)" if V.silent else ""))
        print("CHECK  #  sec  words fill band minpx verbs")
        for r in rows:
            print("CHECK " + r)
        print("toolbox: %s%s" % (tl or "nothing", "; scene transitions: " + sc if sc else ""))
        if problems:
            seen, out = set(), []
            for pr in problems:
                if pr not in seen:
                    seen.add(pr)
                    out.append(pr)
            print("problems (%d):" % len(out))
            for pr in out[:14]:
                print("- " + pr)
            if len(out) > 14:
                print("- ... %d more" % (len(out) - 14))
        else:
            print("problems: none")
        self.problems = problems

    def split_check(self, parts):
        """Accidental splits: something shown at the end of a beat's hold away from its rest pose, followed by a
        morph (the morph starts from the rest pose, so it jumps), or parts of one thing that would come apart.
        Objects taken out on purpose (ungroup, separate objects) are not splits."""
        out = []
        n = len(self.V.beats)
        for i in range(n - 1):
            if self.kinds[i + 1] != "morph":
                continue
            nxt = {p["pid"] for p in parts[i + 1]}
            b = self.V.beats[i]
            for p in parts[i]:
                if p.get("copy") or p.get("ghost") or p["pid"] not in nxt:
                    continue
                what = _what(p)
                d = _lasting(self, b, p["uid"])
                if d:
                    out.append("beat %d: %s ends its hold %s (animate()), but the morph into beat %d starts from its rest "
                               "pose: it jumps back; end the keyframes at rest (to{transform:none}) or use move()"
                               % (b.n, what, d, b.n + 1))
                for k in p.get("kids", ()):
                    if k["uid"] == p["uid"] or k.get("exitkid"):
                        continue
                    d = _lasting(self, b, k["uid"])
                    if d:
                        out.append("beat %d: %s, a part of group %s, ends its hold %s (animate()): it leaves its group "
                                   "for a moment and snaps back when beat %d starts; use ungroup(x) and move it if it should go"
                                   % (b.n, _what(k), what, d, b.n + 1))
        return out

    def fonts(self, html):
        V, L = self.V, self.V.look
        used = {}
        for m in _re.finditer(r"font-family:'([^']+)'[^;]*;font-size:[^;]*;font-weight:(\d+)", html):
            used.setdefault(m.group(1), set()).add(int(m.group(2)))
        used.setdefault(L.font, set()).add(L.body)
        out = []
        for fam, ws in used.items():
            out.append({"family": fam, "weights": sorted(ws)})
        return out


def _what(p):
    if p["t"] == "text":
        return "text %s" % _q(p["text"])
    if p["t"] == "unit":
        t = next((k for k in p["kids"] if k["t"] == "text"), None)
        return "group k%d%s" % (p["uid"], " (%s)" % _q(t["text"]) if t else "")
    return "a %s (k%d)" % ({"box": "shape"}.get(p["t"], p["t"]), p["uid"])


def _lasting(B, b, u):
    """How an animate() on uid u in beat b leaves it displaced at the end of the hold, or None."""
    for e in b.ev.get(u, []):
        if e["kind"] != "animate" or e.get("loop") or e.get("fill") in ("none", "backwards"):
            continue
        blocks = _re.findall(r"([^{}]+)\{([^}]*)\}", e["kf"])
        last, lastv = None, -1.0
        for sel, body in blocks:
            for x in sel.split(","):
                x = x.strip()
                v = 0.0 if x == "from" else 100.0 if x == "to" else float(x.rstrip("%")) if x.rstrip("%").replace(".", "", 1).isdigit() else -1
                if v >= lastv:
                    last, lastv = body, v
        if last is None:
            continue
        m = _re.search(r"(?:^|;)\s*(transform|translate|scale|rotate)\s*:\s*([^;]+)", last)
        if not m:
            continue
        val = m.group(2).strip()
        if val in ("none", "0", "0 0", "0px", "0px 0px", "1", "1 1", "0deg") or _re.fullmatch(r"(translate[XY]?\(0(px)?(,\s*0(px)?)?\)\s*|scale\(1\)\s*|rotate\(0(deg)?\)\s*)+", val):
            continue
        return "moved by %s:%s" % (m.group(1), val)
    return None


def bpid_uids(B):
    return {p["uid"] for p in B if not p.get("copy")}


def apid_uids(A):
    return {p["uid"] for p in A if not p.get("ghost")}


def _keyw(s):
    stop = set("the a an and or but so of to in on at for with is are was be it its this that you your we our they "
               "then than as by from into just one all can will not no".split())
    return {w.lower() for w in _re.findall(r"[A-Za-z0-9']+", s)} - stop


def _q(s):
    s = _plain(str(s)).replace("\n", " ")
    return '"%s"' % (s if len(s) <= 28 else s[:26] + "...")


def _union(bs):
    bs = [b for b in bs if b]
    if not bs:
        return None
    return (min(b[0] for b in bs), min(b[1] for b in bs), max(b[2] for b in bs), max(b[3] for b in bs))


def _gap(spans, lo, hi):
    """The longest stretch of [lo, hi] that no span covers, as a share of hi - lo."""
    cur, best = lo, 0.0
    for a, b in sorted((max(a, lo), min(b, hi)) for a, b in spans if b > lo and a < hi):
        best = max(best, a - cur)
        cur = max(cur, b)
    best = max(best, hi - cur)
    return best / max(hi - lo, 1)


def _pbox(p):
    if p["t"] == "unit":
        return _union([_pbox(k) for k in p["kids"]]) if p["kids"] else (p["cx"], p["cy"], p["cx"], p["cy"])
    if p["t"] == "path":
        xs, ys = [q[0] for q in p["pts"]], [q[1] for q in p["pts"]]
        return (min(xs), min(ys), max(xs), max(ys))
    return (p["cx"] - p["w"] / 2, p["cy"] - p["h"] / 2, p["cx"] + p["w"] / 2, p["cy"] + p["h"] / 2)


def _shift_kf(kf, st, dur):
    """Keyframes of an animation that waits `st` s and then plays `dur` s, as one animation of st + dur s from 0."""
    blocks = _re.findall(r"([^{}]+)\{([^}]*)\}", kf)
    if not blocks:
        return kf
    tot = st + dur
    out, first = [], None
    for sel, body in blocks:
        ps = []
        for x in sel.split(","):
            x = x.strip()
            v = 0.0 if x == "from" else 100.0 if x == "to" else float(x.rstrip("%")) if x.endswith("%") else None
            if v is None:
                raise KvError("animate: keyframe selector %r; use from, to or percentages" % x)
            ps.append(v)
            if v == 0.0 and first is None:
                first = body
        out.append("%s{%s}" % (",".join("%.3f%%" % ((st + v / 100 * dur) / tot * 100) for v in ps), body))
    lead = "0%%{%s}" % first if first is not None else ""
    return lead + "".join(out)


def _tbox(p):
    """A text part's ink box (glyph height ~0.75 em per line), for overlap tests."""
    b = _pbox(p)
    pad = (p["size"] * p.get("lh", 1.18) - p["size"] * 0.78) / 2
    return (b[0], b[1] + pad, b[2], b[3] - pad)


def _r(v):
    return round(v, 1)


def _f3(v):
    s = "%.2f" % v
    return s.rstrip("0").rstrip(".") if "." in s else s


def _alpha(c, a):
    rgb = _rgb(c)
    if not rgb:
        return c
    return "rgba(%d,%d,%d,%.2f)" % (rgb[0], rgb[1], rgb[2], a)


def _scale_part(p, k):
    if p["t"] == "unit":
        for q in p["kids"]:
            if q["t"] == "path":
                q["pts"] = [(p["cx"] + (a[0] - p["cx"]) * k, p["cy"] + (a[1] - p["cy"]) * k) for a in q["pts"]]
                q["sw"] = q["sw"] * k
            else:
                q["cx"], q["cy"] = p["cx"] + (q["cx"] - p["cx"]) * k, p["cy"] + (q["cy"] - p["cy"]) * k
                _scale_part(q, k)
        p["w"], p["h"] = p["w"] * k, p["h"] * k
        if p.get("fs"):
            p["fs"] = p["fs"] * k
        return
    if p["t"] == "path":
        xs, ys = [q[0] for q in p["pts"]], [q[1] for q in p["pts"]]
        cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        p["pts"] = [(cx + (q[0] - cx) * k, cy + (q[1] - cy) * k) for q in p["pts"]]
        return
    p["w"], p["h"] = p["w"] * k, p["h"] * k
    for f in ("size", "radius", "sw"):
        if p.get(f):
            p[f] = p[f] * k


def _move_part(p, pt):
    if p["t"] == "unit":
        _shift_part(p, pt[0] - p["cx"], pt[1] - p["cy"])
        return
    if p["t"] == "path":
        xs, ys = [q[0] for q in p["pts"]], [q[1] for q in p["pts"]]
        cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        p["pts"] = [(q[0] + pt[0] - cx, q[1] + pt[1] - cy) for q in p["pts"]]
        return
    p["cx"], p["cy"] = pt[0], pt[1]


def _shift_part(p, dx, dy):
    if p["t"] == "path":
        p["pts"] = [(q[0] + dx, q[1] + dy) for q in p["pts"]]
        return
    p["cx"], p["cy"] = p["cx"] + dx, p["cy"] + dy
    for q in p.get("kids", ()):
        _shift_part(q, dx, dy)


def _grow_part(p, uniform=False):
    if p["t"] == "unit":
        bottom = p["cy"] + p["h"] / 2
        if uniform:
            _scale_part(p, 0.2)
            _shift_part(p, 0, bottom - (p["cy"] + p["h"] / 2))
            return
        k = 0.02
        for q in p["kids"]:
            if q["t"] == "path":
                q["pts"] = [(a[0], bottom + (a[1] - bottom) * k) for a in q["pts"]]
            elif q["t"] == "text":
                q["cy"] = bottom + (q["cy"] - bottom) * k
            else:
                qb = q["cy"] + q["h"] / 2
                q["h"] = max(1.0, q["h"] * k)
                q["cy"] = bottom + (qb - bottom) * k - q["h"] / 2
                if q.get("radius") is not None:
                    q["radius"] = min(q["radius"], q["h"] / 2)
        p["h"] = max(1.0, p["h"] * k)
        p["cy"] = bottom - p["h"] / 2
        return
    if p["t"] in ("box",):
        bottom = p["cy"] + p["h"] / 2
        p["h"] = max(1.0, p["h"] * 0.02)
        p["cy"] = bottom - p["h"] / 2
        p["radius"] = min(p.get("radius", 0), p["h"] / 2)
    else:
        _scale_part(p, 0.2)


def _copy_part(p):
    c = dict(p)
    if "kids" in p:
        c["kids"] = [_copy_part(k) for k in p["kids"]]
    return c


def _route_at(route, L, pt, after=0.0):
    """Arc length along the polyline `route` (cumulative lengths L) of the point nearest to pt, at or after `after`."""
    best, bd = after, float("inf")
    for j in range(len(route) - 1):
        a, c = route[j], route[j + 1]
        if L[j + 1] < after - 1e-6:
            continue
        dx, dy = c[0] - a[0], c[1] - a[1]
        ll = dx * dx + dy * dy
        t = 0.0 if ll < 1e-9 else max(0.0, min(1.0, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / ll))
        d = L[j] + t * (L[j + 1] - L[j])
        if d < after:
            d, t = after, (after - L[j]) / max(L[j + 1] - L[j], 1e-9)
        x, y = a[0] + dx * t, a[1] + dy * t
        dd = math.hypot(pt[0] - x, pt[1] - y)
        if dd < bd - 1e-6:
            best, bd = d, dd
    return best


def _W(cam, q):
    """Canvas point -> world point under a camera (the inverse of _Builder.C)."""
    return ((q[0] - cam[3]) / cam[2] + cam[0], (q[1] - cam[4]) / cam[2] + cam[1])


def _recam(p, cb, ca):
    """Part p (drawn under camera cb) as camera ca would draw the same world pose: a uniform scale and a shift."""
    if p.get("screen") or (cb[:3] == ca[:3] and cb[3:] == ca[3:]):
        return p
    C = _Builder.C
    k = ca[2] / cb[2]
    if p["t"] == "path":
        p["pts"] = [C(ca, _W(cb, q)) for q in p["pts"]]
        p["sw"] = p["sw"] * k
        return p
    c = C(ca, _W(cb, (p["cx"], p["cy"])))
    _scale_part(p, k)
    if p["t"] == "unit":
        _shift_part(p, c[0] - p["cx"], c[1] - p["cy"])
    else:
        _move_part(p, c)
    return p


def _moved(a, b, tol=2.0):
    """Whether part a and part b (the same object) sit in different places or sizes on the canvas."""
    if a["t"] == "path" or b["t"] == "path":
        if a["t"] != b["t"]:
            return True
        pa, pb = a["pts"], b["pts"]
        return math.hypot(pa[0][0] - pb[0][0], pa[0][1] - pb[0][1]) > tol or \
            math.hypot(pa[-1][0] - pb[-1][0], pa[-1][1] - pb[-1][1]) > tol
    return math.hypot(a["cx"] - b["cx"], a["cy"] - b["cy"]) > tol or abs(a.get("w", 0) - b.get("w", 0)) > tol or \
        abs(a.get("h", 0) - b.get("h", 0)) > tol


def _hide_part(c):
    """Make a part invisible without touching what s2v morphs (its box and opacity): a path's paint, else its inner
    layer. Its own animations are dropped."""
    for k in ("tdraw", "sanim", "ianim", "enter_draw", "wrap", "rings", "travel", "lay", "canim", "count_anim",
              "type", "write", "spin", "ping", "tdraw_req", "endhidden", "shidden"):
        c.pop(k, None)
    if c["t"] == "path":
        c["hidepath"] = True
    else:
        c["inner"] = True
        c["istatic"] = "opacity:0;"
        c["hid"] = True
    return c


def _plen(p):
    pts = _poly(p)
    return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(pts, pts[1:]))


def _leaves(ps):
    out = []
    for p in ps:
        if p["t"] == "unit":
            out += p["kids"]
        else:
            out.append(p)
    return out


def _lmap(ps):
    """uid -> (part, its unit or None) for the parts shown in a beat (not the morph's copies and ghosts)."""
    m = {}
    for p in ps:
        if p.get("ghost") or p.get("copy"):
            continue
        if p["t"] == "unit":
            for k in p["kids"]:
                if not k.get("exitkid"):
                    m[k["uid"]] = (k, p)
        else:
            m[p["uid"]] = (p, None)
    return m


def _media(s):
    """data-media on an element that plays CSS animations (each its own: inside a matched element s2v renders it
    frame by frame during the morph too; on .kvm it would not)."""
    if "animation" not in s and "<animate" not in s:
        return s
    i = s.index(" ") if s.startswith("<") else -1
    return s if i < 0 else s[:i] + ' data-media data-media-start="enter"' + s[i:]


def _jr(x):
    """JavaScript's Math.round (half up), as s2v rounds frames."""
    return int(math.floor(x + 0.5))


def _gsap_in(name):
    BACK = 1.70158
    if name.startswith("power"):
        n = int(name[5]) + 1
        return lambda p: p ** n
    if name.startswith("expo"):
        return lambda p: 2 ** (10 * (p - 1)) * p + p ** 6 * (1 - p)
    if name.startswith("back"):
        return lambda p: p * p * ((BACK + 1) * p - BACK) if p else 0.0
    return lambda p: p


_GSAP = ("none", "power1.in", "power1.out", "power1.inOut", "power2.in", "power2.out", "power2.inOut", "power3.in",
         "power3.out", "power3.inOut", "expo.out", "expo.inOut", "back.out")


def _gsap(name, p):
    """GSAP's eases as s2v computes them (src/plan/ease.ts), p clamped to 0..1."""
    t = min(1.0, max(0.0, p))
    if t in (0.0, 1.0):
        return t
    f = _gsap_in(name)
    if name.endswith(".in"):
        return f(t)
    if name.endswith(".out"):
        return 1 - f(1 - t)
    if name.endswith(".inOut"):
        return f(2 * t) / 2 if t < 0.5 else 1 - f(2 * (1 - t)) / 2
    return t


def _lerp_cols(a, b, e):
    """Colour properties of part b at progress e from part a (paint of boxes, text and icon colour)."""
    out = []
    pairs = []
    if b["t"] == "box":
        pairs = [("fill", "background-color"), ("stroke", "border-color")]
    elif b["t"] in ("text", "icon"):
        pairs = [("color", "color")]
    for key, prop in pairs:
        ca, cb = _rgb(a.get(key) or ""), _rgb(b.get(key) or "")
        if ca and cb and ca != cb:
            out.append((prop, _hex(tuple(round(x + (y - x) * e) for x, y in zip(ca, cb)))))
    return out


def _f4(v):
    s = "%.4f" % v
    return s.rstrip("0").rstrip(".") if "." in s else s


def _poly(p):
    pts = p["pts"]
    if p.get("curved"):
        a, c, b = pts
        return [_qb(a, c, b, t / 16) for t in range(17)]
    return pts


def _d(p):
    pts = list(p["pts"])
    # a zero-width or zero-height box can't be stretched by a morph: tilt a perfectly straight line by a pixel
    xs, ys = [q[0] for q in pts], [q[1] for q in pts]
    if len(pts) >= 2 and not p.get("curved"):
        if max(xs) - min(xs) < 1.5:
            pts[-1] = (pts[-1][0] + 1.5, pts[-1][1])
        if max(ys) - min(ys) < 1.5:
            pts[-1] = (pts[-1][0], pts[-1][1] + 1.5)
    fmt = lambda q: "%s %s" % (_f3(q[0]), _f3(q[1]))
    if p.get("curved"):
        a, c, b = pts
        d = "M%s Q%s %s" % (fmt(a), fmt(c), fmt(b))
        tail = (c, b)
    elif p.get("smooth") and len(pts) > 2:
        d = "M" + fmt(pts[0])
        P = ([pts[-1]] if p.get("closed") else [pts[0]]) + pts + ([pts[0], pts[1]] if p.get("closed") else [pts[-1]])
        for k in range(1, len(P) - 2):
            p0, p1, p2, p3 = P[k - 1], P[k], P[k + 1], P[k + 2]
            c1 = (p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)
            c2 = (p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)
            d += " C%s %s %s" % (fmt(c1), fmt(c2), fmt(p2))
        tail = (pts[-2], pts[-1])
    else:
        d = "M" + fmt(pts[0]) + "".join(" L" + fmt(q) for q in pts[1:])
        if p.get("closed"):
            d += " Z"
        tail = (pts[-2], pts[-1])
    if p.get("head"):
        (ax, ay), (bx, by) = tail
        ang = math.atan2(by - ay, bx - ax)
        k = max(14.0, p["sw"] * 3.6)
        h1 = (bx - k * math.cos(ang - 0.5), by - k * math.sin(ang - 0.5))
        h2 = (bx - k * math.cos(ang + 0.5), by - k * math.sin(ang + 0.5))
        d += " M%s L%s L%s" % (fmt(h1), fmt((bx, by)), fmt(h2))
    return d


def _markup(line, accent):
    out = _h.escape(line)
    return _re.sub(r"\*([^*]+)\*", lambda m: '<span style="color:%s">%s</span>' % (accent, m.group(1)), out).replace("*", "")


def _code_html(line, L):
    R = L.roles
    out = []
    for m in _re.finditer(r"(#.*$|//.*$)|(\"[^\"]*\"|'[^']*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)|(\s+)|(.)", line):
        com, st, num, word, sp, other = m.groups()
        t = _h.escape(m.group(0))
        if com:
            out.append('<span style="color:%s">%s</span>' % (R["muted"], t))
        elif st:
            out.append('<span style="color:%s">%s</span>' % (R["accent2"], t))
        elif num:
            out.append('<span style="color:%s">%s</span>' % (R["accent3"], t))
        elif word and word in _KW:
            out.append('<span style="color:%s">%s</span>' % (R["accent"], t))
        else:
            out.append(t)
    return "".join(out) or "&nbsp;"


# ================================================================== pictograms (100 x 100, stroke 7; "*" starts filled parts)
ICONS = {
    "user": '<circle cx="50" cy="30" r="16"/><path d="M18 90C18 66 32 56 50 56S82 66 82 90"/>',
    "users": '<circle cx="36" cy="34" r="13"/><path d="M10 86C10 66 22 56 36 56S62 66 62 86"/><circle cx="68" cy="28" r="11"/><path d="M60 48C64 46 66 46 68 46C82 46 92 56 92 74"/>',
    "server": '<rect x="16" y="12" width="68" height="32" rx="6"/><rect x="16" y="56" width="68" height="32" rx="6"/><path d="M52 28H70M52 72H70"/>*<circle cx="32" cy="28" r="5"/><circle cx="32" cy="72" r="5"/>',
    "db": '<ellipse cx="50" cy="20" rx="34" ry="12"/><path d="M16 20V80C16 87 31 92 50 92S84 87 84 80V20M16 50C16 57 31 62 50 62S84 57 84 50"/>',
    "cloud": '<path d="M28 76H72C86 76 94 66 90 55C87 46 78 42 70 45C66 31 52 24 39 30C29 35 25 44 27 52C15 54 10 63 14 70C17 74 22 76 28 76Z"/>',
    "globe": '<circle cx="50" cy="50" r="38"/><ellipse cx="50" cy="50" rx="16" ry="38"/><path d="M12 50H88M18 31H82M18 69H82"/>',
    "phone": '<rect x="28" y="8" width="44" height="84" rx="9"/><path d="M44 80H56"/>',
    "laptop": '<path d="M20 62V22H80V62"/><path d="M8 72H92L86 80H14Z"/>',
    "browser": '<rect x="8" y="16" width="84" height="68" rx="6"/><path d="M8 34H92"/>*<circle cx="19" cy="25" r="3.5"/><circle cx="30" cy="25" r="3.5"/>',
    "cart": '<path d="M8 14H22L34 64H80L90 30H28"/><circle cx="40" cy="82" r="7"/><circle cx="74" cy="82" r="7"/>',
    "search": '<circle cx="42" cy="42" r="26"/><path d="M62 62L88 88"/>',
    "lock": '<rect x="20" y="44" width="60" height="46" rx="8"/><path d="M33 44V32C33 12 67 12 67 32V44M50 62V74"/>',
    "unlock": '<rect x="20" y="44" width="60" height="46" rx="8"/><path d="M33 44V32C33 14 62 10 66 26M50 62V74"/>',
    "key": '<circle cx="28" cy="50" r="16"/><path d="M44 50H90M76 50V64M88 50V60"/>',
    "shield": '<path d="M50 10L84 22V48C84 70 68 84 50 92C32 84 16 70 16 48V22Z"/>',
    "certificate": '<rect x="10" y="14" width="80" height="56" rx="5"/><path d="M24 32H66M24 46H54"/><circle cx="70" cy="70" r="12"/><path d="M62 80L58 94L70 88L82 94L78 80"/>',
    "doc": '<path d="M24 8H62L80 26V92H24Z"/><path d="M62 8V26H80M36 46H68M36 60H68M36 74H58"/>',
    "mail": '<rect x="12" y="24" width="76" height="52" rx="6"/><path d="M14 28L50 56L86 28"/>',
    "packet": '<path d="M50 10L86 28V72L50 90L14 72V28Z"/><path d="M14 28L50 46L86 28M50 46V90"/>',
    "code": '<path d="M34 28L12 50L34 72M66 28L88 50L66 72M58 20L42 80"/>',
    "terminal": '<rect x="8" y="16" width="84" height="68" rx="6"/><path d="M22 38L36 50L22 62M44 64H66"/>',
    "gear": '<circle cx="50" cy="50" r="14"/><path d="M50 12V24M50 76V88M12 50H24M76 50H88M23 23L31 31M69 69L77 77M77 23L69 31M31 69L23 77"/><circle cx="50" cy="50" r="27"/>',
    "cpu": '<rect x="26" y="26" width="48" height="48" rx="5"/><rect x="40" y="40" width="20" height="20"/><path d="M38 10V26M62 10V26M38 74V90M62 74V90M10 38H26M10 62H26M74 38H90M74 62H90"/>',
    "robot": '<rect x="18" y="34" width="64" height="50" rx="10"/><path d="M50 34V18M40 70H60"/>*<circle cx="50" cy="14" r="5"/><circle cx="37" cy="54" r="6"/><circle cx="63" cy="54" r="6"/>',
    "bolt": '<path d="M56 8L20 56H48L42 92L80 40H52Z"/>',
    "clock": '<circle cx="50" cy="50" r="38"/><path d="M50 26V50L66 60"/>',
    "check": '<path d="M16 52L40 76L86 26"/>',
    "cross": '<path d="M22 22L78 78M78 22L22 78"/>',
    "warning": '<path d="M50 10L92 86H8Z"/><path d="M50 38V60"/>*<circle cx="50" cy="73" r="4"/>',
    "bug": '<ellipse cx="50" cy="60" rx="20" ry="26"/><circle cx="50" cy="26" r="10"/><path d="M50 40V86M30 52H12M70 52H88M30 70L14 80M70 70L86 80M32 40L18 30M68 40L82 30"/>',
    "heart": '<path d="M50 84C20 62 10 44 18 30C26 16 44 18 50 32C56 18 74 16 82 30C90 44 80 62 50 84Z"/>',
    "coin": '<circle cx="50" cy="50" r="38"/><path d="M62 36C58 30 42 30 40 39C38 47 62 51 60 61C58 70 42 70 38 63M50 22V78"/>',
    "chart": '<path d="M10 88H90"/><rect x="18" y="58" width="14" height="30"/><rect x="43" y="38" width="14" height="50"/><rect x="68" y="18" width="14" height="70"/>',
    "home": '<path d="M12 48L50 16L88 48M22 40V88H78V40M42 88V64H58V88"/>',
    "play": '<path d="M32 18L82 50L32 82Z"/>',
    "eye": '<path d="M6 50C24 22 76 22 94 50C76 78 24 78 6 50Z"/><circle cx="50" cy="50" r="13"/>',
    "eyeoff": '<path d="M6 50C24 22 76 22 94 50C76 78 24 78 6 50Z"/><path d="M14 86L86 14"/>',
    "queue": '<rect x="6" y="34" width="24" height="32" rx="4"/><rect x="38" y="34" width="24" height="32" rx="4"/><rect x="70" y="34" width="24" height="32" rx="4"/>',
    "loop": '<path d="M80 52A30 30 0 1 1 70 28"/><path d="M58 18L72 28L62 42"/>',
    "arrow": '<path d="M12 50H84M62 28L86 50L62 72"/>',
    "question": '<path d="M32 32C32 14 68 12 68 32C68 46 50 46 50 62"/>*<circle cx="50" cy="80" r="5"/>',
    "idea": '<path d="M36 70C36 58 22 52 22 36C22 20 36 10 50 10S78 20 78 36C78 52 64 58 64 70Z"/><path d="M38 80H62M42 90H58"/>',
    "box": '<rect x="14" y="14" width="72" height="72" rx="8"/>',
    "spy": '<path d="M14 44H86M26 44L34 16H66L74 44"/><circle cx="32" cy="66" r="13"/><circle cx="68" cy="66" r="13"/><path d="M45 64C48 60 52 60 55 64"/>',
    "handshake": '<path d="M6 40L24 30L44 38L56 30L76 30L94 40M24 30V64L44 82C48 86 54 84 56 80L74 62V30M44 50L60 64M52 44L68 58"/>',
    "wifi": '<path d="M10 40C34 18 66 18 90 40M22 54C38 40 62 40 78 54M34 68C44 60 56 60 66 68"/>*<circle cx="50" cy="82" r="6"/>',
    "hash": '<path d="M36 12L28 88M72 12L64 88M14 34H88M10 66H84"/>',
    "list": '<path d="M34 26H88M34 50H88M34 74H88"/>*<circle cx="16" cy="26" r="6"/><circle cx="16" cy="50" r="6"/><circle cx="16" cy="74" r="6"/>',
    "tree": '<circle cx="50" cy="18" r="10"/><circle cx="24" cy="76" r="10"/><circle cx="76" cy="76" r="10"/><path d="M44 27L29 67M56 27L71 67"/>',
    "flag": '<path d="M20 92V10M20 14H78L66 32L78 50H20"/>',
    "star": '<path d="M50 8L62 36L92 38L68 58L76 88L50 72L24 88L32 58L8 38L38 36Z"/>',
}
