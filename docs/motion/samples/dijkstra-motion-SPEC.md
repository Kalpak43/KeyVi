GOAL:   Dijkstra = always settle the closest unfinished place, then update its neighbours; that is why the label it ends with is the shortest distance.
LOOK:   warm paper #F3EFE6 + ink #22201C (muted #B3AC9E), one accent vermilion #E2532D for "now / the answer". Space Grotesk 500/700. Shape language: round nodes, thin roads, draw-on accent strokes. No dark void, no glow.
MOTION: signature ease power2.inOut for camera, expo.out / power2.out for arrivals. quick 0.6 s (relax beats), standard 0.8-1.0 s (visits, camera follow), slow 1.2 s (pull-backs).
        default entrance: grow from a point / draw on. Transitions: zoom-in cut (title dot -> node A), morph (camera + state, the whole film is ONE evolving map),
        move-left / move-right whip (out to "where it's used", back to the end card).
SHOTS:
 T0  title "Shortest path." · accent period at canvas centre · hook question · -> zoom-in cut THROUGH the dot (it becomes node A)
 S1  hook: A huge (3.5x camera) -> camera pulls back, F grows -> map grows from points, roads draw on (stagger) -> obvious route A-B-D-F lights in order (13) -> "shorter?"   sfx whoosh, pop, swoosh
 S2  setup: caption "Dijkstra's algorithm"; tags ∞ appear in reading order; A's tag becomes 0 in accent
 S3  run (the real Dijkstra loop, one beat per event): camera follows the visited node + its open neighbours; current node accent + pulse ring (ambient);
     relax = accent stroke draws from current node to neighbour, its tag changes (accent while fresh); a replaced route retracts. The 4->3 drop on B is the key moment (ding).
     no-improvement case (E->F 13 vs 12) drawn in muted grey. Captions only for the first two iterations, then the montage speeds up.
 S4  payoff: camera pulls back; path strokes turn accent A->F in order; off-path dims; then F's 12 grows big ("12, not 13").   sfx success
 S5  why: push in on A-B-C; "no road is negative" -> "the closest is final" (C accent again)
 S6  whip left: three big words arrive one per clause, accent underline travels (Map apps / The internet / Video games)
 S7  whip right back: end card, finished map at right, "Always visit the closest place next." (hold)
BANNED: navy void, glow, cards in a row, everything centred, everything rising-and-fading, text moving while read, pulsing everything (only ONE ring), same ease everywhere.

BEATS: see gen.py (lines live next to their states; run lines are indexed to the algorithm's events).
