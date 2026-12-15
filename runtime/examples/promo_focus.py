"""A 25 s kinetic-type promo for a made-up focus app, "Lumen". Square 1080x1080, no narration: music, sound
effects and punchy type. No layouts at all: loose objects, animate() keyframes, an Svg dial and an Html card."""
from kv import *

v = Video("square", look=Look(bg="#0A0A0B", ink="#F5F5F0", muted="#77776F", accent="#C6FF3D", accent2="#7A5CFF",
                              font="Montserrat", weight=800, body=700, texture=["glow", "vignette"], halo=False),
          music="driving minimal electronic, 120 bpm, punchy", target=25,
          css="@keyframes dial{to{stroke-dashoffset:0}}")   # used by the Svg dial below

SLAM = "from{scale:2.6;opacity:0} 60%{scale:.94;opacity:1} to{scale:1}"
WIPE = "from{clip-path:inset(0 100% 0 0)} to{clip-path:inset(0 0 0 0)}"
DRIFT = "from{translate:0 0} 50%{translate:0 -12px} to{translate:0 0}"   # a breath that ends at rest

# ---- 1. the problem, three hits
w1 = Text("Too many", size=210, at=(0, -140))
w2 = Text("*tabs.*", size=300, at=(0, 120))
v.beat(show(w1, how="fade"), animate(w1, SLAM, dur=0.45, start="enter"), camera(fit=[w1, w2], pad=0.02), hold=0.7,
       sfx="thud")   # framed for both lines from the start, so the first one never jumps
v.beat(show(w2, how="fade"), animate(w2, SLAM, dur=0.45, start="enter"), hold=0.8, sfx="thud")
v.beat(style(w2, text="*pings.*"), shake(w1, at=0.2), hold=0.8, sfx="thud")
v.beat(style(w2, text="*meetings.*"), shake(w1, at=0.2), hold=0.8, sfx="thud")
v.beat(hide(w1, w2, how="shrink"), hold=0.3, transition="cut")

# ---- 2. the answer: a dial that fills
v.scene("meet", transition="zoom-in cut")
dial = Svg('<circle cx="50" cy="50" r="44" fill="none" stroke="#26262A" stroke-width="5"/>'
           '<circle cx="50" cy="50" r="44" fill="none" stroke="#C6FF3D" stroke-width="5" stroke-linecap="round"'
           ' pathLength="100" stroke-dasharray="100" stroke-dashoffset="100" transform="rotate(-90 50 50)"'
           ' style="animation:dial 2.2s cubic-bezier(.6,0,.2,1) .3s forwards"/>',
           at=(0, -60), w=640, h=640, viewbox="0 0 100 100")
mins = Text("0", size=230, at=(0, -85))
unit = Text("min", size=64, color="muted", at=(0, 80))
timer = Group(mins, unit)
name = Text("Meet *Lumen*", size=150, at=(0, 400))
v.beat(show(dial, how="pop"), show(timer, at=0.2), count(mins, 25, dur=2.2, at=0.3), hold=2.4, sfx="whoosh")
v.beat(show(name, how="fade"), animate(name, WIPE, dur=0.7, start="enter"), pulse(dial), hold=1.4, sfx="ding")

# ---- 3. three promises, stamped one by one
v.scene("promises", transition="push-left")
lines = [Text(t, size=170, at=(0, y)) for t, y in (("One task.", -260), ("*25* minutes.", 0), ("Zero pings.", 260))]
for i, t in enumerate(lines):
    v.beat(show(t, how="fade"), animate(t, SLAM, dur=0.45, start="enter"),
           [animate(x, DRIFT, dur=1.2) for x in lines[:i + 1]], hold=0.9, sfx="pop")
v.beat(style(lines[0], color="muted"), style(lines[2], color="muted"), animate(lines[1], "from{scale:1} 40%{scale:1.12} to{scale:1.06}", dur=0.6), hold=1.1)

# ---- 4. the product: an Html card, tilted in with free CSS
v.scene("app", transition="zoom-out cut")
card = Html('<div class="lu"><b>Deep work</b><i>Write the launch post</i><s><u></u></s><em>18:42 left</em></div>',
            at=(0, -70), w=860, h=540,
            css=".lu{width:100%;height:100%;box-sizing:border-box;padding:60px;border-radius:44px;background:#141416;"
                "border:2px solid #2A2A2E;display:flex;flex-direction:column;gap:30px;font-family:'Montserrat'}"
                ".lu b{font-size:54px;color:#C6FF3D;font-weight:800}.lu i{font-style:normal;font-size:64px;"
                "color:#F5F5F0;font-weight:700}.lu s{display:block;height:22px;border-radius:8px;background:#26262A}"
                ".lu u{display:block;height:100%;width:62%;border-radius:8px;background:#C6FF3D}"
                ".lu em{font-style:normal;font-size:48px;color:#9A9A92;font-weight:700}")
tag = Text("Your hours, *back.*", size=120, at=(0, 380))
v.beat(show(card, how="rise"), animate(card, "from{rotate:-9deg;scale:.8;opacity:0} 60%{rotate:-3deg;scale:1;opacity:1} to{rotate:0deg;scale:1;opacity:1}",
                                        dur=0.8, start="enter"), hold=1.2, sfx="whoosh")
v.beat(show(tag, how="fade"), animate(tag, WIPE, dur=0.6, start="enter"), hold=1.4)

# ---- 5. end card
v.scene("end", transition="zoom-in cut")
logo = Text("Lumen", size=320, at=(0, -110))
cta = Pill("Free on iOS & Android", at=(0, 150), fill="accent", color="bg", size=62)
motto = Text("focus, on *purpose*", size=110, color="muted", at=(0, 330))
v.beat(show(logo, how="pop"), show(cta, how="rise", at=0.4), show(motto, how="fade", at=0.7), animate(cta, "0%,100%{scale:1} 50%{scale:1.05}",
                                                                      dur=1.0, at=0.9, loop=True), hold=2.0, sfx="ding")
v.build()
