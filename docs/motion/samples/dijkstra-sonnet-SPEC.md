# Dijkstra explainer: shot spec

GOAL:   Dijkstra = always finish the CLOSEST unfinished town next; once a town is the closest, nothing can beat its cost.
LOOK:   paper #f3eee4, ink #1f1d2b, muted #8c8575 (neutrals); accent orange #e8590c. Manrope 700/800. Round nodes, thick round-ish roads, no gradients, no glow. A hand-drawn-map feel on warm paper (not a navy void).
MOTION: signature ease expo.out (arrivals) / power2.inOut (camera). quick 0.4 s, standard 0.7 s, slow 1.0-1.4 s. Default entrance: grow from a point / draw on. Camera: every beat has a cam (centre + zoom) computed from the hero nodes.
Transitions (3): morph (all the story, camera = element travel), zoom-in cut (hook -> algorithm), zoom-out (final pull-back).
SHOTS (hero / move / reads / sfx / handoff)
 0.0 silent  dot A (accent) seed on paper -> grows to town A, camera 2x on A (pop)
 1 A grows big (cam 2x A)            "You're standing in town A."
 2 E grows from a point, cam pulls back to overview   "You need to reach town E,"   pop
 3 roads draw outward from A, towns grow, costs fade in "and every road has a cost."  rise
 4 route A-B-D-E draws on in accent, 7+15+6 = 28 in the strip  "Here's one route... cheapest?"  swoosh
 5 graph slides down-right, rule text big top-left (accent: closest)  "Dijkstra's algorithm ... one rule"
 6 (zoom-in cut) back to overview, "infinity" chips pop in staggered; then A chip becomes 0 (accent), ring pulses at A
 7.. real Dijkstra run: per pop: camera to the neighbourhood, ring travels to the current town, previous town turns to ink;
     per relaxation: the road draws in accent, the road's label becomes the sum (7+10=17), the town's number changes (accent); rejected = label only;
     improved route: old road un-draws while the new one draws.
 final: path roads recolour accent from E back to A, camera shifts left, huge 21 right column, zoom-out to the closing map.
BANNED: navy void, glow/particles, 3-card rows, everything centred+fade-up, same ease everywhere, text moving while read (strip text constant).
