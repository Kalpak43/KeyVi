import html, os
E = html.escape
INK, MUT, PAN, FIL, FRM, HL, INP, BLU, LB, SEL, BG = '#fafafa', '#a1a1a1', '#171717', '#262626', '#303030', '#ffffff1a', '#ffffff26', '#2466c3', '#5fa1f3', '#0b3d91', '#0a0a0a'

# ---------- element constructors (dicts) and renderer
def B(i, x, y, w, h, bg=BG, bd=HL, **k): return dict(t='B', i=i, x=x, y=y, w=w, h=h, bg='transparent' if bg == 0 else bg, bd=bd, **k)   # 0 = transparent (inputs, outlines)
def T(i, x, y, s, tx, f='m', c=MUT, **k): return dict(t='T', i=i, x=x, y=y, s=s, tx=tx, f=f, c=c, **k)
def P(i, d, c=LB, sw=3, **k): return dict(t='P', i=i, d=d, c=c, sw=sw, **k)
def S(x, y, s, sp, f='m', **k): return dict(t='S', i=None, x=x, y=y, s=s, sp=sp, f=f, **k)
def H(i, x, y, w, h, src, sd=0, st="enter", **k): return dict(t="H", i=i, x=x, y=y, w=w, h=h, src=src, sd=sd, st=st, **k)
def C(i, x, y, w, h): return dict(t='C', i=i, x=x, y=y, w=w, h=h)
def Tc(i, x, cy, s, tx, f='m', c=MUT, **k): return T(i, x, cy - .6 * s, s, tx, f, c, **k)   # vertically centred text
def g(v): return f'{round(v, 2):g}'

def attrs(e):
    a = f' data-id="{e["i"]}"' if e.get('i') else ''
    for k, n in (('dl', 'delay'), ('ea', 'ease'), ('dr', 'draw')):
        if e.get(k) is not None and (k == 'dr' or e[k]): a += f' data-{n}="{e[k]}"'
    return a

def R(e):
    t, op = e['t'], ('' if e.get('o', 1) == 1 else f'opacity:{e["o"]};')
    pos = f'left:{g(e["x"])}px;top:{g(e["y"])}px;' if t != 'P' else ''
    box = pos + (f'width:{g(e["w"])}px;' if e.get('w') is not None else '') + (f'height:{g(e["h"])}px;' if 'h' in e else '')
    if t == 'B':
        bd = 'none' if e['bd'] is None else f'1px {"dashed" if e.get("dash") else "solid"} {e["bd"]}'
        return f'<div{attrs(e)} class="a {e.get("cls", "")}" style="{box}background-color:{e["bg"]};border:{bd};{op}"></div>'
    if t == 'T':
        cl = f'a f{e["f"]}' + (' ls' if e.get('ls') else '') + (' hd' if e.get('hd') else '') + (' wr' if e.get('w') else '')
        al = f'text-align:{e["al"]};' if e.get('al') else ''
        return f'<div{attrs(e)} class="{cl}" style="{box}font-size:{e["s"]}px;color:{e["c"]};{al}{op}">{E(e["tx"])}</div>'
    if t == 'P':
        return (f'<svg class="v" viewBox="0 0 1920 1080"{f' data-delay="{e["dl"]}"' if e.get('dl') else ''}><path{attrs(dict(e, dl=0))} d="{e["d"]}" fill="none" stroke="{e["c"]}" stroke-width="{e["sw"]}" '
                f'stroke-linecap="butt" vector-effect="non-scaling-stroke" style="{op}"/></svg>')
    if t == 'S':
        sp = ''.join(f'<span data-id="{i}" style="color:{c};{"" if o == 1 else f"opacity:{o};"}">{E(x)}</span>' for i, x, c, o in
                     [(s + (1,))[:4] for s in e['sp']])
        return f'<div{attrs(e)} class="a sp f{e["f"]}{" hd" if e.get("hd") else ""}" style="{pos}font-size:{e["s"]}px;{op}">{sp}</div>'
    if t == 'H':
        return (f'<div{attrs(e)} class="a" data-subdeck="subdecks/{e["src"]}" data-subdeck-start="{e["st"]}" '
                f'data-subdeck-delay="{e["sd"]}" style="{box}{op}"></div>')
    if t == 'C':
        return f'<div{attrs(e)} class="a" data-media style="{box}"><div class="blink"></div></div>'

def chev(cx, cy, s): return f'M{g(cx - .12 * s)} {g(cy - .06 * s)} L{g(cx)} {g(cy + .06 * s)} L{g(cx + .12 * s)} {g(cy - .06 * s)}'
def chk(cx, cy, s): return f'M{g(cx - .18 * s)} {g(cy)} L{g(cx - .04 * s)} {g(cy + .13 * s)} L{g(cx + .2 * s)} {g(cy - .15 * s)}'
def lab(i, x, y, tx, **k): return T(i, x, y, 28, tx, ls=1, **k)
def dim(els, o): return [dict(e, o=o) for e in els]

# ---------- S1-S3: agent, Select, slots
NAMES = ['createPopup', 'createSelection', 'createTypeahead']
DESC = ['Opens next to its button and stays on screen.', 'Pick one or many, with Shift and Ctrl like a file manager.', 'Type a few letters to jump to an item.']
ROWS = ['Development', 'Staging', 'Production']
GRID = B('grid', 0, 0, 1920, 1080, 'transparent', None, cls='grid')

def agent(chip=None, pieces=False):
    L = [B('ag', 96, 216, 432, 792, PAN), lab('ag-l', 128, 244, 'AGENT'), T('ag-p', 128, 936, 36, '>'), C('ag-cur', 156, 940, 20, 36)]
    if chip is not None: L += [B('sp', chip, 556, 352, 112, FIL, INP), T('chip-t', chip + 32, 583.2, 48, '<Select />', c=INK)]
    if pieces:
        for k, n in enumerate(NAMES): L += [B(f'ak{k+1}', 128, 300 + 84 * k, 368, 64, FIL, INP), Tc(f'akt{k+1}', 152, 332 + 84 * k, 28, n, c=INK)]
    return L

BIG = dict(x=624, y=216, w=1200, h=600, p=40, ldy=32, tdy=96, th=104, ts=52, gap=24, rh=100, rs=48, ins=12)
SMALL = dict(x=624, y=216, w=588, h=384, p=24, ldy=20, tdy=72, th=64, ts=30, gap=12, rh=64, rs=30, ins=10)

def rows(x, top, rh, s, o=1, r3=INK, dl=0, pre='r', names=ROWS):
    return [Tc(f'{pre}{i+1}', x, top + i * rh + rh / 2, s, n, 'g', r3 if i == 2 else INK, o=o, dl=dl) for i, n in enumerate(names)]

def select(G, o=1, dl=0):
    x, y, w, p, th, rh, i = G['x'], G['y'], G['w'], G['p'], G['th'], G['rh'], G['ins']
    iw, ty = w - 2 * p, y + G['tdy']; py = ty + th + G['gap']; tx = x + p + round(.3 * th)
    return [B('sp', x, y, w, G['h'], BG, FRM if G is SMALL else HL, o=o), lab('sl', x + p, y + G['ldy'], 'SELECT', o=o, dl=dl),
            B('pt0', x + p, ty, iw, th, PAN, INP, o=o, dl=dl), Tc('st', tx, ty + th / 2, G['ts'], 'Production', 'g', INK, o=o, dl=dl),
            P('pch0', chev(x + p + iw - th / 2, ty + th / 2, th), MUT, 3, o=o, dl=dl),
            B('pp0', x + p, py, iw, 3 * rh + 2 * i, PAN, HL, o=o, dl=dl), B('psel', x + p + 6, py + i + 2 * rh, iw - 12, rh, SEL, None, o=o, dl=dl),
            *rows(tx, py + i, rh, G['rs'], o, dl=dl), P('pchk0', chk(x + p + iw - rh / 2, py + i + 2.5 * rh, rh), LB, 4, o=o, dl=dl)]

def exploded(f):   # f = current piece (0 = none yet)
    op = lambda k: 1 if f in (0, k) else .4
    L = [B('sp', 96, 96, 1728, 912), lab('sl', 136, 128, 'SELECT'),
         B('pt0', 160, 220, 640, 96, PAN, INP, o=op(1)), Tc('st', 190, 268, 44, 'Production', 'g', INK, o=op(1)), P('pch0', chev(752, 268, 96), MUT, 3, o=op(1)),
         B('pp0', 160, 340, 640, 300 if f else 0, PAN, HL, o=op(1)), *rows(190, 346, 96, 44, op(1) if f else 0, LB if f == 3 else INK, .9 if f == 3 else 0),
         B('psel', 880, 412, 440, 96, SEL if f >= 2 else FIL, None, o=op(2)), P('pchk0', chk(1270, 460, 96), LB, 4, o=op(2), dr=int(f >= 2)),
         B('pta', 1400, 220, 384, 112, PAN, INP, o=op(3))]
    if f >= 2: L += [B('psel2', 880, 524, 440, 96, SEL, None, o=op(2)), P('pchk2', chk(1270, 572, 96), LB, 4, o=op(2))]
    if f == 3: L.append(H('ta-host', 1424, 236, 336, 80, 'type-pro.html', .4))
    for k, (x0, b) in enumerate(zip((160, 880, 1400), (640, 620, 332)), 1):
        cur = f == k
        L.append(P(f'le{k}', f'M{x0 + 28} {b} V720', LB, 2, dr=int(f >= k), o=1 if cur else .35))
        if f >= k:
            L += [B(f'co{k}', x0, 720, 56, 56, BLU if cur else BG, BLU if cur else FRM), Tc(f'co{k}t', x0 + 19, 748, 30, str(k), c=INK if cur else MUT),
                  T(f'n{k}', x0, 796, 40, NAMES[k - 1], c=INK if cur else MUT), T(f'd{k}', x0, 856, 28, DESC[k - 1], 'g', MUT, w=(640, 440, 384)[k - 1])]
    return [dict(e, o=1) if f == 3 and e['i'] in ('pp0', 'r3') else e for e in L]

SLOT = dict(b=(1236, 216, 'AUTOCOMPLETE'), c=(624, 624, 'COMBOBOX'), d=(1236, 624, '?'))
def empty(k, dl=0):
    x, y, n = SLOT[k]
    return [B('s' + k, x, y, 588, 384, BG, INP, dash=1, dl=dl), lab('l' + k, x + 24, y + 20, n, dl=dl)]

def built(k, typing=True):
    x, y, n = SLOT[k]
    L = [B('s' + k, x, y, 588, 384, BG, FRM)]
    if k == 'b':
        return L + [lab('lb', x + 24, y + 20, n), B('ai', x + 24, y + 72, 540, 64, BG, INP),
                    H('ac-host', x + 40, y + 80, 508, 48, 'type-gra.html' if typing else 'type-gra-rest.html', .3 if typing else 0, 'enter' if typing else 'hold'),
                    B('ap', x + 24, y + 148, 540, 84, PAN, HL), B('as', x + 30, y + 158, 528, 64, SEL, None),
                    Tc('ar', x + 48, y + 190, 30, 'Grace Hopper', 'g', INK), P('ack', chk(x + 532, y + 190, 64), LB, 4)]
    if k == 'c':
        return L + [lab('lc', x + 24, y + 20, n), B('ci', x + 24, y + 72, 460, 64, BG, INP), B('cbn', x + 492, y + 72, 72, 64, PAN, INP),
                    P('cch', chev(x + 528, y + 104, 64), MUT, 3),
                    H('cb-host', x + 40, y + 80, 428, 48, 'type-sta.html' if typing else 'type-sta-rest.html', .3 if typing else 0, 'enter' if typing else 'hold'),
                    B('cp3', x + 24, y + 148, 540, 212, PAN, HL), B('cs3', x + 30, y + 222, 528, 64, SEL, None),
                    *rows(x + 48, y + 158, 64, 30, pre='cr'), P('ck3', chk(x + 532, y + 254, 64), LB, 4)]
    return L + [T('ld', x + 516, y + 12, 64, '?', c=LB), B('d-ta', x + 32, y + 66, 220, 56, BG, INP), B('dcar', x + 52, y + 78, 3, 32, INK, None),
                B('d-sel', x + 32, y + 166, 220, 56, SEL, None), P('dchk', chk(x + 222, y + 194, 56), INK, 3),
                B('d-pop', x + 284, y + 96, 260, 150, PAN, HL), P('dl1', f'M{x + 252} {y + 120} H{x + 284}', FRM, 2), P('dl2', f'M{x + 252} {y + 194} H{x + 284}', FRM, 2)]

# ---------- S4: bento
CARDS = [('createTypeahead', 'Type a few letters to jump to an item.'), ('createPopup', 'Opens next to its button and stays on screen.'),
         ('createSelection', 'Pick one or many, with Shift and Ctrl.'), ('createRovingFocus', 'Arrow keys move through a list, with one Tab stop.'),
         ('createReorder', 'Sort a list with a pointer or the keyboard.'), ('createResize', 'Resize boxes from their handles.'),
         ('createViewport', 'Pan and zoom a canvas.'), ('createVirtualizer', 'Renders only the rows you can see.')]
CID = {1: 'd-ta', 2: 'd-pop', 3: 'd-sel'}
def bento(lit, delays={}, blue=(), o=1, dl=0):   # every card always complete; cards not yet learned at .3
    L = [T('bt', 96, 92, 84, 'Behaviors', 'g', INK, hd=1, o=o)]
    for k in range(1, 9):
        x, y = 96 + 432 * ((k - 1) % 4), 216 + 220 * ((k - 1) // 4); q, d = (o if k in lit else .3), delays.get(k, dl)
        L += [B(CID.get(k, f'cb{k}'), x, y, 433, 221, BG, HL, o=o), T(f'cn{k}', x + 24, y + 24, 28, f'0{k}', c=LB if k in blue else MUT, o=q, dl=d),
              T(f'cm{k}', x + 24, y + 68, 36, CARDS[k - 1][0], c=INK, o=q, dl=d), T(f'cd{k}', x + 24, y + 116, 28, CARDS[k - 1][1], 'g', MUT, w=388, o=q, dl=d)]
    return L
STRIP = [B('cs', 96, 700, 1728, 160)]
SKILL = lambda typing: STRIP + [lab('skl', 136, 716, 'AGENT SKILL'),
                                H('sk-host', 136, 756, 1600, 64, 'skill.html' if typing else 'skill-rest.html', .35 if typing else 0, 'enter' if typing else 'hold')]

# ---------- S5-S6: workspace
CODE = [[('k0', 'const userPicker = definePrimitive({')], [('k1', '  name: "user-picker",')], [('k2', '  api: (context) => {')],
        [('k3a', '    const change = '), ('tk3', 'createChange'), ('k3b', '(context)')],
        [('k4a', '    const popup = '), ('tk4', 'createPopup'), ('k4b', '(context, …)')],
        [('k5a', '    const listbox = '), ('tk5', 'createListbox'), ('k5b', '(context, …)')],
        [('k6a', '    const selection = '), ('tk6', 'createSelection'), ('k6b', '(context, …)')]]
def code(s, x, lh, cur=None, stagger=False):
    y0 = 410 if s > 30 else 380
    L = [S(x, y0 + lh * i, s, [(a, t, (LB if a == cur else INK) if a.startswith('tk') else MUT) for a, t in ln], dl=round(.04 * i, 2) if stagger else 0)
         for i, ln in enumerate(CODE)]
    if cur:
        i = int(cur[2]); n = sum(len(t) for _, t in CODE[i]); cy = y0 + lh * i + .6 * s
        L += [B('cm', x + n * .6 * s + 24, cy - 26, 52, 52, 0, BLU), Tc('cmt', x + n * .6 * s + 41, cy, 30, '4123'[i - 3], c=LB)]
    return L

PEOPLE = ['Ada Lovelace', 'Alan Turing', 'Grace Hopper']
TABS = ['REACT', 'VUE', 'SVELTE', 'SOLID', 'WEB COMPONENTS']; TX = [0]
for t in TABS: TX.append(TX[-1] + len(t) * 16.8 + 32 + 8)
def tabs(x, a, dl=0):   # a = highlighted tab, -1 none yet
    L = [B('tb', x + TX[max(a, 0)], 312, (len(TABS[a]) * 16.8 + 32) if a >= 0 else 0, 44, BLU, None, dl=dl)]
    L += [Tc(f'tl{i}', x + TX[i] + 16, 334, 28, t, c=INK if i == a else MUT, dl=dl) for i, t in enumerate(TABS)]
    if a >= 0: L.append(T('fn', x, 376, 56, TABS[a].title() if a < 4 else 'Web Components', 'g', INK, hd=1))
    return L
def picker(x, w, dl=0, chosen=0, fw=None):   # fw: framework tab shown (-1 none yet), None = bridge layout; chosen: 0 none, 1 gate pending, 2 selected
    iw = w - 64; d2 = .3 if chosen == 2 else 0
    L = [B('pk', x, 288 if fw is not None else 96, w, 720 if fw is not None else 912),
         B('pt', x + 32, 500, iw, 80, PAN, INP, dl=dl), Tc('ptt', x + 64, 540, 36, 'Grace Hopper' if chosen == 2 else 'Assign to', 'g', INK if chosen == 2 else MUT, dl=dl or d2),
         P('pch', chev(x + 32 + iw - 40, 540, 80), MUT, 3, dl=dl), B('pp', x + 32, 596, iw, 244, PAN, HL, dl=dl)]
    if chosen: L += [B('ps', x + 38, 758, iw - 12 if chosen == 2 else 0, 76, SEL, None, dl=d2)]
    L += rows(x + 64, 606, 76, 36, dl=dl, pre='pr', names=PEOPLE)
    if chosen: L.append(P('pck', chk(x + 32 + iw - 38, 796, 76), LB, 4, dr=int(chosen == 2), dl=d2))
    L += tabs(x + 32, fw, dl) if fw is not None else [lab('pkl', x + 32, 128, 'USER PICKER')]
    return L

def bridge(step, snap=3):   # step 0 snapshot (snap = lines shown), 1 request waits at the gate, 2 allowed
    L = [B('cdp', 96, 96, 684, 912, PAN), lab('bl', 136, 128, 'AGENT BRIDGE')] + \
        [T(f'sn{i}', 136, 300 + 60 * i, 36, t, c=INK if i == 0 else MUT, dl=(0, 0, .9)[i] if step == 0 else 0)
         for i, t in enumerate(['agent.snapshot()', 'user-picker', '  actions  setValue'][:snap])]
    w1 = .5 if step == 1 else 0
    L.append(P('bk1', 'M736 540 H836', LB, 3, dr=int(step >= 1), dl=w1 + .5 if step == 1 else 0))
    if step:
        L += [T('sv', 136, 516, 40, 'setValue("Grace Hopper")', c=LB, dl=w1), B('gate', 836, 504, 72, 72, BLU if step == 2 else BG, BLU if step == 2 else FRM, dl=w1),
              P('gck', chk(872, 540, 72), INK, 4, dr=int(step == 2)), P('bk2', 'M908 540 H1172', LB, 3, dr=int(step == 2), dl=.2 if step == 2 else 0)]
    if step == 2: L.append(T('gl', 812, 424, 40, 'allow', c=INK))
    return L + picker(1140, 684, chosen=step)

def bench(d):
    L = []
    for r, (h, res) in enumerate([('TIME', 'more than 2× as fast'), ('COST', 'less than ½ the cost')]):
        top = 280 + 340 * r
        L += [lab(f'bh{r}', 96, top, h), P(f'g{r}', f'M560 {top + 80} H1760', FIL, 40), lab(f'gl{r}', 96, top + 63, 'BROWSER TOOLS'),
              P(f'b{r}', f'M560 {top + 150} H1060', BLU, 40, dr=d[r]), lab(f'ul{r}', 96, top + 133, 'UI SDK AGENT BRIDGE', c=INK),
              P(f't{r}', f'M1160 {top + 46} V{top + 184}', MUT, 2), lab(f'th{r}', 1150, top, '½')]
        if d[r]: L.append(Tc(f'res{r}', 1200, top + 150, 48, res, 'g', INK, dl=.4))
    return L

def end(st):
    L = [lab('wm', 96, 96, 'UI SDK'), S(96, 300, 84, [('h1a', 'A library of ', INK), ('hw', 'behaviors', LB if st == 0 else INK)], 'g', hd=1)]
    if st:
        c = LB if st == 1 else INK
        L += [S(96, 400, 84, [('h2a', 'for agents to ', INK), ('hb', 'build', c), ('h2b', ' and ', INK), ('hd', 'drive', c)], 'g', hd=1),
              S(96, 500, 84, [('h3', 'the next generation of user interfaces.', INK)], 'g', hd=1, dl=.08 if st == 1 else 0)]
        w = 340 if st == 2 else 0
        L += [B('bd', 96, 700, w, 88, INK, None), B('bc', 460, 700, w, 88, BLU, None, dl=.06 if st == 2 else 0)]
    if st == 2:
        L += [Tc('bdt', 96, 744, 32, 'Read the Docs', 'g', BG, w=340, al='center', dl=.15), Tc('bct', 460, 744, 32, 'Copy Prompt', 'g', INK, w=340, al='center', dl=.21),
              T('url', 860, 718, 44, 'ui-sdk.dev', dl=.12)]
    return L

# ---------- beats: (id, data-say, transition INTO this beat, min hold, sfx, elements)
M = lambda d, e='expo.out': f'morph {d} ease={e}'
QA = [T('l5', 96, 236, 28, 'HOW YOU BUILD COMPONENTS', ls=1), T('hq', 96, 300, 96, 'How do you build a component?', 'g', INK, hd=1)]
PROMPT = lambda typing: [B('pr', 96, 96, 1728, 144, PAN), lab('prl', 128, 112, 'AGENT'),
                         H('pr-host', 128, 154, 1600, 64, 'prompt.html' if typing else 'prompt-rest.html', .35 if typing else 0, 'enter' if typing else 'hold')]
CODEP = [B('cdp', 96, 288, 1728, 720, PAN), T('cpl', 136, 312, 28, 'user-picker.ts')]
SLOTS0 = [*empty('b', .06), *empty('c', .12), *empty('d', .18)]
BEATS = [
    ('s0', None, None, .5, None, agent(-440)),
    ('s1-a', 'Give an AI agent a Select component,', M(.7), None, None, agent(136)),
    ('s1-b', 'and it can build a Select.', M(.8), 1.0, 'swoosh-soft', agent() + select(BIG, dl=.2)),
    ('s1-c', 'And only a Select.', M(.8, 'power2.inOut'), 1.8, None, agent() + select(SMALL) + SLOTS0),
    ('s2-a', 'Now give it the pieces instead.', M(1.0, 'power2.inOut'), 1.2, 'snap', exploded(0)),
    ('s2-b', 'The popup: it opens next to its button.', M(.6), None, None, exploded(1)),
    ('s2-c', 'Selection, for picking one or many.', M(.6), None, None, exploded(2)),
    ('s2-d', 'And type-ahead: type a few letters to jump to an item.', M(.6), 2.2, None, exploded(3)),
    ('s3-a', 'With those three pieces, it can build a Select,', M(1.0, 'power2.inOut'), None, None, agent(pieces=True) + select(SMALL) + [e for k in 'bcd' for e in empty(k)]),
    ('s3-b', 'an autocomplete,', M(.5), .6, None, dim(agent(pieces=True), .5) + dim(select(SMALL), .55) + built('b') + empty('c') + empty('d')),
    ('s3-c', 'a combo box,', M(.5), .6, None, dim(agent(pieces=True), .5) + dim(select(SMALL) + built('b', 0), .55) + built('c') + empty('d')),
    ('s3-d', 'or a component nobody has thought of yet.', M(.6), 2.2, None, dim(agent(pieces=True), .5) + dim(select(SMALL) + built('b', 0) + built('c', 0), .55) + built('d')),
    ('s4-a', 'U I S D K calls these pieces behaviors.', M(1.0, 'power2.inOut'), None, None, bento((1, 2, 3), blue=(1, 2, 3), dl=.3) + [B('cs', 96, 656, 1728, 0)]),
    ('s4-b1', 'Paste one prompt, and your agent gets the U I S D K skill.', M(.6), None, None, bento((1, 2, 3)) + SKILL(True)),
    ('s4-b2', 'It learns them all, and how they fit together.', M(.6), None, None, bento(range(1, 9), {4: 0, 5: .06, 6: .12, 7: .18, 8: .24}) + SKILL(False)),
    ('s4-c', 'More than fifty, built for your agents.', M(.6), None, 'tick 0.35',
     bento(range(1, 9), o=.45) + STRIP + [H('cnt', 136, 708, 360, 144, 'count.html', .35), lab('cl', 560, 766, 'BEHAVIORS, BUILT FOR YOUR AGENTS')]),
    ('s5-a', 'So how do you build a component?', 'move-up 0.45 ease=expo.inOut', None, 'whoosh', QA),
    ('s5-b', "You don't. Ask your agent.", M(.6), None, None,
     dim(QA, .45) + [S(96, 430, 96, [('ha1', "You don't. Ask your ", INK), ('ha2', 'agent.', LB)], 'g', hd=1), B('pr', 990, 545, 0, 0, PAN)]),
    ('s5-c', 'Say you need a picker,', M(.8), 1.0, 'type 0.35', PROMPT(True) + [B('cdp', 96, 240, 1728, 0, PAN)]),
    ('s5-d', 'and it puts one together from behaviors:', M(.8), None, None, PROMPT(False) + CODEP + code(44, 136, 80, stagger=True)),
    ('s5-e', 'a popup,', M(.35), .5, None, PROMPT(False) + CODEP + code(44, 136, 80, 'tk4')),
    ('s5-f', 'a list box,', M(.35), .5, None, PROMPT(False) + CODEP + code(44, 136, 80, 'tk5')),
    ('s5-g', 'selection,', M(.35), .5, None, PROMPT(False) + CODEP + code(44, 136, 80, 'tk6')),
    ('s5-h', 'and a change that tells your app who you picked.', M(.35), None, None,
     PROMPT(False) + CODEP + code(44, 136, 80, 'tk3') + [B('pk', 1824, 288, 0, 720)]),
    *[(f's5-i{a + 1}', say, M(.9, 'power2.inOut') if a < 0 else M(.25), None, None,
       PROMPT(False) + [B('cdp', 96, 288, 864, 720, PAN), T('cpl', 136, 312, 28, 'user-picker.ts')] + code(28, 116, 48) + picker(1000, 824, dl=.3 if a < 0 else 0, fw=a))
      for a, say in enumerate(['You get a new component,', 'in React,', 'View,', 'Svelt,', 'Solid,', 'or Web Components.'], -1)],
    ('s6-a', 'Then the agent uses what it built.', M(.8), None, None, bridge(0, 1)),
    ('s6-a2', 'It sees every component, and the actions it can take.', M(.6), None, None, bridge(0)),
    ('s6-b', 'It reads the page and works the controls, without screenshots.', M(.7), None, None, bridge(1)),
    ('s6-c', 'And your app decides which actions to allow.', M(.6), None, 'click 0.6', bridge(2)),
    ('s6-d0', None, 'zoom-in 0.6 amount=2 cut ease=power2.inOut', .5, None, bench((0, 0))),
    ('s6-d', 'Working the controls directly makes it more than twice as fast,', M(.9), None, None, bench((1, 0))),
    ('s6-e', 'at less than half the cost.', M(.9), 2.0, None, bench((1, 1))),
    ('s7-a', 'U I S D K: a library of behaviors', 'zoom-out 0.7 amount=1.6 cut ease=expo.inOut', None, None, end(0)),
    ('s7-b', 'for agents to build and drive the next generation of user interfaces.', M(.7), None, None, end(1)),
    ('s7-c', 'Start building at U I S D K dot dev.', M(.6), 5.0, None, end(2)),
]

CSS = """.s{background:#0a0a0a;color:#fafafa}
.a{position:absolute;box-sizing:border-box;margin:0;white-space:pre;line-height:1.2}
.fm{font-family:"Geist Mono",monospace}.fg{font-family:"Geist",sans-serif}
.ls{letter-spacing:.12em}.hd{letter-spacing:-.045em}.wr{white-space:normal}
.sp>span{display:inline-block;white-space:pre}
.grid{background-image:linear-gradient(#1b1b1b 1px,transparent 1px),linear-gradient(90deg,#1b1b1b 1px,transparent 1px);background-size:96px 96px}
svg.v{position:absolute;left:0;top:0;width:1920px;height:1080px;overflow:visible}
.blink{width:100%;height:100%;background:#fafafa;animation:bl 1s steps(1,end) infinite}
@keyframes bl{50%{opacity:0}}"""

def page(w, h, css, body, root=''):
    return (f'<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="{"../" if root == "" else ""}fonts/fonts.css">'
            f'<style>{css}</style></head><body><main data-deck data-width="{w}" data-height="{h}"{root}>{body}</main></body></html>\n')

def ids(els): return {x[0] for e in els if e['t'] == 'S' for x in e['sp']} | {e['i'] for e in els if e['t'] != 'S' and e.get('i')}
cur, last, prev, secs = {}, {}, None, []   # ghosts: see above
for n, (bid, say, tin, hold, sfx, els) in enumerate(BEATS):
    els, ren = [dict(e) for e in els], {}   # ren: old id of a changed text -> delay of its replacement
    for e in els:
        if e['t'] == 'T' and e.get('i'):
            b = e['i']
            if last.get(b, e['tx']) != e['tx']: ren[cur.get(b, b)] = e.get('dl', 0); cur[b] = f'{b}-{n}'
            last[b], e['i'] = e['tx'], cur.get(b, b)
    if prev and tin and tin.startswith('morph'):   # each ghost keeps its stacking place: after the last element before it that both keyframes have
        have, pos = ids(els), 0
        for e in prev:
            mine = ids([e])
            if mine & have: pos = 1 + next(k for k, x in enumerate(els) if ids([x]) & mine); continue
            if e['t'] == 'C' or e.get('o', 1) == 0 or (e['t'] == 'H' and not e['src'].endswith('-rest.html')) or not mine: continue
            if e['t'] == 'S': gh = dict(e, sp=[(x[0], x[1], x[2], 0) for x in e['sp']], dl=0, ea='expo.out')
            elif e['i'] in ren: gh = dict(e, o=0, dl=ren[e['i']], ea='power1.in')   # old text fades as its replacement arrives
            else: gh = dict(e, o=0, dl=0, ea='expo.out')
            els.insert(pos, gh); pos += 1
    prev = els
    nxt = BEATS[n + 1][2] if n + 1 < len(BEATS) else None
    a = (f' data-say="{E(say)}"' if say else '') + (' data-take' if bid == 's1-a' else '') + (f' data-duration="{hold}"' if hold else '') + \
        (f' data-transition="{nxt}"' if nxt else '') + (f' data-sfx="{sfx}"' if sfx else '')
    secs.append(f'<section data-slide class="s"{a}>\n' + '\n'.join(R(e) for e in sorted([GRID] + els, key=lambda e: e['t'] != 'B')) + '\n</section>')
open('deck.html', 'w').write(page(1920, 1080, CSS, '\n'.join(secs),
     ' data-fps="30" data-background="#0a0a0a" data-music="calm minimal electronic, soft pulse, focused" data-voice="af_heart"'))

# ---------- sub-decks
os.makedirs('subdecks', exist_ok=True)
KC = """.kt{position:absolute;left:0;top:0;height:100%;display:flex;align-items:center;white-space:pre;color:#fafafa}
.kc{display:inline-block;width:3px;height:1.1em;background:#fafafa;margin-left:3px}.kw{display:inline-block}
.kb{animation:KB 1s steps(1,end) infinite}@keyframes KB{50%{opacity:0}}
.km{font-family:"Geist Mono",monospace}.kg{font-family:"Geist",sans-serif}"""
def sub(name, w, h, frames, holds, tr='cut', css=KC):
    body = ''.join(f'<section data-slide data-duration="{hd}"' + (f' data-transition="{tr}"' if i < len(frames) - 1 else '') + f'>{f}</section>\n'
                   for i, (f, hd) in enumerate(zip(frames, holds)))
    open(f'subdecks/{name}', 'w').write(page(w, h, css.replace('KB', 'b' + name.split('.')[0].replace('-', '')), body))
def txt(t, f, s, caret=None):
    c = '' if caret is None else ('<span class="kw" data-media><span class="kc kb"></span></span>' if caret == 'blink' else '<span class="kc"></span>')
    return f'<div class="kt k{f}" style="font-size:{s}px"><span>{E(t)}</span>{c}</div>'
def typing(name, w, h, text, f, s, step, rest=True):
    n = len(text)
    sub(name + '.html', w, h, [txt(text[:i], f, s, 'blink' if i == n else 'on') for i in range(n + 1)], [step] * (n + 1))
    if rest: sub(name + '-rest.html', w, h, [txt(text, f, s)], [.1])
typing('type-pro', 336, 80, 'pro', 'm', 48, .12, False)
typing('type-gra', 508, 48, 'gra', 'g', 30, .1)
typing('type-sta', 428, 48, 'sta', 'g', 30, .1)
typing('prompt', 1600, 64, 'Build a user picker.', 'm', 44, .05)
typing('skill', 1600, 64, 'npx skills@latest add vercel-labs/ui --skill ui-sdk', 'm', 32, .034)
sub('count.html', 360, 144, [txt(v, 'g', 96) for v in ('08', '16', '24', '32', '40', '50+')], [.1] * 6)

words = sum(len(b[1].split()) for b in BEATS if b[1])
print(f'{len(BEATS)} keyframes, {words} spoken tokens; zoom target k2 y=540 spans x 908-1172 -> distance from (960,540): 0 px; '
      f'longest code line at 28px ends x={116 + max(sum(len(t) for _, t in l) for l in CODE) * 16.8:.0f} (panel edge 960)')
