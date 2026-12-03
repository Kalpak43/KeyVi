# Not looked at

Everything below was either not checked by a person, or checked only by an agent or by numbers. Written 2026-11-25.
Tick a line when you've gone through it.

## Gemini 4 Neon Short (project `mwamzwn55tdy`, final v10)

Video: http://localhost:9000/s2v/projects/mwamzwn55tdy/v10/output/video.mp4 · files: `html-video/build/gemini4neon/`

### Sound (nobody has listened)
- [ ] Pronunciation of the narration (Kokoro, local voice): "Gemini four Neon", "Claude Opus five point five",
      "GPT six point two Astra", "Claude Fable five point two", "GraphWalks", "Zapier", "Artificial Analysis",
      "forty-nine seconds".
- [ ] The new music bed "curious-pulse": does it feel curious, not calm? Its level under the voice, the ducking, and its
      heavy low end (bass notes at 50–75 Hz, felt more on headphones than on a phone).
- [ ] Sound-effect placement (pop, soft swoosh, whoosh): not on top of key words, not too loud.
- [ ] No one has watched the whole video start to end at normal speed: checks were frame scans, transition strips and
      single frames.

### Picture
- [ ] Screenshots zoomed to 1.3–1.5× (the cost cards, the Zapier 56.3 % crop) may look soft on a phone.
- [ ] Four screenshot cards keep text around 30 px (the Artificial Analysis leaderboard, the Google launch-post card,
      the DEV review card, Flavio's title card); each is followed by a big restatement of its number.
- [ ] Very short screens set by the voice (e.g. "Per token,", "Same class,", the family list ~0.8 s): readable?
- [ ] At ~71 s, for 1–2 frames, the token numbers (283M / 218M) show faintly before their bars reach them.
- [ ] In the 49 s vs 12 s bars, Opus's short bar is a pale block on a dark track: clear enough?
- [ ] Card frames and captions start 14 px left of the 60 px safe line; "or sticking with Opus?" runs 12 px past the
      right safe line. Check on a real phone with the Shorts UI over it.
- [ ] Hook bars start at 50 with no note (your choice): the 60 vs 61 gap looks bigger than it is; expect "misleading
      chart" comments.
- [ ] 16 of 41 transitions are cuts (above the "about a third" rule of thumb), each on a new source or idea.

### Facts (true on 24 Nov 2026; can change)
- [ ] Re-check before posting if it goes out later: Artificial Analysis index (Fable 5.2 65, GPT-6.2 Astra 62, Neon 61,
      Carbon 60, Opus 5.5 59, Sol 57), prices ($3/$15 vs $4/$20), cost per task ($6.44 vs $10.04), speeds (88 vs 116).
- [ ] Opus's 42.5 % (AutomationBench) and 65.8 % / 47.3 % (coding) are Google's table, labelled so on screen.
- [ ] "Third" is by model; Artificial Analysis's own badge says "#6 / 95" (it counts effort settings); kept off screen.
- [ ] Early-tester results (49.3 s vs 12.4 s, the security flaw) are single tests by single people.

### Publishing
- [ ] Whether YouTube lets you upload a custom thumbnail for a Short (else pick a frame, or put the thumbnail in as the
      first frame).
- [ ] Title, description and thumbnail (`build/gemini4neon/youtube/`) not reviewed by you yet.

## UI SDK video (project `mwms8qrtpu18`, final v10)
- [ ] Not listened to: "U I S D K" spelled out by the voice, the music, the effects.
- [ ] Small type in several shots (labels and panel text ~20–30 px).
- [ ] A check mark disappears under the selection bar as it flies into the grid; the framework label fades in place
      under the sliding picker panel.
- [ ] ~4 s short of the 90 s target (86 s).

## Tools and platform (not fixed / not done)
- [ ] s2v: the final loudness step can leave the true peak above −1 dBTP (the Short's first render failed verify at
      −0.9; worked around by dropping the click sound).
- [ ] s2v: a new take starts at file offset 0 and can overlap the previous take when its leading silence is long
      (`src/plan/audio.ts`, `voiceTiming()`).
- [ ] Platform: ElevenLabs take cache reuses audio across different line splits; the MCP render contact sheet is evenly
      spaced, not per keyframe; `lint_deck` spends ElevenLabs credits without saying so; the `bad-id` warning counts
      every occurrence.
- [ ] The platform Docker image hasn't been rebuilt or tested with `audio-library/`.
- [ ] Nothing is committed in either repo: s2v's mixer fix (music cut at the last line), the platform's sound library
      and bed selection by name, the synth script, the motion docs.
- [ ] The motion prompt and skill still aren't wired into the platform's agent; the design guideline
      (`design-guidelines.md`) isn't wired in either.
