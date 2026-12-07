# A complete Short made the way THE ESSENCE OF MOTION GRAPHICS asks: one world (a server at the top, your phone at the
# bottom, the planet between them) that changes on every line; things are pictograms, not labelled boxes; a packet
# physically makes the trip; copies come OUT of the origin; the camera pushes in on the detail; at most a few words.
from s2v_kit import *
v = Video("short", "dark", "curious", length=(40, 60))

O, P = (540, 360), (540, 1350)                         # centres of the origin server and the phone
def at(id, name, c, size, color="primary", o=1):       # an icon by its centre
    return icon(id, name, c[0] - size / 2, c[1] - size / 2, size, color, o)
EA, EB = (220, 860), (860, 860)                        # the two nearby copies (edge servers)

def world(route_o=1, earth=("muted", 0.3)):            # what stays on screen for the whole film
    return [at("earth", "globe", (540, 850), 700, *earth),
            line("route", 540, 470, 540, 1250, "muted", 8, o=route_o),
            at("origin", "server", O, 200), at("phone", "phone", P, 180, "text")]
edges = lambda c="secondary": [at("ea", "server", EA, 160, c), at("eb", "server", EB, 160, c)]

# Hook: the problem, big, in the first second
v.beat("You tap a link, and the page takes three whole seconds.",
       [at("phone", "phone", (540, 700), 320, "text"), text("ms", "*3 s*", 90, 1000, "hero", w=850, align="center")])
# The phone shrinks to its place in the world; the planet and the far-away server appear around it
v.beat("Because the server is on the other side of the planet.", world())
# The request travels: a packet comes out of the phone and flies all the way up
v.beat("Every request travels all the way there,", world() + [emerge(at("pk", "packet", (540, 520), 110, "secondary"), "phone")])
v.beat("and all the way back.", world() + [at("pk", "packet", (540, 1200), 110, "secondary")], sfx="whoosh")
# Many trips: traffic flows on the route, a clock comes out of the phone
v.beat("Thirty trips like that, and you are still waiting.",
       world() + flow("trip", [(540, 1250), (540, 470)]) + [emerge(at("clk", "clock", (700, 1350), 110, "bad"), "phone"),
                                                        text("x30", "x 30", 760, 1310, "title", "bad", w=180)])
# The fix: copies come out of the origin and land near the people
v.beat("The fix: put copies of the site close to the people.",
       world(0.4) + [emerge(at(i, "server", c, 160, "secondary"), "origin", d) for i, c, d in (("ea", EA, 0), ("eb", EB, 0.08))])
v.beat("Those copies are called a content delivery network.",
       world(0.4) + edges() + [ring("ring", 540, 860, 370, 125, "secondary"), text("cdn", "CDN", 450, 1010, "title", "secondary", w=180, align="center")])
# Now the trip is short: traffic flows to next door, and the time drops
v.beat("Now your request only goes next door.", world(0.25) + edges() + flow("near", [(630, 1280), (820, 950)]))
v.beat("Thirty trips take a blink.", world(0.25) + edges() + flow("near", [(630, 1280), (820, 950)]) +
       [text("ms", "*0.3 s*", 560, 1080, "head", w=340)], sfx="ding")
# A miss: the camera pushes into the nearby copy; a question mark comes out of it
v.beat("But what if the copy near you is missing a page?",
       world(0.25) + edges() + [emerge(at("miss", "question", (930, 770), 80, "bad"), "eb")], camera=(860, 860, 1.8))
# It fetches the page from the origin once (the packet flies up), keeps it, and the next visitors get it from next door
v.beat("It fetches the page from the far server once,",
       world(0.25) + edges() + flow("fetch", [(840, 790), (640, 400)]) + [emerge(at("pk2", "packet", (700, 330), 90, "secondary"), "eb")])
v.beat("and keeps it.", world(0.25) + edges() + [at("pk2", "doc", (860, 735), 70, "secondary")], sfx="pop")
v.beat("Everyone after you gets it straight from next door.",
       world(0.25) + edges() + [at("pk2", "doc", (860, 735), 70, "secondary")] +
       [emerge(at("u%d" % k, "user", (650 + 110 * k, 1060), 90, "text"), "eb", 0.06 * k) for k in range(3)] +
       [p for k in range(3) for p in flow("uf%d" % k, [(650 + 110 * k, 1015), (860, 945)])])
# Payoff: copies everywhere, the planet lights up
v.beat("That is why one site feels instant everywhere on Earth.",
       world(0.25, ("secondary", 0.55)) + edges() +
       [emerge(at(i, "server", c, 110, "secondary"), "origin", d) for i, c, d in (("ec", (220, 620), 0), ("ed", (860, 620), 0.08))],
       payoff=True)
v.beat("Which site feels slow for you? Tell me below.",
       world(0.25, ("secondary", 0.55)) + edges() + [at("ec", "server", (220, 620), 160, "secondary"), at("ed", "server", (860, 620), 160, "secondary"),
                                                     text("q", "Slow for you?", 90, 1120, "head", w=850, align="center")])
v.build()
