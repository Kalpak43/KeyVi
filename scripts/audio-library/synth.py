"""Synthesise the platform's own sounds (no samples, no models): the airy sound effects Kenney's CC0 packs don't have
(whoosh, swoosh-soft, slide, rise, drop) and the music beds. Everything is generated from noise and oscillators here,
so the results belong to this project with no licence attached.

Run inside any image with numpy + soundfile (the tts image has both):
  docker run --rm -v "$PWD/scripts/audio-library:/w" -w /w --entrypoint python s2v-tts:latest synth.py out
Then make.sh encodes out/*.wav into audio-library/.
"""
import sys, os
import numpy as np
import soundfile as sf

SR = 48000
OUT = sys.argv[1] if len(sys.argv) > 1 else 'out'
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)


def write(name, x):
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 1: x = np.stack([x, x], 1)
    x = x / (np.abs(x).max() + 1e-12) * 0.89          # peak -1 dBFS; s2v sets the loudness
    sf.write(f'{OUT}/{name}.wav', x.astype(np.float32), SR, subtype='PCM_16')


def ease(p): return p * p * (3 - 2 * p)


# ------------------------------------------------------------------ noise sweeps (whooshes)
def sweep(dur, f_of_p, amp_of_p, width=0.9, pan=(0.0, 0.0)):
    """Noise through a moving band-pass: f_of_p(p) = centre Hz, amp_of_p(p) = level, p in [0, 1]. Overlap-add of
    Hann-windowed FFT blocks, so the band moves smoothly. pan: (start, end) in [-1, 1]."""
    n, hop, blk = int(dur * SR), 256, 1024
    noise = rng.standard_normal(n + blk)
    out = np.zeros(n + blk)
    win = np.hanning(blk)
    freqs = np.fft.rfftfreq(blk, 1 / SR)
    for s in range(0, n, hop):
        p = s / n
        fc = f_of_p(p)
        band = np.exp(-0.5 * (np.log2(np.maximum(freqs, 1) / fc) / width) ** 2)
        seg = np.fft.irfft(np.fft.rfft(noise[s:s + blk] * win) * band, blk) * win
        out[s:s + blk] += seg * amp_of_p(p)
    out = out[:n]
    p = np.linspace(0, 1, n)
    pa = pan[0] + (pan[1] - pan[0]) * ease(p)
    return np.stack([out * np.sqrt((1 - pa) / 2), out * np.sqrt((1 + pa) / 2)], 1)


def env(attack, release, curve=2.0):
    def a(p):
        if p < attack: return (p / attack) ** curve
        if p > 1 - release: return max(0.0, (1 - p) / release) ** curve
        return 1.0
    return a


write('whoosh', sweep(0.8, lambda p: 450 * 2 ** (2.2 * np.sin(np.pi * min(p * 1.15, 1))), env(0.55, 0.45, 2.2), 0.8, (-0.6, 0.6)))
write('swoosh-soft', sweep(0.7, lambda p: 700 * 2 ** (1.3 * np.sin(np.pi * p)), env(0.5, 0.5, 2.5), 0.6, (-0.3, 0.3)))
write('slide', sweep(0.7, lambda p: 1100 * 2 ** (0.8 * p), env(0.25, 0.35, 1.5), 0.7, (0.4, -0.4)))
rise = sweep(1.5, lambda p: 250 * 2 ** (4.0 * p ** 1.6), lambda p: (p ** 1.8) * (1 if p < 0.96 else (1 - p) / 0.04), 0.7)
t = np.arange(len(rise)) / SR
glide = np.sin(2 * np.pi * np.cumsum(180 * 2 ** (2 * t / 1.5)) / SR) * (t / 1.5) ** 2 * 0.25
rise[:, 0] += glide; rise[:, 1] += glide
write('rise', rise)

# low thud: a sine falling 95 -> 45 Hz with a quick body and a soft click of noise on top
t = np.arange(int(0.7 * SR)) / SR
f = 45 + 50 * np.exp(-t / 0.06)
thud = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.18)
thud += rng.standard_normal(len(t)) * np.exp(-t / 0.006) * 0.15
write('drop', thud)


# ------------------------------------------------------------------ music bed: "calm pulse"
def midi(m): return 440.0 * 2 ** ((m - 69) / 12)


def lowpass(x, fc, order=4):
    """Zero-phase spectral low-pass on a whole signal (per channel)."""
    X = np.fft.rfft(x, axis=0)
    f = np.fft.rfftfreq(x.shape[0], 1 / SR)
    return np.fft.irfft(X * (1 / np.sqrt(1 + (f / fc) ** (2 * order)))[:, None], x.shape[0], axis=0)


def highpass(x, fc, order=2):
    X = np.fft.rfft(x, axis=0)
    f = np.maximum(np.fft.rfftfreq(x.shape[0], 1 / SR), 1e-3)
    return np.fft.irfft(X * (1 / np.sqrt(1 + (fc / f) ** (2 * order)))[:, None], x.shape[0], axis=0)


def reverb(x, seconds=2.6, mix=0.32):
    n = int(seconds * SR)
    t = np.arange(n) / SR
    ir = np.stack([rng.standard_normal(n), rng.standard_normal(n)], 1) * np.exp(-t / (seconds / 6.9))[:, None]
    ir[: int(0.012 * SR)] = 0                     # pre-delay
    ir = highpass(lowpass(ir, 6000, 2), 300, 2)   # no reverb in the bass: keeps it clear
    ir /= np.sqrt((ir ** 2).sum(0))
    N = 1 << int(np.ceil(np.log2(x.shape[0] + n)))
    wet = np.fft.irfft(np.fft.rfft(x, N, axis=0) * np.fft.rfft(ir, N, axis=0), N, axis=0)
    out = np.zeros((x.shape[0] + n, 2)); out[: x.shape[0]] += x * (1 - mix)
    out += wet[: x.shape[0] + n] * mix * 2.2
    return out


def music_bed(name, bpm, chords, bass, cycles=2, arp_from_cycle=1):
    beat = 60 / bpm; bar = 4 * beat
    bars = len(chords) * 2 * cycles                 # two bars per chord
    L = int(round(bars * bar * SR))
    tail = int(3 * SR)
    pad = np.zeros((L + tail, 2)); pulse = np.zeros((L + tail, 2)); arp = np.zeros((L + tail, 2))

    # pad: additive, softly band-limited saws, two detuned voices per note panned apart, slow swell per chord
    for ci in range(len(chords) * cycles):
        notes = chords[ci % len(chords)]
        s0 = int(ci * 2 * bar * SR); n = int((2 * bar + 1.2) * SR)
        t = np.arange(n) / SR
        e = np.minimum(1, t / 0.9) * np.where(t > 2 * bar, np.exp(-(t - 2 * bar) / 0.35), 1.0)
        for m in notes:
            for det, ch in ((-6, 0), (6, 1)):
                f0 = midi(m) * 2 ** (det / 1200)
                ph = rng.uniform(0, 2 * np.pi)
                v = sum(np.sin(2 * np.pi * f0 * k * t + ph * k) / k * np.exp(-k / 6) for k in range(1, 11))
                seg = v * e * 0.11
                end = min(s0 + n, L + tail)
                pad[s0:end, ch] += seg[: end - s0]
    pad = highpass(lowpass(pad, 2600, 2), 120, 2)
    lfo = 0.85 + 0.15 * np.sin(2 * np.pi * np.arange(L + tail) / SR / (4 * bar))
    pad *= lfo[:, None]

    # pulse: a soft sub on every beat (the chord root), a breathy noise tick on the off-beats
    for b in range(bars * 4):
        s0 = int(round(b * beat * SR))
        root = bass[(b // 8) % len(bass)]
        n = int(0.5 * SR); t = np.arange(n) / SR
        f = midi(root) * (1 + 0.5 * np.exp(-t / 0.02))
        k = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.16) * (0.55 if b % 4 == 0 else 0.4)
        k *= np.minimum(1, t / 0.004)
        end = min(s0 + n, L + tail); pulse[s0:end] += k[: end - s0, None]
        s1 = int(round((b + 0.5) * beat * SR)); m = int(0.06 * SR)
        hh = rng.standard_normal(m) * np.exp(-np.arange(m) / SR / 0.012) * 0.09
        hh = np.diff(hh, prepend=0)
        end = min(s1 + m, L + tail); pulse[s1:end, 0] += hh[: end - s1] * 0.8; pulse[s1:end, 1] += hh[: end - s1]

    # arpeggio: plucked sines an octave up on eighth notes, from the second cycle, with a ping-pong echo
    first = arp_from_cycle * len(chords) * 2 * 8
    for e8 in range(first, bars * 8):
        notes = chords[(e8 // 16) % len(chords)]
        pattern = [0, 2, 1, 3, 2, 1, 3, 2]
        m = notes[pattern[e8 % 8] % len(notes)] + 12
        s0 = int(round(e8 * beat / 2 * SR)); n = int(0.6 * SR); t = np.arange(n) / SR
        f = midi(m)
        v = (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t) * np.exp(-t / 0.05)) * np.exp(-t / 0.22) * 0.16
        v *= np.minimum(1, t / 0.003)
        fade_in = min(1.0, (e8 - first) / 32)          # the arpeggio enters over four bars
        end = min(s0 + n, L + tail); arp[s0:end] += (v * fade_in)[: end - s0, None]
    d = int(round(0.75 * beat * SR))
    echo = np.zeros_like(arp)
    for i, ch in ((1, 1), (2, 0), (3, 1)):
        echo[d * i:, ch] += arp[: -d * i, 0] * 0.35 ** i
    arp += echo

    mix = pad * 1.0 + pulse * 0.6 + arp * 1.0
    mix = highpass(reverb(mix), 40, 3)
    loop = mix[:L].copy()
    loop[: mix.shape[0] - L] += mix[L:]             # wrap the tail onto the start: a seamless loop
    write(name, loop)


C = lambda *m: list(m)
music_bed('calm-pulse', 92,
          [C(53, 57, 60, 64), C(55, 57, 60, 64), C(55, 59, 60, 64), C(55, 59, 62, 64)],   # Fmaj7, Am7, Cmaj7, G6
          [41, 45, 48, 43])
# ------------------------------------------------------------------ music bed: "curious pulse"
def pluck(m, dur=0.35, decay=0.09, amp=1.0):
    n = int(dur * SR); t = np.arange(n) / SR; f = midi(m)
    v = sum(np.sin(2 * np.pi * f * k * t) * np.exp(-t / (decay / (0.6 + 0.5 * k))) / k ** 1.3 for k in range(1, 5))
    return v * np.minimum(1, t / 0.002) * amp


def put(buf, s0, x, ch=None, g=1.0):
    end = min(s0 + len(x), buf.shape[0])
    if end <= s0: return
    if ch is None: buf[s0:end] += (x[: end - s0] * g)[:, None]
    else: buf[s0:end, ch] += x[: end - s0] * g


def curious_bed(name, bpm, chords, ost, bass, cycles=2):
    """Staccato pluck ostinato over a question-like progression, clock ticks, soft kick on 1 and 3, a held bass note
    per chord, a little pad for glue, and a noise riser into each cycle's end. 2 bars per chord."""
    beat = 60 / bpm; bar = 4 * beat; sx = beat / 4        # sx = a sixteenth
    bars = len(chords) * 2 * cycles
    L = int(round(bars * bar * SR)); tail = int(2.5 * SR)
    z = lambda: np.zeros((L + tail, 2))
    pad, low, kick, tick, mel, riser = z(), z(), z(), z(), z(), z()

    # pad: short and light, two detuned sines per note, slow swell, kept out of the voice's range
    for ci in range(len(chords) * cycles):
        notes = chords[ci % len(chords)]
        s0 = int(ci * 2 * bar * SR); n = int((2 * bar + 0.8) * SR); t = np.arange(n) / SR
        e = np.minimum(1, t / 0.8) * np.where(t > 2 * bar, np.exp(-(t - 2 * bar) / 0.25), 1.0)
        for m in notes:
            for det, ch in ((-7, 0), (7, 1)):
                f0 = midi(m) * 2 ** (det / 1200); ph = rng.uniform(0, 2 * np.pi)
                v = (np.sin(2 * np.pi * f0 * t + ph) + 0.25 * np.sin(4 * np.pi * f0 * t + ph)) * e * 0.05
                put(pad, s0, v, ch)
    pad = highpass(lowpass(pad, 1800, 2), 180, 2)

    # bass: one sustained note per chord (sine + a little second harmonic), plucked in with a soft attack
    for ci in range(len(chords) * cycles):
        s0 = int(ci * 2 * bar * SR); n = int((2 * bar - 0.05) * SR); t = np.arange(n) / SR
        f = midi(bass[ci % len(bass)])
        v = (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t)) * np.minimum(1, t / 0.03)
        v *= np.where(t > 2 * bar - 0.3, np.maximum(0, (2 * bar - 0.05 - t) / 0.25), 1.0) * 0.1
        put(low, s0, v)

    # kick on 1 and 3: soft, short
    for b in range(bars * 2):
        s0 = int(round(b * 2 * beat * SR)); n = int(0.28 * SR); t = np.arange(n) / SR
        f = 50 + 70 * np.exp(-t / 0.025)
        k = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.09) * np.minimum(1, t / 0.003) * (0.7 if b % 2 == 0 else 0.55)
        put(kick, s0, k)

    # ticks: a clock-like closed hat on every eighth, the off-beat louder, a quiet sixteenth between, from bar 2
    for e in range(bars * 8):
        if e < 8 and e < 4: continue
        for sub, g in ((0, 0.5 if e % 2 == 0 else 0.85), (1, 0.0 if e < 16 else 0.25)):
            if g == 0: continue
            s0 = int(round((e * 2 + sub) * sx * SR)); m = int(0.04 * SR)
            hh = np.diff(rng.standard_normal(m + 1)) * np.exp(-np.arange(m) / SR / 0.007)
            hh = highpass(lowpass(hh[:, None], 9000, 2), 5000, 2)[:, 0] * 0.18 * g
            pan = 0.35 if e % 2 else -0.35
            put(tick, s0, hh, 0, 1 - pan); put(tick, s0, hh, 1, 1 + pan)

    # the ostinato: 16-step plucked pattern on the chord tones; cycle 2 adds notes
    pat_a = [0, None, 1, None, 2, None, 1, None, 0, None, 1, 2, None, 3, None, 1]
    pat_b = [0, None, 1, 2, 3, None, 1, None, 0, 2, 1, None, 3, 2, None, 1]
    vel = [1, .0, .6, .0, .8, .0, .6, .0, .9, .0, .55, .7, .0, .85, .0, .6]
    for b in range(bars):
        cyc = b // (len(chords) * 2)
        if b % (len(chords) * 2) == 0 and cyc == 0: pass
        tones = [m + 12 for m in ost[(b // 2) % len(ost)]]
        pat = pat_a if cyc == 0 else pat_b
        for st in range(16):
            ix = pat[st]
            if ix is None: continue
            m = tones[ix % len(tones)]
            s0 = int(round((b * 16 + st) * sx * SR))
            put(mel, s0, pluck(m, amp=0.2 * max(vel[st], 0.55)), None)
        if cyc == 1 and b % 2 == 1:                      # a soft high answer on the second bar of each chord
            put(mel, int(round((b * 16 + 14) * sx * SR)), pluck(tones[-1] + 12, 0.45, 0.14, 0.1))
    # light ping-pong delay (dotted eighth)
    d = int(round(0.75 * beat * SR)); echo = np.zeros_like(mel)
    for i in (1, 2, 3):
        echo[d * i:, i % 2] += mel[: -d * i, 0] * 0.4 ** i
    mel = mel + echo

    # risers: noise sweeps up over the last 4 bars of each cycle and ends at the next phrase's downbeat
    cb = len(chords) * 2
    for c in range(cycles):
        n = int(4 * bar * SR)
        rs = sweep(4 * bar, lambda p: 500 * 2 ** (2.6 * p ** 1.4), lambda p: 0.28 * p ** 2.2 * (1 if p < 0.97 else (1 - p) / 0.03), 0.6, (-0.4, 0.4))
        put(riser, int(round((c * cb + cb - 4) * bar * SR)), rs[:, 0], 0); put(riser, int(round((c * cb + cb - 4) * bar * SR)), rs[:, 1], 1)

    dry = pad * 0.9 + low * 0.9 + kick * 0.3 + tick * 0.4
    wet = mel * 1.0 + riser * 0.6
    mix = reverb(dry + wet, 1.6, 0.2)
    mix = highpass(mix, 48, 4)
    loop = mix[:L].copy(); loop[: mix.shape[0] - L] += mix[L:]
    write(name, loop)


curious_bed('curious-pulse', 112,
            [[50, 57, 64, 65], [58, 62, 65, 69], [55, 58, 62, 69], [57, 62, 64, 67]],   # Dm(add9), Bbmaj7, Gm9, Asus4
            [[62, 65, 69, 64], [58, 62, 65, 69], [55, 58, 62, 65, 69], [57, 62, 64, 67]],
            [38, 34, 31, 33])

print('done:', sorted(os.listdir(OUT)))
