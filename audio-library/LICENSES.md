# Sound library: sources and licences

Everything here can be used in commercial videos (including monetised YouTube uploads) with no attribution and no
Content ID risk. `src/lib/audio.ts` uses these files for every `data-sfx` preset and for `data-music` (unless
`AUDIO_SOUNDS=elevenlabs`).

## From Kenney (CC0 1.0, public domain)

From "Interface Sounds" (kenney.nl/assets/interface-sounds, Creative Commons CC0). Credit is optional:
"Sounds by Kenney (www.kenney.nl)".

| File | Source |
| --- | --- |
| sfx/click.mp3 | click_001.ogg |
| sfx/tick.mp3 | tick_001.ogg |
| sfx/pop.mp3 | drop_001.ogg |
| sfx/snap.mp3 | toggle_002.ogg |
| sfx/ding.mp3 | glass_001.ogg |
| sfx/success.mp3 | confirmation_002.ogg |
| sfx/error.mp3 | error_001.ogg |
| sfx/type.mp3 | click_002–005.ogg, five keystrokes at uneven gaps |
| sfx/count.mp3 | tick_001/tick_002.ogg, eight ticks 75 ms apart |

Each is padded with silence to at least 0.6 s, so s2v can measure its loudness.

## Synthesised for this project (no licence: made from noise and oscillators)

`scripts/audio-library/synth.py` (numpy; run in the tts image) makes these from scratch; no samples or models.

| File | What |
| --- | --- |
| sfx/whoosh.mp3, sfx/swoosh-soft.mp3, sfx/slide.mp3 | noise through a moving band-pass, panned |
| sfx/rise.mp3 | rising noise sweep with a gliding tone |
| sfx/drop.mp3 | low thud (falling sine) |
| music/calm-pulse.mp3 | 41.7 s seamless loop, 92 BPM: Fmaj7–Am7–Cmaj7–G6 pad, soft sub pulse on the beat, off-beat noise ticks, a plucked arpeggio with ping-pong echo in the second half, reverb |
| music/curious-pulse.mp3 | 34.3 s seamless loop, 112 BPM: Dm(add9)–Bbmaj7–Gm9–Asus4 (unresolved, two bars each, 16 bars), staccato plucked 16th-note ostinato with a light ping-pong delay (busier in the second half), clock-like off-beat hi-hat ticks, soft kick on 1 and 3, one held bass note per chord, a thin pad, and a noise riser over the last 4 bars of each 8-bar half |

Choosing a bed: `musicBed()` first looks for a bed named by the mood (the mood lowercased, spaces/underscores as hyphens, equals a bed's file name or contains it: `data-music="curious pulse"` gives `curious-pulse`, "calm pulse, gentle" gives `calm-pulse`). Any other mood gets a bed by a hash of the mood text, so the same mood always gets the same bed.
