"""s2v_kit: building blocks for one-shot motion-graphics videos (look, motion, sound), with a plain default look.

The model writes the topic's visuals with these blocks and never writes layout CSS or transitions itself:

    from s2v_kit import *
    v = Video(format="short", theme="dark", music="curious")
    x0, y0, x1, y1 = v.safe                       # the safe area: keep everything inside it
    v.beat("A tree starts with one node.", [circle("root", 540, 700, 60), text("t", "Root", 90, 300, "head")])
    v.beat("Each node points to two children.", [circle("root", 540, 700, 60), line("l1", 540, 760, 380, 960, draw=1), ...])
    v.build()                                     # writes deck.html

One beat = one narration line (or a silent beat with hold=). An element keeps its id across beats when it is the same
thing (it then moves/grows/recolours smoothly); give new things new ids. The kit chooses the transitions (morph when
something continues, a cut or a quick move otherwise), keeps leaving elements visible while they fade, adds the sound
effects and music, and checks sizes and the safe area. Coordinates are canvas pixels, y = top edge. camera=(x, y, zoom)
on a beat moves a camera over the layout; emerge(el, from) makes new things come out of another one. build() prints a
PICTURE CHECK (words on screen, captions that repeat the narration, beats where nothing physical happens).
"""
import html as _h
import json as _j
import re as _re

THEMES = {
    "dark": dict(bg="#0B0D12", surface="#151821", raised="#1C2030", border="#2C3145", text="#FFFFFF", soft="#ECE9F4",
                 muted="#8E8BA0", primary="#A99BFF", secondary="#74E0C1", accent="#A99BFF", label="#74E0C1",
                 bad="#E5656B", on_primary="#0B0D12",
                 logo=dict(tile="#1C2030", chevron="#74E0C1", dash="#A99BFF", bench="#ECE9F4")),
    "light": dict(bg="#EFE9DF", surface="#F8F4EC", raised="#E4DCCD", border="#E2DACB", text="#1F3B35", soft="#1F3B35",
                  muted="#5F675F", primary="#F0B341", secondary="#F2B9A0", accent="#B4532E", label="#B4532E",
                  bad="#B03A2E", on_primary="#1F3B35",
                  logo=dict(tile="#1F3B35", chevron="#F2B9A0", dash="#F0B341", bench="#F8F4EC")),
}
FORMATS = {
    "short": dict(w=1080, h=1920, safe=(90, 240, 940, 1480), morph=0.5, move=0.35,
                  sizes=dict(hero=220, head=104, title=80, body=50, label=34, small=30), min=30),
    "long": dict(w=1920, h=1080, safe=(120, 90, 1800, 950), morph=0.7, move=0.4,
                 sizes=dict(hero=260, head=120, title=88, body=56, label=36, small=32), min=32),
    "square": dict(w=1080, h=1080, safe=(80, 80, 1000, 1000), morph=0.6, move=0.4,
                   sizes=dict(hero=200, head=96, title=76, body=48, label=34, small=30), min=30),
}
ROLES = ("bg", "surface", "raised", "border", "text", "soft", "muted", "primary", "secondary", "accent", "label", "bad",
         "on_primary")
DEFAULT_FONTS = dict(heading="Space Grotesk", body="Space Grotesk", mono="JetBrains Mono", hand="Handlee")
NEW_SCREEN = ("build", "cut", "build", "move")   # how a new screen arrives, cycled (build = old clears, new rises in)


def _format(format):
    """A named format or (width, height): safe area and type sizes scaled from the nearest named one."""
    if isinstance(format, str):
        if format not in FORMATS:
            raise KitError("format must be one of %s, or (width, height)" % ", ".join(FORMATS))
        return dict(FORMATS[format])
    w, h = int(format[0]), int(format[1])
    if w % 2 or h % 2 or not (16 <= w <= 8192 and 16 <= h <= 8192):
        raise KitError("a custom format needs even sides from 16 to 8192")
    base = FORMATS["short" if h > w * 1.2 else "long" if w > h * 1.2 else "square"]
    k = min(w, h) / min(base["w"], base["h"])
    sx, sy = w / base["w"], h / base["h"]
    x0, y0, x1, y1 = base["safe"]
    return dict(base, w=w, h=h, safe=(round(x0 * sx), round(y0 * sy), round(x1 * sx), round(y1 * sy)),
                sizes={n: max(12, round(v * k)) for n, v in base["sizes"].items()}, min=max(12, round(base["min"] * k)))


def _theme(theme):
    """A theme name, or a dict of colour roles (any subset; "base" picks the theme the rest comes from)."""
    if isinstance(theme, str):
        if theme not in THEMES:
            raise KitError("theme must be one of %s, or a dict of colours" % ", ".join(THEMES))
        return dict(THEMES[theme]), theme
    t = dict(theme)
    base = t.pop("base", "dark")
    bad = [k for k in t if k not in ROLES and k != "logo"]
    if bad:
        raise KitError("unknown theme roles %s; roles are %s" % (", ".join(bad), ", ".join(ROLES)))
    th = dict(THEMES[base], **t)
    if "logo" not in t:   # the logo follows the palette
        th["logo"] = dict(tile=th["raised"], chevron=th["secondary"], dash=th["primary"], bench=th["soft"])
    return th, "custom"
MUSIC = {"curious": "curious pulse", "calm": "calm pulse"}   # beds in the platform's royalty-free library
FONTS = [{"family": "Space Grotesk", "weights": [500, 700]}, {"family": "JetBrains Mono", "weights": [500]}]


_FX_DEFAULTS = {"handwriting": dict(speed=6, delay=0.3, start="hold"), "typing": dict(speed=16, delay=0.3, start="hold"),
                "trace": dict(duration=1.2, delay=0.2, stagger=0.4, start="hold")}


def _write_hold(els, tr):
    """Seconds of hold a beat needs so every draw-once effect playing on it (handwriting, typing, trace) has finished,
    plus a moment to read. Effects that start on "enter" count from the start of the incoming transition."""
    trs = 0.0
    if tr and not tr.startswith("cut"):
        try:
            trs = float(tr.split()[1])
        except (IndexError, ValueError):
            trs = 0.6
    need = 0.0
    for e in els:
        fx = e.get("effect")
        if fx not in _FX_DEFAULTS or e.get("o", 1) == 0:
            continue
        p = dict(_FX_DEFAULTS[fx], **(e.get("params") or {}))
        if p.get("done"):
            continue
        if fx == "handwriting":
            s = e.get("s") or ""
            chars = sum(1 for c in s if not c.isspace())
            step = 1.0 / p["speed"]   # handwriting@7: about one step per letter at any speed, then the last one inks
            end = p["delay"] + chars * step + 0.45 * step * (len(s) - chars) + 0.25
        elif fx == "typing":
            end = p["delay"] + len(e.get("s") or "") / p["speed"]
        else:
            end = p["delay"] + p["duration"]
        if p.get("start") == "enter":
            end -= trs
        need = max(need, end + 0.3)
    return need


class KitError(Exception):
    pass


# ------------------------------------------------------------------ building blocks (each returns an element dict)

def text(id, s, x, y, size="body", color="text", w=None, align="left", weight=700, mono=False, effect=None,
         params=None, o=1, hand=False, font=None, cls=None):
    """Text. Mark accent words with *stars*. size: hero|head|title|body|label|small or px. color: a theme role or any
    CSS colour. w: wrap width (default: to the safe area's right edge). effect: a library effect such as "typing" (this
    beat only). font: a font family for this text only (add it to fonts); cls: CSS classes from Video(css=...)."""
    return dict(t="text", id=id, s=s, x=x, y=y, size=size, color=color, w=w, align=align, weight=weight, mono=mono,
                effect=effect, params=params, o=o, hand=hand or effect == "handwriting", font=font, cls=cls)


def box(id, x, y, w, h, fill="surface", line="border", radius=None, o=1, cls=None):
    """A panel, card, block or bar. fill/line: theme roles, CSS colours or None. radius: px (default: the video's)."""
    return dict(t="box", id=id, x=x, y=y, w=w, h=h, fill=fill, line=line, radius=radius, o=o, cls=cls)


def raw(id, html, x, y, w, h, o=1, effect=None, params=None):
    """Anything the blocks don't cover: your own HTML or inline SVG in a w×h box at (x, y) (an icon, a chart, a
    map, a styled card). It is checked and morphed as one box: keep its id while it is the same thing. Style it
    inline or with classes from Video(css=...); no data-id or scripts inside."""
    if "data-id" in html or "<script" in html.lower():
        raise KitError("raw %r: no data-id or <script> inside raw html" % id)
    return dict(t="raw", id=id, html=html, x=x, y=y, w=w, h=h, o=o, effect=effect, params=params)


def circle(id, cx, cy, r, fill="primary", line=None, o=1, effect=None, params=None):
    """A dot or node, by centre and radius. effect="pulse" makes it beat; effect="ping" sends rings out from it."""
    if effect == "ping":   # rings reach ~50 px beyond the circle whatever its size (a fixed multiple swamps big nodes)
        params = dict({"size": round(min(2.8, (r + 50) / r), 2)}, **(params or {}))
    return dict(t="box", id=id, x=cx - r, y=cy - r, w=2 * r, h=2 * r, fill=fill, line=line, radius=r, o=o,
                effect=effect, params=params)


def line(id, x1, y1, x2, y2, color="muted", width=4, draw=1, o=1):
    """A straight line (an edge, a connector). draw 0..1: the drawn fraction; change it between beats to draw it on."""
    return dict(t="path", id=id, d="M%g %g L%g %g" % (x1, y1, x2, y2), pts=[(x1, y1), (x2, y2)], color=color,
                width=width, draw=draw, o=o)


def path(id, points, color="muted", width=4, draw=1, o=1):
    """A polyline through points [(x, y), ...] (a loop back, a route)."""
    points = [tuple(p) for p in points]
    d = "M%g %g " % points[0] + " ".join("L%g %g" % p for p in points[1:])
    return dict(t="path", id=id, d=d, pts=list(points), color=color, width=width, draw=draw, o=o)


def flow(id, points, color="secondary", width=6, speed=0.6, reverse=False, o=1):
    """A route that GROWS from its first point to its last, then carries travelling dashes (data moving, a search path,
    a pipeline). Returns [track, dashes]. Keep the same id while the route is the same; to extend a route, add a new
    flow for the new segment (a route whose points change would stretch, not grow)."""
    trk = path(id + "-trk", points, color, width, 1, 0.35 * o)
    trk["grow"] = True
    dash = path(id, points, color, width, 1, o)
    dash["effect"], dash["params"], dash["after_grow"] = "flow", {"period": speed, "reverse": reverse}, True
    return [trk, dash]


def shape(id, d, color="primary", width=6, fill=None, o=1, effect="trace", params=None, box=None):
    """Any SVG path (canvas px, absolute commands), drawn on by the "trace" effect by default (effect=None: static).
    box=(x0, y0, x1, y1) gives its bounds for the safe-area check when d uses arcs (A); otherwise they are read from d."""
    if box:
        pts = [(box[0], box[1]), (box[2], box[3])]
    else:
        nums = [float(v) for v in _re.findall(r"-?\d+(?:\.\d+)?", d)]
        pts = list(zip(nums[0::2], nums[1::2]))
    return dict(t="path", id=id, d=d, pts=pts, color=color, width=width, draw=1, o=o, fill=fill, effect=effect, params=params)


def ring(id, cx, cy, rx, ry=None, color="primary", width=8, sketch=True, o=1, effect="trace", params=None):
    """A ring around something (a word, a number, a node), drawn on by "trace". sketch=True: a hand-drawn loop whose
    ends overlap; False: a clean ellipse."""
    ry = ry or rx
    if sketch:
        src = [(520, 70), (860, 50), (980, 160), (950, 230), (915, 330), (650, 375), (430, 365), (200, 355), (40, 300),
               (55, 205), (70, 110), (300, 70), (560, 85)]
        P = ["%g %g" % (round(cx + (x - 500) / 450 * rx, 1), round(cy + (y - 217) / 150 * ry, 1)) for x, y in src]
        d = "M %s C %s %s %s C %s %s %s C %s %s %s C %s %s %s" % tuple(P)
    else:
        d = "M %g %g A %g %g 0 1 1 %g %g A %g %g 0 1 1 %g %g" % (cx - rx, cy, rx, ry, cx + rx, cy, rx, ry, cx - rx, cy)
    return shape(id, d, color, width, None, o, effect, params,
                 box=(cx - rx * 1.07, cy - ry * 1.1, cx + rx * 1.07, cy + ry * 1.05))


def arrow(id, x1, y1, x2, y2, color="muted", width=4, draw=1, o=1):
    """A line with an arrowhead at (x2, y2); the head shows once the line is fully drawn. Returns two elements."""
    import math
    a = math.atan2(y2 - y1, x2 - x1)
    k = 6 * width
    p1 = (x2 - k * math.cos(a - 0.5), y2 - k * math.sin(a - 0.5))
    p2 = (x2 - k * math.cos(a + 0.5), y2 - k * math.sin(a + 0.5))
    return [line(id, x1, y1, x2, y2, color, width, draw, o),
            path(id + "-h", [p1, (x2, y2), p2], color, width, 1, o if draw >= 1 else 0)]


def bar(id, x, y, w, h, value, max_value, color="primary", track=True, o=1):
    """A horizontal bar on a shared scale: value/max_value of w. Returns [track, bar]; animate by changing value."""
    out = [box(id + "-track", x, y, w, h, "surface", None, h // 2, o)] if track else []
    return out + [box(id, x, y, max(0, w * value / max_value), h, color, None, h // 2, o)]


def image(id, src, x, y, w, h, caption=None, hl=None, radius=16, o=1):
    """A media card: an image (assets/...) w×h with an optional source caption under it and a highlight box.
    hl = (fx, fy, fw, fh) as fractions of the image. Returns several elements (ids id, id-cap, id-hl)."""
    out = [dict(t="img", id=id, src=src, x=x, y=y, w=w, h=h, radius=radius, o=o)]
    if caption:
        out.append(text(id + "-cap", caption, x, y + h + 14, "small", "label", mono=True, o=o))
    if hl:
        fx, fy, fw, fh = hl
        out.append(box(id + "-hl", x + fx * w - 6, y + fy * h - 6, fw * w + 12, fh * h + 12, None, "primary", 12, o))
    return out


def code(id, lines, x, y, size="label", color="soft", o=1, effect=None, params=None):
    """A code or terminal block (monospace)."""
    return text(id, "\n".join(lines) if isinstance(lines, (list, tuple)) else lines, x, y, size, color, align="left",
                weight=500, mono=True, effect=effect, params=params, o=o)


# ------------------------------------------------------------------ pictograms
# Simple line pictograms on a 100x100 grid (round strokes, width 7 at size 100; they scale with the element). Draw the
# thing as what it is with icon(...), not as a labelled box. "*" marks a filled part (drawn in the stroke colour).
ICONS = {
    "user": '<circle cx="50" cy="30" r="16"/><path d="M18 90C18 66 32 56 50 56S82 66 82 90"/>',
    "users": '<circle cx="36" cy="34" r="13"/><path d="M10 86C10 66 22 56 36 56S62 66 62 86"/><circle cx="68" cy="28" r="11"/><path d="M60 48C64 46 66 46 68 46C82 46 92 56 92 74"/>',
    "server": '<rect x="16" y="12" width="68" height="32" rx="6"/><rect x="16" y="56" width="68" height="32" rx="6"/><path d="M52 28H70M52 72H70"/>*<circle cx="32" cy="28" r="5"/><circle cx="32" cy="72" r="5"/>',
    "db": '<ellipse cx="50" cy="20" rx="34" ry="12"/><path d="M16 20V80C16 87 31 92 50 92S84 87 84 80V20M16 50C16 57 31 62 50 62S84 57 84 50"/>',
    "cloud": '<path d="M28 76H72C86 76 94 66 90 55C87 46 78 42 70 45C66 31 52 24 39 30C29 35 25 44 27 52C15 54 10 63 14 70C17 74 22 76 28 76Z"/>',
    "globe": '<circle cx="50" cy="50" r="38"/><ellipse cx="50" cy="50" rx="16" ry="38"/><path d="M12 50H88M18 31H82M18 69H82"/>',
    "phone": '<rect x="28" y="8" width="44" height="84" rx="9"/><path d="M44 80H56"/>',
    "laptop": '<path d="M20 62V22H80V62"/><path d="M8 72H92L86 80H14Z"/>',
    "cart": '<path d="M8 14H22L34 64H80L90 30H28"/><circle cx="40" cy="82" r="7"/><circle cx="74" cy="82" r="7"/>',
    "search": '<circle cx="42" cy="42" r="26"/><path d="M62 62L88 88"/>',
    "lock": '<rect x="20" y="44" width="60" height="46" rx="8"/><path d="M33 44V32C33 12 67 12 67 32V44M50 62V74"/>',
    "unlock": '<rect x="20" y="44" width="60" height="46" rx="8"/><path d="M33 44V32C33 14 62 10 66 26M50 62V74"/>',
    "key": '<circle cx="28" cy="50" r="16"/><path d="M44 50H90M76 50V64M88 50V60"/>',
    "shield": '<path d="M50 10L84 22V48C84 70 68 84 50 92C32 84 16 70 16 48V22Z"/>',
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
    "queue": '<rect x="6" y="34" width="24" height="32" rx="4"/><rect x="38" y="34" width="24" height="32" rx="4"/><rect x="70" y="34" width="24" height="32" rx="4"/>',
    "loop": '<path d="M80 52A30 30 0 1 1 70 28"/><path d="M58 18L72 28L62 42"/>',
    "arrow": '<path d="M12 50H84M62 28L86 50L62 72"/>',
    "question": '<path d="M32 32C32 14 68 12 68 32C68 46 50 46 50 62"/>*<circle cx="50" cy="80" r="5"/>',
    "idea": '<path d="M36 70C36 58 22 52 22 36C22 20 36 10 50 10S78 20 78 36C78 52 64 58 64 70Z"/><path d="M38 80H62M42 90H58"/>',
    "box": '<rect x="14" y="14" width="72" height="72" rx="8"/>',
}


def icon(id, name, x, y, size=120, color="primary", o=1, effect=None, params=None):
    """A pictogram (see ICONS) in a size x size box at (x, y), drawn in `color` (a theme role or CSS colour). Keep the id
    while it is the same thing: it moves, grows and recolours smoothly. Use it to show the thing itself (a user, a
    server, a database, a request as a packet) instead of a box with a label."""
    if name not in ICONS:
        raise KitError("icon %r: unknown name; icons are %s" % (name, ", ".join(sorted(ICONS))))
    return dict(t="icon", id=id, name=name, x=x, y=y, w=size, h=size, color=color, o=o, effect=effect, params=params)


def logo(id, x, y, size=120, o=1):
    """Kept only so older generators still build; not documented: videos carry no brand unless the user uploads one."""
    return dict(t="logo", id=id, x=x, y=y, w=size, h=size, o=o)


def emerge(el, frm, delay=0):
    """Make new element(s) come OUT of something instead of appearing where they land: copies out of their original, a
    result out of the step that made it, a child out of its parent, a packet out of its sender. frm: the id of an
    element on the previous beat (they start small at its centre) or a point (x, y). The morph carries them to their
    place while they appear. delay: seconds before they set off (give copies 0, 0.06, 0.12... to fan them out).
    Returns el (an element or a list of them)."""
    for e in el if isinstance(el, list) else [el]:
        e["frm"] = frm
        if delay:
            e["dl"] = delay
    return el


_ARITY = dict(M=2, L=2, T=2, C=6, S=4, Q=4, H=1, V=1, A=7, Z=0)


def _tx_d(d, ox, oy, s, tx, ty):
    """An SVG path's d mapped by p -> (p - (ox, oy)) * s + (tx, ty) (absolute commands; relative ones only scale)."""
    toks = _re.findall(r"[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?", d)
    out, i, cmd = [], 0, None
    X = lambda v: round((float(v) - ox) * s + tx, 2)
    Y = lambda v: round((float(v) - oy) * s + ty, 2)
    S = lambda v: round(float(v) * s, 2)
    while i < len(toks):
        if toks[i].isalpha():
            cmd = toks[i]
            out.append(cmd)
            i += 1
            if cmd in "Zz":
                continue
        n = _ARITY[cmd.upper()]
        a = toks[i:i + n]
        i += n
        if len(a) < n:
            break
        if cmd == "A":
            a = [S(a[0]), S(a[1]), a[2], a[3], a[4], X(a[5]), Y(a[6])]
        elif cmd == "a":
            a = [S(a[0]), S(a[1]), a[2], a[3], a[4], S(a[5]), S(a[6])]
        elif cmd == "H":
            a = [X(a[0])]
        elif cmd == "V":
            a = [Y(a[0])]
        elif cmd.isupper():
            a = [X(v) if k % 2 == 0 else Y(v) for k, v in enumerate(a)]
        else:
            a = [S(v) for v in a]
        out.append(" ".join("%g" % float(v) for v in a))
        if cmd == "M":
            cmd = "L"
        elif cmd == "m":
            cmd = "l"
    return " ".join(out)


# ------------------------------------------------------------------ the video

class Video:
    def __init__(self, format="short", theme="dark", music="curious", voice=None, fonts=None, css="",
                 texture="dots", radius=20, sfx=True, new_screen=None, length=None):
        """format: "short" | "long" | "square" | (width, height). theme: "dark" | "light" | a dict of colour roles
        (any subset of %s, plus "base": the theme the rest comes from). fonts: {"heading", "body", "mono", "hand"}
        families (any Google Font). css: extra CSS (classes for text(cls=), box(cls=), raw()). texture: "dots" |
        "lines" | None (the background). radius: default box corner (px). sfx: automatic sound effects on/off.
        new_screen: how new screens arrive, cycled: "build" | "cut" | "move" | "fade" | "zoom" | a transition string.
        length: (min_s, max_s) target for the length warning (Shorts default 60-90 s; None for no warning)."""
        self.f = _format(format)
        self.th, self.theme = _theme(theme)
        if music is not None and music not in MUSIC:
            raise KitError("music must be one of %s (or None)" % ", ".join(MUSIC))
        if texture not in ("dots", "lines", None):
            raise KitError('texture must be "dots", "lines" or None')
        self.music, self.voice = music, voice
        self.format = format if isinstance(format, str) else "%dx%d" % tuple(format)
        self.fonts_ = dict(DEFAULT_FONTS, **(fonts or {}))
        self.css, self.texture, self.radius, self.sfx_auto = css, texture, radius, sfx
        self.new_screen = tuple(new_screen) if new_screen else NEW_SCREEN
        self.length = length if length is not None else ((60, 90) if self.format == "short" else None)
        self.W, self.H, self.safe = self.f["w"], self.f["h"], self.f["safe"]
        self.beats = []
        self._edges = []
        self._errs = []
        self._fatal = []

    def measure(self, el):
        """The estimated box (x0, y0, x1, y1) of an element or list of elements, in canvas px, as the layout checks see it:
        text is 0.56 em per character (0.62 mono), wrapped at w (default: to the safe area's right edge), 1.08 em per line
        (1.35 mono). Use it to place things next to each other instead of guessing."""
        bs = [self._bbox(dict(e)) for e in (el if isinstance(el, list) else [el])]
        return (min(b[0] for b in bs), min(b[1] for b in bs), max(b[2] for b in bs), max(b[3] for b in bs))

    def size(self, s):
        return self.f["sizes"][s] if isinstance(s, str) else s

    @property
    def fonts(self):
        """The fonts to pass to render: every family the video can use, with its weights."""
        out, seen = [], set()
        fams = [(self.fonts_["heading"], [500, 700]), (self.fonts_["body"], [400, 500, 700]), (self.fonts_["mono"], [500]),
                (self.fonts_["hand"], [400])]
        for b in self.beats:
            fams += [(e["font"], [e.get("weight", 400)]) for e in b["els"] if e.get("font")]
        for fam, wts in fams:
            if fam in seen:
                for f in out:
                    if f["family"] == fam:
                        f["weights"] = sorted(set(f["weights"]) | set(wts))
                continue
            seen.add(fam)
            out.append({"family": fam, "weights": list(wts)})
        return out

    def beat(self, say, elements, hold=None, sfx=None, transition=None, payoff=False, stagger=0.08, camera=None):
        """One keyframe. say: the narration line (None for a silent beat: then hold= seconds). elements: a list (lists
        inside are flattened). sfx: override the automatic sound ("pop", "ding", "whoosh", "swoosh-soft", "rise" or
        "none"). transition: override how this beat arrives (e.g. "cut", "morph 0.8"). payoff: the line that pays off
        the hook (gets a ding). camera: (x, y, zoom) puts the point (x, y) of your layout at the centre of the safe area,
        zoom times bigger (push in: zoom 1.5-3 on the detail; pull back: below 1); with the same ids on both beats the
        whole picture glides there. None = the layout as written."""
        els = []
        for e in elements:
            els.extend(dict(x) for x in (e if isinstance(e, list) else [e]))
        if say is None and not hold:
            raise KitError("beat %d: a silent beat needs hold= seconds" % (len(self.beats) + 1))
        cam = None
        if camera is not None:
            cx, cy, z = (tuple(camera) + (1,))[:3]
            if not 0.1 <= z <= 10:
                raise KitError("beat %d: camera zoom must be 0.1-10" % (len(self.beats) + 1))
            x0, y0, x1, y1 = self.safe
            cam = (cx, cy, z, (x0 + x1) / 2, (y0 + y1) / 2)
            for e in els:
                self._xform(e, *cam)
        self.beats.append(dict(say=say, els=els, hold=hold, sfx=sfx, tr=transition, payoff=payoff, stagger=stagger, cam=cam))

    def _xform(self, e, ox, oy, s, tx, ty):
        """Map an element by p -> (p - (ox, oy)) * s + (tx, ty): the camera, and where an emerging element starts."""
        X = lambda v: round((v - ox) * s + tx, 2)
        Y = lambda v: round((v - oy) * s + ty, 2)
        if e["t"] == "path":
            e["pts"] = [(X(p[0]), Y(p[1])) for p in e["pts"]]
            e["d"] = _tx_d(e["d"], ox, oy, s, tx, ty)
            e["width"] = e["width"] * s
            return
        if e["t"] == "text":
            if e["size"] in ("hero", "head", "title"):
                e["hd"] = True
            if not e["w"]:
                e["w"] = self.safe[2] - e["x"]
            e["size"] = self.size(e["size"]) * s
        if e["t"] == "box":
            e["radius"] = (self.radius if e["radius"] is None else e["radius"]) * s
        if e["t"] == "img":
            e["radius"] = e["radius"] * s
        e["x"], e["y"] = X(e["x"]), Y(e["y"])
        if e.get("w"):
            e["w"] = e["w"] * s
        if e.get("h"):
            e["h"] = e["h"] * s

    # ---------------------------------------------------------------- checks
    def _bbox(self, e):
        """Estimated box of an element (text: wrapped lines at ~0.56 em per character)."""
        if e["t"] == "text":
            px = self.size(e["size"])
            em = 0.62 if e["mono"] else 0.56
            w = e["w"] or (self.safe[2] - e["x"])
            per = max(1, int(w / (px * em)))
            lines = []
            for l in _re.sub(r"\*", "", e["s"]).split("\n"):
                words, cur = l.split(" "), ""
                for wd in words:
                    if cur and len(cur) + 1 + len(wd) > per:
                        lines.append(cur)
                        cur = wd
                    else:
                        cur = (cur + " " + wd).strip()
                lines.append(cur)
            tw = min(w, max(len(l) for l in lines) * px * em)
            lx = e["x"] + (w - tw if e["align"] == "right" else (w - tw) / 2 if e["align"] == "center" else 0)
            return (lx, e["y"], lx + tw, e["y"] + len(lines) * px * (1.35 if e["mono"] else 1.08))
        if e["t"] == "path":
            xs, ys = [p[0] for p in e["pts"]], [p[1] for p in e["pts"]]
            return (min(xs), min(ys), max(xs), max(ys))
        return (e["x"], e["y"], e["x"] + e["w"], e["y"] + e["h"])

    def _check(self, n, els, cam=None):
        x0, y0, x1, y1 = self.safe
        seen = set()
        vis = [e for e in els if e.get("o", 1) > 0]
        hit = lambda a, b: a[0] < b[2] - 2 and b[0] < a[2] - 2 and a[1] < b[3] - 2 and b[1] < a[3] - 2
        inside = lambda a, b: a[0] >= b[0] - 2 and a[1] >= b[1] - 2 and a[2] <= b[2] + 2 and a[3] <= b[3] + 2
        for i, a in enumerate(vis):
            if a["t"] != "text":
                continue
            ba = self._bbox(a)
            for b in vis:
                if b is a or b["t"] == "path" or b.get("id", "").endswith("-hl"):
                    continue
                bb = self._bbox(b)
                if not hit(ba, bb):
                    continue
                if b["t"] == "text":
                    if vis.index(b) > i:
                        self._fatal.append("beat %d: text %r overlaps text %r (estimated %d,%d-%d,%d vs %d,%d-%d,%d); move one or shorten it"
                                       % ((n, a["id"], b["id"]) + tuple(int(v) for v in ba + bb)))
                elif not inside(ba, bb):
                    if b["t"] in ("box", "img", "raw") and bb[0] - 2 <= ba[0] <= bb[2] and bb[1] - 2 <= ba[1] <= bb[3]:
                        # the text starts inside this box but does not fit in it: it spills out of its card
                        self._fatal.append("beat %d: text %r spills out of %r (text %d,%d-%d,%d, box %d,%d-%d,%d): use a smaller size, a "
                                           "shorter label, a wider w or a bigger box" % ((n, a["id"], b["id"]) + tuple(int(v) for v in ba + bb)))
                    else:
                        # a label over a moving shape is normal in motion graphics: reported by the picture check, not fatal
                        self._edges.append((n, a["id"], b["id"]))
        for e in els:
            if e["id"] in seen:
                self._fatal.append("beat %d: id %r used twice in one beat" % (n, e["id"]))
            seen.add(e["id"])
            if e.get("o", 1) == 0:
                continue
            if e["t"] == "text" and self.size(e["size"]) < self.f["min"] and not (cam and cam[2] < 1):
                self._fatal.append("beat %d: text %r is %d px; the minimum is %d px" % (n, e["id"], self.size(e["size"]), self.f["min"]))
            if cam:
                continue   # under a camera the world runs past the frame: keep the detail it frames inside the safe area
            bb = self._bbox(e)
            if bb[0] < x0 - 1 or bb[1] < y0 - 1 or bb[2] > x1 + 1 or bb[3] > y1 + 1:
                (self._fatal if e["t"] == "text" else self._errs).append("beat %d: %r (%d,%d)-(%d,%d) leaves the safe area (%d,%d)-(%d,%d); move or shrink it"
                               % ((n, e["id"]) + tuple(int(v) for v in bb) + tuple(self.safe)))

    # ---------------------------------------------------------------- picture check
    def _picture(self):
        """PICTURE CHECK: words on screen, text that repeats the narration, beats where nothing physical happens, and
        camera or group moves. Printed by build(); advice, not errors."""
        stop = set(("the a an and or but so of to in on at for with is are was be been it its this that these those you your "
                    "we our they their them then than as by from into just one all can will not no").split())

        def words(e):
            if e["t"] == "text" and not e["mono"]:
                return e["s"].replace("*", "").split()
            if e["t"] == "raw":
                return _re.sub(r"<style[\s\S]*?</style>|<[^>]+>|&\w+;", " ", e["html"]).split()
            return []

        def key(ws):
            return {w.strip(".,!?;:…'\"()-").lower() for w in ws} - stop - {""}

        def geo(e):
            if e["t"] == "path":
                return [c for p in e["pts"] for c in p] + [e.get("draw", 1) * 100]
            return [e.get("x", 0), e.get("y", 0), e.get("w") or 0, e.get("h") or 0] + ([self.size(e["size"])] if e["t"] == "text" else [])

        def rng(ns):
            out, i = [], 0
            while i < len(ns):
                j = i
                while j + 1 < len(ns) and ns[j + 1] == ns[j] + 1:
                    j += 1
                out.append(str(ns[i]) if i == j else "%d-%d" % (ns[i], ns[j]))
                i = j + 1
            return ", ".join(out[:10]) + (", …" if len(out) > 10 else "")

        wc, heavy, caps, still, moving, cams, prev = [], [], [], [], 0, 0, None
        small, sx0, sy0, sx1, sy1 = [], *self.safe
        for n, b in enumerate(self.beats):
            vis = [e for e in b["els"] if e.get("o", 1) > 0 and not (e["t"] == "path" and e.get("draw", 1) <= 0)]
            if vis and not b.get("cam"):
                # how much of the safe area's long side has something in it (40 bands; lines don't count)
                tall, G, used = self.H > self.W * 1.2, 40, set()
                for e in vis:
                    if e["t"] == "path":
                        continue
                    a = self._bbox(dict(e))
                    lo, hi = ((a[1] - sy0) / (sy1 - sy0), (a[3] - sy0) / (sy1 - sy0)) if tall else ((a[0] - sx0) / (sx1 - sx0), (a[2] - sx0) / (sx1 - sx0))
                    used.update(k for k in range(G) if lo <= (k + 0.5) / G <= hi)
                if len(used) / G < 0.55:
                    small.append((n + 1, len(used) / G))
            c = sum(len(words(e)) for e in vis)
            wc.append(c)
            if c > 12:
                heavy.append(n + 1)
            said = key((b["say"] or "").split())
            old = {(e["id"], e.get("s")) for e in prev or []}
            for e in vis:
                k = key(words(e)) if e["t"] == "text" else set()
                if len(k) >= 2 and (e["id"], e["s"]) not in old and len(k & said) / len(k) >= 0.6:
                    caps.append(n + 1)
                    break
            if prev is not None and (b.get("tr_in") or "").startswith("morph"):
                pm = {e["id"]: e for e in prev}
                cm = {e["id"]: e for e in vis}
                both = [i for i in cm if i in pm]
                moved = [i for i in both if len(geo(cm[i])) != len(geo(pm[i])) or max(abs(a - b) for a, b in zip(geo(cm[i]), geo(pm[i]))) > 6]
                came = [i for i in cm if i not in pm and cm[i]["t"] != "text"]
                went = [i for i, e in pm.items() if i not in cm and e["t"] != "text"]
                if moved or came or went:
                    moving += 1
                else:
                    still.append(n + 1)
                if len(moved) >= 4 and len(moved) >= 0.5 * len(both):
                    cams += 1
            prev = vis
        avg = sum(wc) / len(wc)
        most = max(range(len(wc)), key=lambda i: wc[i])
        morphs = moving + len(still)
        lines = []
        if avg > 8 or heavy:
            lines.append("- words on screen: %.0f on average, %d at most (beat %d); aim for under 8 and no beat over 12 (code excepted)%s. "
                         "The voice tells, the picture shows: cut headers, subtitles, badges and descriptions to 1-2 word names."
                         % (avg, wc[most], most + 1, "; over 12 on beats %s" % rng(heavy) if heavy else ""))
        if caps:
            lines.append("- captions: beats %s put their own narration on screen. The voice already says it: delete that text and "
                         "make the picture do it." % rng(caps))
        if still and len(still) > morphs / 4:
            lines.append("- still beats: %d of %d change only text or colour (beats %s). Give each a physical change: something "
                         "moves, grows, splits, multiplies (emerge), draws on, travels along a route, or the camera moves."
                         % (len(still), morphs, rng(still)))
        if len(small) > len(self.beats) / 3:
            tall = self.H > self.W * 1.2
            lines.append("- frame: on %d of %d beats the picture fills under half of the safe area's %s (beats %s; %d%% on average). "
                         "Make the hero big and spread the scene over the frame%s."
                         % (len(small), len(self.beats), "height" if tall else "width", rng([n for n, _ in small]),
                            round(100 * sum(f for _, f in small) / len(small)),
                            ": a Short is tall, so stack things top to bottom and use the whole height" if tall else ""))
        if cams == 0 and len(self.beats) >= 8:
            lines.append("- camera: no camera or group moves. Push in on the detail each line is about and pull back for the "
                         "reveal (v.beat(..., camera=(x, y, zoom))), at least once per scene.")
        note = ""
        if self._edges:
            ex = ", ".join("%r over %r (beat %d)" % (a, b, n) for n, a, b in self._edges[:4])
            note = ("\n- note: text half over a shape %d times (%s%s). Fine where something passes under a label; if a "
                    "label belongs inside its shape or clear of it, move it." % (len(self._edges), ex, ", …" if len(self._edges) > 4 else ""))
        if not lines:
            return ("PICTURE CHECK: ok (%.0f words on screen on average, %d of %d beats move something, %d camera or group moves)"
                    % (avg, moving, morphs, cams)) + note
        return "PICTURE CHECK (fix before you finish; see THE ESSENCE OF MOTION GRAPHICS):\n" + "\n".join(lines) + note

    # ---------------------------------------------------------------- rendering
    def _col(self, role):
        return self.th[role] if role in self.th else role

    def _html(self, e):
        st = "left:%gpx;top:%gpx;" % (e["x"], e["y"]) if "x" in e else ""
        op = "" if e.get("o", 1) == 1 else "opacity:%g;" % e["o"]
        a = ' data-id="%s"' % e["id"]
        if e.get("ea"):
            a += ' data-ease="%s"' % e["ea"]
        if e.get("dl"):
            a += ' data-delay="%g"' % e["dl"]
        if e.get("effect"):
            a += ' data-effect="%s"' % e["effect"]
            if e.get("params"):
                a += " data-effect-params='%s'" % _j.dumps(e["params"]).replace("'", "&#39;")
        t = e["t"]
        if t == "text":
            px = self.size(e["size"])
            w = e["w"] if e["w"] else self.safe[2] - e["x"]
            body = _h.escape(e["s"])
            if not e.get("effect"):
                body = _re.sub(r"\*([^*]+)\*", r'<span class="ac">\1</span>', body)
            else:
                body = body.replace("*", "")
            cls = "a t mono" if e["mono"] else ("a t hand" if e.get("hand") else
                                               "a t hd" if e["size"] in ("hero", "head", "title") or e.get("hd") else "a t")
            if e.get("cls"):
                cls += " " + e["cls"]
            ff = "font-family:'%s',sans-serif;" % e["font"] if e.get("font") else ""
            return ('<div%s class="%s" style="%swidth:%gpx;font-size:%gpx;font-weight:%d;color:%s;text-align:%s;%s%s">%s</div>'
                    % (a, cls, st, w, px, e["weight"], self._col(e["color"]), e["align"], ff, op, body))
        if t == "box":
            fill = self._col(e["fill"]) if e["fill"] else "transparent"
            bd = "3px solid %s" % self._col(e["line"]) if e["line"] else "none"
            rad = self.radius if e["radius"] is None else e["radius"]
            return ('<div%s class="a%s" style="%swidth:%gpx;height:%gpx;background-color:%s;border:%s;border-radius:%gpx;%s"></div>'
                    % (a, " " + e["cls"] if e.get("cls") else "", st, e["w"], e["h"], fill, bd, rad, op))
        if t == "raw":
            return ('<div%s class="a" style="%swidth:%gpx;height:%gpx;%s">%s</div>' % (a, st, e["w"], e["h"], op, e["html"]))
        if t == "img":
            return ('<img%s class="a" src="%s" style="%swidth:%gpx;height:%gpx;border-radius:%gpx;object-fit:cover;%s">'
                    % (a, _h.escape(e["src"]), st, e["w"], e["h"], e["radius"], op))
        if t == "icon":
            line, _, fill = ICONS[e["name"]].partition("*")
            return ('<div%s class="a" style="%swidth:%gpx;height:%gpx;color:%s;%s"><svg viewBox="0 0 100 100" style="width:100%%;height:100%%;'
                    'overflow:visible"><g fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">%s</g>'
                    '<g fill="currentColor">%s</g></svg></div>' % (a, st, e["w"], e["h"], self._col(e["color"]), op, line, fill))
        if t == "logo":
            c = self.th["logo"]
            return ('<svg%s class="a" viewBox="0 0 100 100" style="%swidth:%gpx;height:%gpx;%s"><rect x="0.5" y="0.5" width="99" height="99" rx="23" fill="%s"/>'
                    '<path d="M26 21 L35 27 L26 33" fill="none" stroke="%s" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>'
                    '<rect x="41" y="28.5" width="16" height="5" rx="2.5" fill="%s"/><path d="M30 44 L22 79 M70 44 L78 79" fill="none" stroke="%s" stroke-width="8" stroke-linecap="round"/>'
                    '<rect x="16" y="38" width="68" height="10" rx="5" fill="%s"/></svg>'
                    % (a, st, e["w"], e["h"], op, c["tile"], c["chevron"], c["dash"], c["bench"], c["bench"]))
        if t == "path":
            dr = ' data-draw="%g"' % e["draw"] if e["draw"] < 1 or e.get("drawn") else ""
            fill = self._col(e["fill"]) if e.get("fill") else "none"
            return ('<svg class="v" viewBox="0 0 %d %d"><path%s%s d="%s" fill="%s" stroke="%s" stroke-width="%g" stroke-linecap="%s" stroke-linejoin="round" style="%s"></path></svg>'
                    % (self.W, self.H, a, dr, e["d"], fill, self._col(e["color"]), e["width"], "round" if e.get("effect") else "butt", op))
        raise KitError("unknown element type %r" % t)

    def build(self, path="deck.html"):
        if not self.beats:
            raise KitError("no beats")
        f, th = self.f, self.th
        # an emerging element starts small and invisible at its source on the beat before, so the morph carries it out
        for n in range(1, len(self.beats)):
            pb = self.beats[n - 1]
            have = {e["id"] for e in pb["els"]}
            for e in self.beats[n]["els"]:
                frm = e.get("frm")
                if frm is None or e["id"] in have:
                    continue
                if isinstance(frm, str):
                    src = next((x for x in pb["els"] if x["id"] == frm), None)
                    if src is None:
                        raise KitError("beat %d: %r emerges from %r, which is not on the beat before" % (n + 1, e["id"], frm))
                    sb = self._bbox(src)
                    px, py = (sb[0] + sb[2]) / 2, (sb[1] + sb[3]) / 2
                else:
                    px, py = frm
                    if pb.get("cam"):
                        cx, cy, z, tx, ty = pb["cam"]
                        px, py = (px - cx) * z + tx, (py - cy) * z + ty
                g = dict(e, o=0, effect=None, params=None, dl=0)
                g.pop("frm")
                eb = self._bbox(g)
                k = 1 if g["t"] == "text" else 0.25
                self._xform(g, (eb[0] + eb[2]) / 2, (eb[1] + eb[3]) / 2, k, px, py)
                pb["els"].append(g)
                have.add(g["id"])
        # a growing route new in a beat starts undrawn in the beat before, so it draws on during the morph
        for n in range(1, len(self.beats)):
            before = {e["id"] for e in self.beats[n - 1]["els"]}
            for e in self.beats[n]["els"]:
                if e["t"] == "path" and e.get("grow", True) and not e.get("effect") and e["id"] not in before and e.get("o", 1) > 0:
                    self.beats[n - 1]["els"].append(dict(e, draw=0, dl=0))
        # draw-once effects play on the beat where their element first appears; on later beats it stays as it ended
        ONCE = {"trace", "handwriting", "typing", "drift"}
        for n in range(1, len(self.beats)):
            before = {e["id"] for e in self.beats[n - 1]["els"]}
            for e in self.beats[n]["els"]:
                if e.get("effect") in ONCE and e["id"] in before and not e.get("replay"):
                    if e["effect"] == "handwriting":   # the same drawing, finished: text written by hand never shifts
                        e["params"] = dict(e.get("params") or {}, done=True)
                    else:
                        e["effect"], e["params"] = None, None
        # ids that ever use data-draw keep the attribute on every beat (so drawing animates)
        drawn = {e["id"] for b in self.beats for e in b["els"] if e["t"] == "path" and e["draw"] < 1}
        last_text, cur_id, prev, out = {}, {}, None, []
        n_new = 0
        # layout problems of every beat at once. Text that overlaps text, leaves the safe area or is too small stops the
        # build (all of them in one message, so one round of edits fixes them); shapes past the safe area are LAYOUT
        # warnings and a label over a shape is a note
        self._errs, self._fatal, self._edges = [], [], []
        for n, b in enumerate(self.beats):
            self._check(n + 1, b["els"], b.get("cam"))
        if self._fatal:
            raise KitError("%d problem(s) stop the build; fix ALL of them in ONE round of edits:\n- %s%s\n(Text boxes are estimated: "
                           "characters x 0.56 x size (0.62 mono), wrapped at w (default: to the safe area's right edge), lines x 1.08 x "
                           "size (1.35 mono). v.measure(el) returns the box: place texts with it, give side-by-side texts a w, shorten "
                           "long labels.)" % (len(self._fatal), "\n- ".join(self._fatal[:20]), "\n- … %d more" % (len(self._fatal) - 20) if len(self._fatal) > 20 else ""))
        for n, b in enumerate(self.beats):
            els = [dict(e) for e in b["els"]]
            for e in els:
                if e["t"] == "path" and e["id"] in drawn:
                    e["drawn"] = True
            ren = {}
            for e in els:     # a text that changes gets a new id: the old one fades out as a ghost, the new one enters
                if e["t"] == "text":
                    base = e["id"]
                    if base in last_text and last_text[base] != e["s"]:
                        ren[cur_id.get(base, base)] = e.get("dl", 0)
                        cur_id[base] = "%s-%d" % (base, n)
                    last_text[base] = e["s"]
                    e["id"] = cur_id.get(base, base)
            have = {e["id"] for e in els}
            shared = prev is not None and any(e["id"] in have for e in prev if e.get("o", 1) > 0)
            if b["tr"]:
                tr = b["tr"]
            elif n == 0:
                tr = None
            elif shared:
                tr = "morph %g ease=expo.out" % f["morph"]
            else:
                n_new += 1
                # a new screen mostly BUILDS (old content clears, new elements rise in one after another); a cut or a
                # quick move now and then for punch
                kind = self.new_screen[n_new % len(self.new_screen)]
                tr = {"build": "morph %g ease=expo.out" % (f["morph"] + 0.1), "cut": "cut",
                      "move": "move-left %g ease=expo.out" % f["move"], "fade": "fade 0.5",
                      "zoom": "zoom-in %g ease=expo.out" % (f["morph"] + 0.1)}.get(kind, kind)
            if tr and tr.startswith("morph") and prev:
                pos = 0
                for e in prev:   # leaving elements stay in this beat at opacity 0, at their stacking place
                    if e["id"] in have:
                        pos = 1 + next(i for i, x in enumerate(els) if x["id"] == e["id"])
                        continue
                    if e.get("o", 1) == 0:
                        continue
                    g = dict(e, o=0, effect=None, params=None)
                    if e.get("effect") == "handwriting":
                        g["effect"], g["params"] = "handwriting", dict(e.get("params") or {}, done=True)
                    g["ea"], g["dl"] = ("power1.in", ren[e["id"]]) if e["id"] in ren else ("expo.out", 0)
                    els.insert(pos, g)
                    pos += 1
            if tr and tr.startswith("morph"):
                # order of arrival: shapes and text first (one after another), then lines grow between them, then the
                # travelling dashes on routes. New elements enter at ~55% of the morph, drawn lines use the whole morph.
                before = {e["id"] for e in (prev or [])}
                st = b["stagger"] or 0
                shapes = [e for e in els if e["t"] != "path" and e["id"] not in before and e.get("o", 1) > 0 and not e.get("dl")]
                for k, e in enumerate(shapes):
                    e["dl"] = round(min(k * st, 0.6), 3)
                after = (min((len(shapes) - 1) * st, 0.6) if shapes else 0) + (0.55 * f["morph"] if shapes else 0)
                pmap = {x["id"]: x for x in (prev or [])}
                moved = any(e["t"] != "path" and e["id"] in pmap and (pmap[e["id"]].get("x"), pmap[e["id"]].get("y")) != (e.get("x"), e.get("y"))
                            for e in els)
                if moved:
                    after = max(after, 0.9 * f["morph"])   # lines grow once the shapes they join have settled
                grown = [e for e in els if e["t"] == "path" and not e.get("effect") and prev is not None
                         and any(x["id"] == e["id"] and x.get("draw", 1) < e.get("draw", 1) for x in prev)]
                for k, e in enumerate(grown):
                    e["dl"] = round(after + k * min(st, 0.05), 3)
                end = after + (len(grown) and min(st, 0.05) * (len(grown) - 1)) + f["morph"]
                for e in els:
                    if e.get("after_grow") and e["id"] not in before:
                        e["dl"] = round(end, 3)   # the dashes arrive once their track has grown
            b["tr_in"], b["els_out"] = tr, els
            prev = els
        # sound: a swoosh on new screens (at most every ~6 s of narration), a ding on the payoff
        words_since = 99
        for n, b in enumerate(self.beats):
            words = len((b["say"] or "").split())
            auto = None
            if not self.sfx_auto:
                pass
            elif b["payoff"]:
                auto = "ding 0.3"
            elif n > 0 and b["tr_in"] and not b["tr_in"].startswith("morph") and words_since >= 15:
                auto = "swoosh-soft"
            if b["sfx"]:
                auto = None if b["sfx"] == "none" else b["sfx"]
            b["sfx_out"] = auto
            words_since = 0 if auto else words_since + words
        # narration takes: one take per ~1,800 characters, split at a beat
        chars, secs = 0, []
        for n, b in enumerate(self.beats):
            a = ""
            if b["say"]:
                a += ' data-say="%s"' % _h.escape(b["say"].strip(), quote=True)
                if chars == 0 or chars + len(b["say"]) > 1800:
                    a += " data-take"
                    chars = 0
                chars += len(b["say"]) + 1
            hold = b["hold"] if b["hold"] else (1.6 if n == len(self.beats) - 1 else None)
            need = _write_hold(b["els_out"], b["tr_in"])   # the beat lasts until its writing has finished
            if need and need > (hold or 0):
                hold = round(need, 2)
            b["hold_out"] = hold or 0
            if hold:
                a += ' data-duration="%g"' % hold
            if n + 1 < len(self.beats) and self.beats[n + 1]["tr_in"]:
                a += ' data-transition="%s"' % self.beats[n + 1]["tr_in"]
            if b["sfx_out"]:
                a += ' data-sfx="%s"' % b["sfx_out"]
            els = sorted(b["els_out"], key=lambda e: 0 if e["t"] in ("box", "img") else 1)
            grid = '<div data-id="kit-grid" class="grid"></div>\n' if self.texture else ""
            secs.append('<section data-slide class="s"%s>\n%s%s\n</section>' % (a, grid, "\n".join(self._html(e) for e in els)))
        tex = {"dots": "radial-gradient(%(surface)s 2px,transparent 2px);background-size:48px 48px",
               "lines": "linear-gradient(%(surface)s 1px,transparent 1px),linear-gradient(90deg,%(surface)s 1px,transparent 1px);background-size:64px 64px",
               None: "none"}[self.texture] % th
        fo = self.fonts_
        css = (".s{background:%(bg)s;color:%(text)s;font-family:'%(body)s',sans-serif;"
               "}.grid{position:absolute;inset:0;background-image:%(tex)s}"
               ".a{position:absolute;box-sizing:border-box;margin:0;line-height:1.08;white-space:pre-wrap}"
               ".t{letter-spacing:-.02em}.hd{font-family:'%(heading)s',sans-serif}.mono{font-family:'%(mono)s',monospace;letter-spacing:0;line-height:1.35}"
               ".hand{font-family:'%(hand)s',cursive;font-weight:400;letter-spacing:0}.ac{color:%(accent)s}svg.v{position:absolute;left:0;top:0;width:%(W)dpx;height:%(H)dpx;overflow:visible}"
               % dict(th, W=self.W, H=self.H, tex=tex, **fo)) + self.css
        root = ' data-width="%d" data-height="%d" data-fps="30" data-background="%s"' % (self.W, self.H, th["bg"])
        if self.voice:
            root += ' data-voice="%s"' % self.voice
        if self.music:
            root += ' data-music="%s"' % MUSIC[self.music]
        doc = ('<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="fonts/fonts.css">'
               "<style>%s</style></head><body><main data-deck%s>\n%s\n</main></body></html>\n" % (css, root, "\n".join(secs)))
        open(path, "w", encoding="utf-8").write(doc)
        said = sum(len((b["say"] or "").split()) for b in self.beats)
        # narrated beats last as long as their line (the local voice: ~178 words/min, transitions play under the line);
        # a silent beat lasts its transition in plus its hold
        def tr_secs(tr):
            if not tr or tr.startswith("cut"):
                return 0.0
            try:
                return float(tr.split()[1])
            except (IndexError, ValueError):
                return 0.8
        silent = [b for b in self.beats if not b["say"]]
        est = (said / 178 * 60 + 2 if said else 0) + sum(b.get("hold_out", 0) + tr_secs(b.get("tr_in")) for b in silent)
        lo, hi = self.length or (0, 1e9)
        tol = min(3, 0.1 * hi)
        if not self.length or lo + tol <= est <= hi - tol * 0.7:
            warn = ""
        elif said:
            warn = "  WARNING: aim for %d-%d s by this estimate (about %d-%d spoken words)" % (lo, hi, lo * 3, hi * 3 - 15)
        else:
            warn = ("  WARNING: aim for %g-%g s: a silent beat lasts its transition plus its hold, so shorten holds and "
                    "transitions (or cut beats); never widen length= past what the user asked for" % (lo, hi))
        long = [str(n + 1) for n, b in enumerate(self.beats) if len((b["say"] or "").split()) > 12]
        if long:
            warn += "  NOTE: beats %s speak over 12 words on one still picture: split them so the picture changes on the words" % ", ".join(long)
        print("%d beats, %d spoken words (~%d s), %s %s%s" % (len(self.beats), said, round(est), self.format, self.theme, warn))
        print(self._picture())
        if self._errs:
            print("LAYOUT (shapes past the safe area, estimated; the deck was built anyway; fix the ones the contact sheet "
                  "confirms, all in one round of edits):\n- %s%s"
                  % ("\n- ".join(self._errs[:12]), "\n- … %d more" % (len(self._errs) - 12) if len(self._errs) > 12 else ""))
        print("fonts for render: %s" % _j.dumps(self.fonts))
