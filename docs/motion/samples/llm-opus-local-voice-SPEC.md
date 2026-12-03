# How LLMs work: shot spec

GOAL:   An LLM writes by guessing the next word, again and again; it learned to guess by reading huge amounts of text.
LOOK:   "The guessing typewriter": warm paper #f2ede3 + light paper #faf7f1 cards, ink #1e1c19 (grey ink #8d8577 for context),
        one accent vermilion #e4502c for the thing that matters now (success green only for the check mark).
        IBM Plex Mono everywhere (computable widths, typewriter feel). Shapes: flat rounded chips, thin ink lines drawn on, dots.
MOTION: signature ease power2.inOut for travel/camera, expo.out for arrivals; quick 0.3 / standard 0.6-0.9 / slow 1.1-1.4 s.
        Default entrance: grow from the point it comes from (typed caret, the slot, the page). Ambient: blinking caret (data-media).
        Transitions: morph (main, with camera), move-left whip (hook -> learning), zoom-in cut (into the model),
        zoom-out cut (out to the payoff), fade dip (final chapter).
SHOTS:
 1 [0-12s]  hero sentence "The cat sat on the ___" · typed in, "mat" grows from the slot · label "the next word" drawn up to it · pop · whip left
 2 [12-40s] hero one page of text -> wall of pages (camera pull-out) -> a card line "The sun rises in the east" grows out of the page;
            the guessing game: hide / guess "west" / strike / answer; sliders nudge; pull out to a field of parameters; check · zoom-in cut
 3 [40-55s] hero the sentence again · chips grow behind words (tokens), "unbelievable" splits, numbers appear · morph
 4 [55-65s] hero a map of meaning · chips fly to dots, clusters appear, ring drawn round the animals · morph
 5 [65-78s] hero a longer token row · "it" turns accent, attention arcs draw out, accent arc to "mat" · morph camera pull-out
 6 [78-84s] hero stack of layers rising out of the row · the top layer grows into the next shot
 7 [84-100s] hero prediction panel · bars grow, "mat" flies into the slot, sentence returns to the hook layout and keeps typing (camera follows)
 8 [100-115s] hero big words: "look up facts" struck, "predicts", "brilliant / confidently wrong" · fade to the final sentence with blinking caret
BANNED: dark navy void, glow, glass cards, everything centred, everything fading up, three cards in a row, text moving while read,
        same ease everywhere, staggering in camera beats.

Beats: see BEATS in gen.py (one narration line next to each state change).
