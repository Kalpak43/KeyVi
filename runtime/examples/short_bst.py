"""Binary search trees in ~50 s, for someone who knows arrays. Vertical Short (1080x1920), narrated.
Idea: the same question ("find 60") asked twice: a list makes you check every box, a tree throws half away per step.
Built for the tall frame: the list stands upright beside its counter, the tree grows down, captions sit below."""
from kv import *

v = Video("short", look=Look(bg="#0B1020", ink="#EAF0FF", muted="#7C89A8", accent="#FFB020", accent2="#5CC8FF",
                             font="Space Grotesk", mono="JetBrains Mono", texture="dots"),
          music="curious pulse", target=50, zoom_max=4)

# ---- 1. hook: the slow way. An upright list on the left, a big counter on the right.
v.scene("list")
A = array([20, 70, 40, 80, 30, 60, 50], at=(-210, 0), vertical=True, cell=150, tall=250, size="body")
ask = Text("find *60*", size="title", at="top", screen=True)
scan = Rect(270, 170, at=A.slot(0), fill=None, stroke="accent", width=9, radius=26)
checks = Text("0", size=300, font="mono", color="accent", at=(250, -60))
unit = Text("checks", size="body", color="muted", at=(250, 140))
tally = Group(checks, unit)          # the number and its unit are one thing
v.beat("You're hunting for sixty in a list of numbers.", show(ask, A), show(tally, at=0.5), sfx="pop")
v.beat("So you check every box, one by one.", show(scan, how="pop"),
       travel(scan, along=[A.slot(i) for i in range(6)], dur=2.4, ease="linear"), count(checks, 6, dur=2.4))
v.beat("Six checks. With a million numbers, a million checks.", style(A[5], fill="accent"),
       style(A[5].label, color="bg"), hide(scan), style(checks, text="1M", color="bad"), shake(A))

# ---- 2. build the tree: it grows down the frame; the rule sits under it, big
T = tree({"50": ["30", "70"], "30": ["20", "40"], "70": ["60", "80"]}, at=(0, -80))
rule = Text("smaller *left*", size="title", at="bottom", screen=True)
root = Text("the *root*", size="body", color="muted", at=(T["50"].at[0], T["50"].at[1] - 160))
Group(T["50"], root)                 # the caption rides with its node
v.scene("tree", transition="zoom-in cut")
v.beat("A binary search tree sorts them as they arrive.", show(T["50"], root), show(rule, how="rise", at=0.3),
       sfx="pop")
v.beat("Smaller numbers go left,", show(T["30"], frm=T["50"]), draw(T.edge("50", "30")))
v.beat("bigger ones go right.", show(T["70"], frm=T["50"]), draw(T.edge("50", "70")),
       style(rule, text="bigger *right*"))
v.beat("And every node follows the same rule.", style(rule, text="*recursive*"), hide(root),
       [(show(T[k], frm=T[p]), draw(T.edge(p, k))) for p, k in (("30", "20"), ("30", "40"), ("70", "60"), ("70", "80"))])

# ---- 3. search: a ring walks down, half the tree falls away each step; the step counter is big at the bottom
ring = Circle(92, at=T["50"], fill=None, stroke="accent2", width=10)
steps = Text("0", size=220, font="mono", color="accent2", at="bottom", screen=True)
left = [T["30"], T["20"], T["40"], T.edge("50", "30"), T.edge("30", "20"), T.edge("30", "40")]
v.scene("search", transition="morph", keep=T)
v.beat("Now find sixty again.", show(ring, how="pop"), show(steps), pulse(T["50"]), sfx="click")
v.beat("Sixty is bigger than fifty, so go right,", travel(ring, along=T.path("50", "70")), count(steps, 1),
       focus(T["50"], T["70"], T["60"], T["80"], T.edge("50", "70"), T.edge("70", "60"), T.edge("70", "80"), ring))
for k in ("20", "40", "30"):
    T.remove(k)      # gone from the tree: the rest re-lays out (and re-centres) as the left half drops
v.beat("and the whole left half drops out of the search.", hide(*left, how="drop", stagger=0.05), undim(),
       move(ring, to=T["70"]))    # the ring rides along with its node
v.beat("Sixty is smaller than seventy, so go left.", travel(ring, along=T.path("70", "60")), count(steps, 2),
       style(T.edge("70", "60"), color="accent2"), hide(T["80"], T.edge("70", "80"), how="drop"), hide(T["50"], T.edge("50", "70")),
       camera(fit=[T["70"], T["60"]], pad=0.12))
v.beat("Found it. Two steps instead of six.", style(T["60"], fill="accent", stroke="accent"),
       style(T["60"].label, color="bg"), hide(ring, to=T["60"]), pulse(T["60"]), sfx="ding")

# ---- 4. halving: tall bars fill the frame, the caption below
v.scene("halving", transition="zoom-out cut")
B = bars([64, 32, 16, 8, 4, 2, 1], top=64, at=(0, -40), h=900)
half = Text("half, half, *half*", size="title", at="bottom", screen=True)
v.beat("Each step throws away half of what's left.", show(B, stagger=0.1), show(half, at=0.6))

# ---- 5. payoff: one huge number, stacked with its caption and an icon
v.scene("payoff", transition="zoom-in cut")
icon = Icon("tree", at=(0, -430), size=260, color="accent2")
big = Text("0", size=420, font="mono", color="accent", at=(0, -40))
cap = Text("steps for a *million*", size="title", width=760, at=(0, 300))
v.beat("So a million numbers take about twenty steps.", show(big, how="pop"), count(big, 20, dur=1.4),
       show(cap, at=0.4), sfx="ding")
v.beat("That's the power of a binary search tree.", show(icon, how="pop"), pulse(icon, loop=True), hold=1.5)
v.build()
