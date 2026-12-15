"""Hash maps and collisions in ~75 s, 16:9, narrated. Warm paper look, Manrope + IBM Plex Mono.
Idea: a key goes through a hash box and lands straight in its bucket; two keys can land in the same one (a chain);
too many keys per bucket and the table doubles, every key moving to its new home."""
from kv import *

v = Video("long", look=Look(bg="#F4EFE6", ink="#1D1B18", muted="#8A8172", accent="#E4572E", accent2="#2E86AB",
                            accent3="#3BA55C", surface="#FFFDF8", line="#CFC6B6", font="Manrope", weight=800, body=700,
                            mono="IBM Plex Mono", texture="grid", radius=14),
          music="light plucky", target=75)

KEYS = {"cat": 3, "dog": 6, "owl": 3, "emu": 1, "yak": 6}       # our made-up hash, mod 8
NEW = {"cat": 11, "dog": 6, "owl": 3, "emu": 9, "yak": 14}      # the same keys, mod 16

# ---- 1. the promise
v.scene("promise")
title = Text("Hash *maps*", size=230, at=(0, -60))
sub = Text("find anything in one step", size=84, color="muted", at=(0, 190))
hero = Group(title, sub)             # moving the title carries its subtitle
v.beat("How does a program find one word among millions, instantly?", show(title, how="pop"), show(sub, at=0.4))
mark = Icon("hash", at=(0, 150), size=300, color="accent")
v.beat("It doesn't search at all. It computes where the word must be.", hide(sub), move(title, to=(0, -190), scale=0.8),
       show(mark, how="pop"), animate(mark, "0%,100%{rotate:-10deg} 50%{rotate:10deg}", dur=1.6, loop=True))

# ---- 2. a key goes in: hash, mod, bucket. Two full-width rows: keys + hash on top, big buckets below.
v.scene("insert", transition="push-left")
B = array([""] * 8, at=(0, 70), cell=190, tall=260, size="body")
box = Rect(520, 210, at=(0, -330), fill="ink", stroke=None, label="hash", color="bg", size=80)
keys = {k: Pill(k, at=(-700, -330), fill="accent2", color="bg", size=56) for k in KEYS}
eq = Text("", font="mono", size=56, color="muted", at=(620, -330))
eight = Text("*8* buckets", size=110, at=(0, -330))
cat = keys["cat"]
below = lambda i, n=1: (B.slot(i)[0], B.slot(i)[1] + 300 * n)
v.beat("Picture eight empty buckets,", show(B, stagger=0.04), show(eight, how="rise"))
v.beat("and a hash function: a box that turns any key into a number.", hide(eight), show(box, how="pop", at=0.2),
       sfx="pop")
v.beat("Drop in cat,", show(cat, how="rise"), travel(cat, along=[cat, (-380, -330)], dur=1.0), pulse(box, at=1.0))
v.beat("out comes a big number, and modulo eight gives bucket three.",
       show(eq, how="fade"), style(eq, text="% 8 = *3*"), travel(cat, along=[cat, box, B.slot(3)], dur=1.4),
       style(B[3], stroke="accent2", width=7))
v.beat("Looking cat up later is the same trip: hash, then go straight there.", pulse(B[3]),
       focus(box, B[3], cat, eq))

# ---- 3. collisions
v.scene("collide", transition="morph", keep=[B, box, cat, eq])
for k in ("dog", "emu"):
    v.beat(None, undim() if k == "dog" else [], show(keys[k], how="rise"),
           travel(keys[k], along=[keys[k], box, B.slot(KEYS[k])], dur=1.4), style(eq, text="%s → *%d*" % (k, KEYS[k])),
           hold=0.4)
owl = keys["owl"]
chain = Arrow((B.slot(3)[0], B.slot(3)[1] + 205), below(3), color="accent", width=6)   # starts under the index
v.beat("Then owl hashes to three as well. That's a collision.", show(owl, how="rise"),
       travel(owl, along=[owl, box, (B.slot(3)[0], B.slot(3)[1] - 175)], dur=1.4), style(eq, text="owl → *3*"),
       shake(B[3], at=1.6), sfx="thud")
v.beat("So bucket three keeps a short chain: cat, then owl.",
       move(owl, to=below(3)), draw(chain), style(B[3], stroke="accent"), camera(fit=[B[2], B[4], owl]))
v.beat("Finding owl now means one hash plus a walk down a tiny list.", camera(), pulse(owl),
       travel(Dot(at=B.slot(3), color="accent", r=20), along=[B.slot(3), below(3)], dur=1.0))

# ---- 4. load and resize
load = Text("load 4 / 8", font="mono", size=60, at=(-650, -330))
chain2 = Arrow((B.slot(6)[0], B.slot(6)[1] + 205), below(6), color="accent", width=6)
v.scene("grow", transition="morph", keep=[B, box, eq, chain] + list(keys.values()))
v.beat("Every key added fills the table a little more.", show(keys["yak"], how="rise"),
       travel(keys["yak"], along=[keys["yak"], box, below(6)], dur=1.4), draw(chain2, at=1.4),
       show(load, how="fade"), style(load, text="load *5* / 8"))
v.beat("Past about three quarters full, chains get long and lookups slow down.", style(load, color="accent"),
       pulse(load))
B2 = array([""] * 16, at=(0, 70), cell=100, tall=260, size="small")
v.beat("So the map doubles to sixteen buckets and re-hashes every key.", hide(B, chain, chain2, how="fade"),
       show(B2, stagger=0.02), style(load, text="load 5 / *16*", color="ink"), style(eq, text="% *16*"),
       [move(keys[k], to=B2.slot(NEW[k]), scale=0.8) for k in KEYS], sfx="whoosh")
v.beat("The chains fall apart and every key gets a bucket to itself.",
       [style(keys[k], fill="accent3") for k in KEYS], pulse(*keys.values()))

# ---- 5. payoff
v.scene("payoff", transition="zoom-out cut")
cost = Text("O(1)", size=380, font="mono", color="accent", at=(0, -80))
cap = Text("on average, whatever the size", size=72, color="muted", at=(0, 200))
v.beat("That's the trick: one hash, one jump, on average, however big the map grows.", show(cost, how="pop"),
       show(cap, at=0.5), sfx="ding")
v.beat(None, animate(cost, "0%,100%{scale:1} 50%{scale:1.06}", dur=1.2, loop=True), hold=1.5)
v.build()
