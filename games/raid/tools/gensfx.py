#!/usr/bin/env python3
"""Renders Raid's sound effects into small audio files (public/assets/sfx/).

    python3 tools/gensfx.py            # all sounds, MP3 for the game
    python3 tools/gensfx.py --wav DIR  # also keep the WAVs (for listening tests)

Every sound is built from layers the way action RPGs do it: a whoosh or wind-up, a hard
transient, a material body (flesh, wood, iron, stone), a low thump for weight and a short
stone-hall tail. Nothing is downloaded: all layers are synthesised here (modal metal, plucked
strings, filtered noise), so the files are free to use. Warm, hand-made and a bit over the top
like the HerpDerp figures; no 8-bit squares. Seeded, so the output only changes with the code.
"""
import os
import subprocess
import sys

import numpy as np
from scipy import signal

SR = 44100
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'assets', 'sfx')
rng = np.random.default_rng(7)


# ---------------------------------------------------------------- building blocks
def t_(dur):
    return np.arange(int(dur * SR)) / SR


def env(dur, attack=0.002, decay=0.2, curve=1.0):
    t = t_(dur)
    a = np.clip(t / max(attack, 1e-4), 0, 1)
    d = np.exp(-np.maximum(t - attack, 0) / max(decay, 1e-4)) ** curve
    return a * d


def noise(dur):
    return rng.standard_normal(int(dur * SR))


def bp(x, lo, hi, order=2):
    sos = signal.butter(order, [lo, min(hi, SR / 2 - 100)], 'bandpass', fs=SR, output='sos')
    return signal.sosfilt(sos, x)


def lp(x, f, order=2):
    return signal.sosfilt(signal.butter(order, f, 'lowpass', fs=SR, output='sos'), x)


def hp(x, f, order=2):
    return signal.sosfilt(signal.butter(order, f, 'highpass', fs=SR, output='sos'), x)


def sweep_bp(x, f0, f1, q=1.2, steps=48):
    """Band-pass whose centre glides from f0 to f1 (a moving blade or cloth)."""
    out = np.zeros_like(x)
    n = len(x)
    win = n // steps + 1
    fs = np.geomspace(f0, f1, steps)
    for i, f in enumerate(fs):
        a, b = i * win, min(n, (i + 1) * win + win)
        seg = bp(x[max(0, a - win):b], f / (1 + 0.5 / q), f * (1 + 0.5 / q))
        seg = seg[a - max(0, a - win):]
        w = np.hanning(len(seg))
        out[a:a + len(seg)] += seg * w
    return out


def thump(dur=0.25, f0=130, f1=42, decay=0.09):
    """Body of a hit: a dull, muffled thud (low-passed noise) with a little pitched punch.
    Kept moderate and above 70 Hz, so small speakers do not boom or distort."""
    t = t_(dur)
    f1 = max(f1, 75)
    f0 = max(f0, f1 + 20)
    f = f1 + (f0 - f1) * np.exp(-t / 0.03)
    ph = 2 * np.pi * np.cumsum(f) / SR
    tone = np.sin(ph) * env(dur, 0.002, min(decay, 0.06))
    thud = lp(noise(dur), 320) * env(dur, 0.001, min(decay, 0.07))
    return hp(0.3 * tone + 0.9 * norm(thud), 70) * 0.55


def modal(dur, f0, ratios, decays, amps, detune=0.0):
    """Struck metal/wood: resonators excited by a short noise burst, like a real strike.
    The ringing carries a little noise and wobble, so it never sounds like a clean beep."""
    n = int(dur * SR)
    t = t_(dur)
    exc = np.zeros(n)
    k = int(0.004 * SR)
    exc[:k] = rng.standard_normal(k) * np.linspace(1, 0, k)
    x = np.zeros(n)
    for r, d, a in zip(ratios, decays, amps):
        f = f0 * r * (1 + rng.uniform(-detune, detune))
        if f > 9000:  # keep metal warm, no piercing top
            continue
        q = min(400, np.pi * f * d * 0.5)
        b, aa = signal.iirpeak(f, max(2, q), fs=SR)
        ring = signal.lfilter(b, aa, exc)
        ring = ring * np.exp(-t / d) * (1 + 0.04 * np.sin(2 * np.pi * rng.uniform(4, 9) * t))
        x += a * norm(ring)
    return x * env(dur, 0.0005, 10)


def pluck(dur, f, damp=0.996, bright=0.5):
    """Karplus-Strong string (bowstring, lute)."""
    n = int(dur * SR)
    p = int(SR / f)
    buf = rng.uniform(-1, 1, p)
    buf = lp(buf, 1500 + bright * 6000)
    out = np.zeros(n)
    for i in range(n):
        j = i % p
        out[i] = buf[j]
        buf[j] = damp * 0.5 * (buf[j] + buf[(j + 1) % p])
    return out


def add(buf, s, c):
    """Adds c into buf at sample s, cut at the end of buf."""
    if s >= len(buf):
        return
    m = min(len(c), len(buf) - s)
    buf[s:s + m] += c[:m]


def click(dur=0.012, lo=1500, hi=9000):
    return bp(noise(dur), lo, hi) * env(dur, 0.0003, dur / 4)


def hall(dur=0.6, bright=3500):
    """Short stone-hall impulse response."""
    t = t_(dur)
    ir = noise(dur) * np.exp(-t / (dur / 5))
    ir = lp(ir, bright)
    ir[0] = 1.0
    return ir / np.abs(ir).sum() * 6


def verb(x, wet=0.18, dur=0.6, bright=3500):
    w = signal.fftconvolve(x, hall(dur, bright))[:len(x) + int(dur * SR)]
    dry = np.concatenate([x, np.zeros(len(w) - len(x))])
    return dry * (1 - wet * 0.5) + w * wet


def sat(x, drive=1.5):
    """Gentle glue only: a soft knee on the loudest peaks, no audible distortion."""
    x = norm(x, 0.8)
    return np.tanh(x * 1.1) / np.tanh(1.1)


def mix(*parts):
    n = max(len(p) for _, p in parts)
    out = np.zeros(n)
    for start, p in parts:
        s = int(start * SR)
        if s + len(p) > len(out):
            out = np.concatenate([out, np.zeros(s + len(p) - len(out))])
        out[s:s + len(p)] += p
    return out


def at(start, x):
    return (start, x)


def finish(x, peak=0.8, fade=0.02):
    x = hp(x - np.mean(x), 60)
    x = norm(x, 0.95)
    x = np.tanh(x * 1.2) / np.tanh(1.2)  # soft limiter: never clips
    f = int(fade * SR)
    if len(x) > f:
        x[-f:] *= np.linspace(1, 0, f)
    # trim trailing silence
    a = np.abs(x)
    keep = np.nonzero(a > 1e-3 * a.max())[0]
    if len(keep):
        x = x[:keep[-1] + int(0.01 * SR)]
    return x / (np.abs(x).max() + 1e-9) * peak


def norm(x, g=1.0):
    return x / (np.abs(x).max() + 1e-9) * g


# ---------------------------------------------------------------- materials
def whoosh(dur=0.22, f0=500, f1=2400, g=1.0):
    x = sweep_bp(noise(dur), f0, f1, q=1.4)
    e = np.sin(np.pi * np.clip(t_(dur) / dur, 0, 1)) ** 1.6
    return norm(x * e, g)


def flesh(dur=0.16, g=1.0):
    body = lp(noise(dur), 900) * env(dur, 0.001, 0.035)
    squish = bp(noise(dur), 350, 1400) * env(dur, 0.003, 0.05)
    return norm(body * 0.8 + squish * 0.6, g)


def leather(dur=0.12, g=1.0):
    return norm(bp(noise(dur), 600, 3000) * env(dur, 0.0005, 0.018), g)


def iron(f0=620, dur=0.6, g=1.0, decay=0.18):
    return norm(modal(dur, f0, [1, 2.76, 5.40, 8.93, 13.3], [decay, decay * 0.6, decay * 0.4, decay * 0.25, decay * 0.15],
                      [1, 0.7, 0.45, 0.3, 0.2], 0.01), g)


def wood(f0=210, dur=0.25, g=1.0):
    k = modal(dur, f0, [1, 2.3, 3.9, 5.2], [0.05, 0.03, 0.02, 0.012], [1, 0.6, 0.4, 0.2], 0.03)
    return norm(k + lp(noise(dur), 2500) * env(dur, 0.0005, 0.01) * 0.6, g)


def stone(dur=0.4, g=1.0):
    crunch = bp(noise(dur), 150, 2200) * env(dur, 0.001, 0.07)
    grit = np.zeros(int(dur * SR))
    for _ in range(14):
        s = int(rng.uniform(0.005, dur * 0.7) * SR)
        c = click(0.01, 800, 5000) * rng.uniform(0.2, 0.6)
        add(grit, s, c)
    return norm(crunch + grit, g)


def coins(n=5, dur=0.6, g=1.0, spread=0.25):
    x = np.zeros(int(dur * SR))
    for _ in range(n):
        s = int(rng.uniform(0, spread) * SR)
        c = modal(0.35, rng.uniform(2600, 4200), [1, 1.53, 2.41, 3.1], [0.12, 0.08, 0.05, 0.03], [1, 0.6, 0.4, 0.2], 0.02)
        c = c * rng.uniform(0.4, 1)
        add(x, s, c)
    return norm(x, g)


def grunt(f0=150, dur=0.22, g=1.0, vowel=(600, 1000)):
    """Short throaty grunt: buzzy source through two formants."""
    t = t_(dur)
    f = f0 * (1.15 - 0.3 * t / dur)
    ph = 2 * np.pi * np.cumsum(f * (1 + 0.02 * noise(dur))) / SR
    voiced = sum(np.sin(k * ph) / k for k in range(1, 9))
    src = 0.35 * voiced + 0.8 * noise(dur)  # breathy, not buzzy
    v = bp(src, vowel[0] * 0.7, vowel[0] * 1.3) + 0.6 * bp(src, vowel[1] * 0.8, vowel[1] * 1.25)
    return norm(lp(v, 3000) * env(dur, 0.01, dur / 3), g)


# ---------------------------------------------------------------- the sounds
def s_swing(i):
    d = rng.uniform(0.16, 0.2)
    return verb(whoosh(d, rng.uniform(600, 800), rng.uniform(2200, 3000)), 0.08)


def s_swing_heavy(i):
    d = rng.uniform(0.26, 0.32)
    w = whoosh(d, rng.uniform(220, 300), rng.uniform(900, 1200))
    rumble = bp(noise(d), 160, 500) * np.sin(np.pi * t_(d) / d) * 0.4
    return verb(mix(at(0, w), at(0, norm(rumble, 0.6))), 0.1)


def s_thrust(i):
    d = 0.13
    w = whoosh(d, 1200, rng.uniform(3500, 4500))
    return verb(mix(at(0, w), at(0.09, leather(0.05, 0.4))), 0.06)


def s_hit_blade(i):
    """Sword/axe into a leather-clad body: slice, flesh, thump."""
    slice_ = hp(noise(0.06), 2500) * env(0.06, 0.0005, 0.012)
    ring = iron(rng.uniform(1100, 1500), 0.25, 0.25, 0.05)
    x = mix(at(0, norm(lp(slice_, 7000), 0.35)), at(0, flesh(0.18, 1.0)), at(0, thump(0.2, 150, 50, 0.06) * 1.1), at(0.002, ring * 0.6))
    return verb(sat(x, 2.0), 0.12)


def s_hit_blunt(i):
    """Hammer/fist: heavy thump, crunch, short wooden knock of the haft."""
    x = mix(at(0, thump(0.32, 110, 38, 0.11) * 1.2), at(0, flesh(0.2, 0.8)), at(0, stone(0.18, 0.35)),
            at(0.001, wood(rng.uniform(160, 220), 0.2, 0.35)))
    return verb(sat(x, 2.4), 0.14)


def s_hit_pierce(i):
    """Dagger/spear: quick stab, leather pop, small thump."""
    x = mix(at(0, leather(0.08, 0.8)), at(0.004, flesh(0.12, 0.8)), at(0, thump(0.12, 180, 70, 0.035) * 0.6))
    return verb(sat(x, 1.8), 0.1)


def s_crit(i):
    """Extra layer on a critical hit: a bright iron ring and a deeper punch."""
    x = mix(at(0, iron(rng.uniform(780, 900), 0.7, 0.8, 0.22)), at(0, thump(0.3, 95, 35, 0.12)), at(0, click(0.02) * 0.6))
    return verb(sat(x, 1.6), 0.25, 0.9)


def s_hurt(i):
    """The hero is hit: dull thump on armour plus a short grunt."""
    x = mix(at(0, thump(0.2, 140, 50, 0.06)), at(0, leather(0.1, 0.6)), at(0.02, grunt(rng.uniform(150, 190), 0.2, 0.5)))
    return verb(sat(x, 1.8), 0.12)


def s_block(i):
    """Iron on a shield: clang with a wooden board behind it."""
    x = mix(at(0, iron(rng.uniform(480, 560), 0.8, 1.0, 0.25)), at(0, wood(140, 0.25, 0.7)), at(0, click(0.015) * 0.8))
    return verb(sat(x, 1.4), 0.25, 0.9)


def s_enemy_dead(i):
    """A body hits the ground: cloth, thump, a little gear rattle."""
    rattle = coins(3, 0.3, 0.15, 0.1)
    x = mix(at(0, whoosh(0.12, 300, 900, 0.3)), at(0.08, thump(0.3, 90, 38, 0.1)), at(0.08, bp(noise(0.25), 200, 900) * env(0.25, 0.002, 0.06) * 0.7),
            at(0.1, rattle))
    return verb(sat(x, 1.6), 0.12)


def s_hero_dead(i):
    x = mix(at(0, grunt(140, 0.4, 0.7, (500, 900))), at(0.15, thump(0.4, 80, 32, 0.15)), at(0.17, coins(4, 0.4, 0.2, 0.15)))
    return verb(sat(x, 1.5), 0.3, 1.2)


def s_bow(i):
    """Bowstring release: low twang, a slap on the bracer, the arrow whoosh."""
    tw = pluck(0.35, rng.uniform(95, 115), 0.99, 0.3) * env(0.35, 0.001, 0.12)
    x = mix(at(0, norm(tw, 0.8)), at(0, leather(0.04, 0.5)), at(0.01, whoosh(0.14, 1500, 4000, 0.5)))
    return verb(x, 0.08)


def s_bow_full(i):
    """Full draw: wooden creak."""
    d = 0.35
    t = t_(d)
    creak = np.zeros_like(t)
    for k in range(int(d * 90)):
        s = int(k / 90 * SR * (1 + rng.uniform(-0.2, 0.2)))
        c = wood(rng.uniform(600, 800), 0.03, 0.3)
        add(creak, s, c)
    return verb(norm(creak * np.linspace(0.3, 1, len(t)), 0.5), 0.08)


def s_bow_full_shot(i):
    return mix(at(0, s_bow(i)), at(0, thump(0.15, 160, 80, 0.04) * 0.5))


def s_crossbow(i):
    """Heavy latch snap, iron prod twang, bolt whoosh."""
    x = mix(at(0, wood(320, 0.12, 0.9)), at(0, iron(240, 0.4, 0.6, 0.08)), at(0, click(0.02, 800, 6000)),
            at(0.005, whoosh(0.12, 900, 3000, 0.6)))
    return verb(sat(x, 1.5), 0.1)


def s_slam(i):
    """Hammer finisher on the ground: big thump, stone crunch, debris."""
    x = mix(at(0, thump(0.5, 100, 30, 0.16) * 1.3), at(0, stone(0.5, 0.8)), at(0.06, stone(0.35, 0.3)))
    return verb(sat(x, 2.2), 0.25, 1.0, 2500)


def s_boom(i):
    """Explosion (powder keg, catapult stone): low blast and falling rubble."""
    blast = lp(noise(1.0), 400) * env(1.0, 0.002, 0.25)
    x = mix(at(0, thump(0.6, 80, 25, 0.2) * 1.4), at(0, norm(blast, 1.0)), at(0.1, stone(0.6, 0.4)))
    return verb(sat(x, 2.5), 0.3, 1.4, 2000)


def s_boss_step(i):
    x = mix(at(0, thump(0.35, 70, 28, 0.12) * 0.8), at(0, stone(0.2, 0.35)))
    return verb(sat(x, 2.0), 0.2, 1.0, 1800)


def s_croc_step(i):
    """A big crocodile's foot slapping into mud: wet, short, not a stomp."""
    d = 0.32
    slap = bp(noise(d), 250, 1600) * env(d, 0.001, 0.03)
    squelch = sweep_bp(noise(d), 900, 380, q=2.0) * env(d, 0.01, 0.09) * 0.7
    drops = np.zeros(int(d * SR))
    for _ in range(5):
        add(drops, int(rng.uniform(0.02, 0.18) * SR), click(0.008, 1800, 5000) * rng.uniform(0.15, 0.4))
    weight = thump(0.18, 110, 70, 0.05) * 0.35
    return verb(mix(at(0, slap), at(0, squelch), at(0, drops), at(0, weight)), 0.12, 0.5, 2500)


def croc_hiss(d=0.75):
    hiss = bp(noise(d), 1600, 4800) * np.sin(np.pi * np.clip(t_(d) / d, 0, 1)) ** 0.8
    growl = grunt(58, d, 1.0, (320, 650))
    rumble = lp(noise(d), 200) * (0.6 + 0.4 * np.sin(2 * np.pi * 23 * t_(d))) * env(d, 0.05, d / 2)
    return mix(at(0, hiss * 0.45), at(0, growl * 0.9), at(0, rumble * 0.5))


def s_v_croc(i):
    return verb(croc_hiss(0.7 + 0.1 * i), 0.15, 0.6, 3000)


def s_v_croc_hurt(i):
    return verb(croc_hiss(0.3 + 0.05 * i), 0.1, 0.4, 3000)


def s_v_croc_die(i):
    """A last hiss sinking into bubbles ("Blubb")."""
    d = 0.9
    x = croc_hiss(0.35) * 0.7
    x = np.pad(x, (0, max(0, int(d * SR) - len(x))))
    for k in range(6):
        b = 0.06
        f = rng.uniform(180, 420)
        tt = t_(b)
        blip = np.sin(2 * np.pi * np.cumsum(f * (1 + 1.5 * tt / b)) / SR) * env(b, 0.002, 0.03)
        add(x, int((0.3 + k * 0.09 + rng.uniform(0, 0.03)) * SR), blip * 0.5)
    return verb(lp(x, 5000), 0.15, 0.6, 2500)


def s_poison_tick(i):
    """Soft sickly bubbling: a few low blips over a hiss, quiet enough to repeat."""
    d = 0.45
    x = bp(noise(d), 700, 2500) * env(d, 0.02, 0.15) * 0.25
    for k in range(4):
        b = 0.07
        f = rng.uniform(260, 520)
        tt = t_(b)
        blip = np.sin(2 * np.pi * np.cumsum(f * (1 + 0.9 * tt / b)) / SR) * env(b, 0.003, 0.035)
        add(x, int((0.02 + k * 0.08 + rng.uniform(0, 0.02)) * SR), blip * 0.6)
    return verb(lp(x, 3500), 0.15, 0.4, 2500)


def s_burn_tick(i):
    """Short soft crackle of a burning cloak."""
    d = 0.3
    x = bp(noise(d), 1500, 6000) * env(d, 0.01, 0.1) * 0.3
    for _ in range(7):
        add(x, int(rng.uniform(0, 0.22) * SR), click(0.006, 2000, 7000) * rng.uniform(0.2, 0.6))
    return verb(x, 0.1, 0.3, 4000)


def s_spin(i):
    d = 0.45
    x = np.zeros(int(d * SR))
    for k in range(3):
        w = whoosh(0.18, 500, 2200, 0.8)
        s = int(k * 0.13 * SR)
        add(x, s, w)
    return verb(x, 0.1)


def s_dodge(i):
    return verb(mix(at(0, whoosh(0.2, 400, 1600, 0.7)), at(0.12, leather(0.06, 0.3))), 0.06)


def s_coin(i):
    return verb(coins(3 + i % 3, 0.5, 0.8, 0.12), 0.15)


def s_loot(i):
    """Item drop: wooden clunk plus a bright ringing pling."""
    x = mix(at(0, wood(240, 0.2, 0.7)), at(0.05, iron(1320, 0.8, 0.5, 0.25)), at(0.12, iron(1760, 0.8, 0.35, 0.25)))
    return verb(x, 0.25, 0.9)


def s_chest(i):
    """Iron lock click, creaking lid, wooden thud, coins."""
    d = 0.5
    creak = np.zeros(int(d * SR))
    for k in range(30):
        s = int(k / 60 * SR)
        c = wood(rng.uniform(300, 420) * (1 + k / 60), 0.03, 0.25)
        add(creak, s, c)
    x = mix(at(0, iron(1500, 0.2, 0.5, 0.04)), at(0.05, creak), at(0.5, wood(120, 0.3, 1.0)), at(0.5, thump(0.2, 110, 50, 0.05) * 0.6),
            at(0.6, coins(6, 0.7, 0.6, 0.3)))
    return verb(x, 0.2, 0.8)


def s_crate(i):
    """Wooden crate scraping over stone."""
    d = 0.35
    scrape = bp(noise(d), 200, 1200) * (0.6 + 0.4 * np.sin(2 * np.pi * 23 * t_(d))) * env(d, 0.03, 0.2)
    return verb(mix(at(0, norm(scrape, 0.7)), at(0, wood(170, 0.15, 0.5))), 0.12)


def s_thud(i):
    return verb(sat(mix(at(0, wood(130, 0.3, 0.9)), at(0, thump(0.25, 100, 40, 0.07))), 1.5), 0.15)


def s_lever(i):
    """Iron lever: ratchet clacks and a final clunk."""
    x = mix(*[at(k * 0.05, iron(900 + k * 40, 0.1, 0.35, 0.02)) for k in range(4)], at(0.22, wood(150, 0.25, 0.9)), at(0.22, iron(300, 0.4, 0.4, 0.1)))
    return verb(x, 0.2, 0.8)


def s_gate(i):
    """Heavy portcullis/door: chain rattle and a deep boom."""
    rattle = np.zeros(int(0.6 * SR))
    for k in range(18):
        s = int(k * 0.03 * SR)
        c = iron(rng.uniform(700, 1100), 0.08, 0.3, 0.015)
        add(rattle, s, c)
    x = mix(at(0, rattle), at(0.55, thump(0.5, 80, 30, 0.16) * 0.5), at(0.55, wood(140, 0.4, 0.8)))
    return verb(sat(x, 1.6), 0.3, 1.2, 2500)


def s_potion(i):
    """Cork pop and three gulps."""
    pop = mix(at(0, click(0.01, 600, 3000)), at(0, thump(0.06, 500, 200, 0.012) * 0.6))
    gulps = [at(0.15 + k * 0.17, norm(bp(noise(0.08), 300, 900) * env(0.08, 0.01, 0.025) + thump(0.08, 240, 140, 0.03) * 0.5, 0.6))
             for k in range(3)]
    return verb(mix(at(0, norm(pop, 0.8)), *gulps), 0.1)


def s_levelup(i):
    """Lute chord strum, rising: D major."""
    x = mix(*[at(k * 0.06, pluck(1.4, f, 0.997, 0.6) * 0.5) for k, f in enumerate([146.8, 220, 293.7, 370, 440, 587.3])])
    return verb(norm(x), 0.3, 1.2)


def s_anvil(i):
    x = mix(at(0, iron(1250, 0.9, 1.0, 0.3)), at(0.17, iron(1250, 0.9, 0.9, 0.3)), at(0.17, click(0.02) * 0.5))
    return verb(sat(x, 1.3), 0.3, 1.0)


def s_rubble(i):
    return verb(mix(at(0, stone(0.5, 0.9)), at(0, thump(0.3, 90, 35, 0.1) * 0.6), at(0.12, stone(0.3, 0.4))), 0.2, 0.9)


SOUNDS = {
    # name: (builder, variants)
    'swing': (s_swing, 3),
    'swing_heavy': (s_swing_heavy, 3),
    'thrust': (s_thrust, 3),
    'hit_blade': (s_hit_blade, 4),
    'hit_blunt': (s_hit_blunt, 3),
    'hit_pierce': (s_hit_pierce, 3),
    'crit': (s_crit, 2),
    'hurt': (s_hurt, 3),
    'block': (s_block, 3),
    'enemy_dead': (s_enemy_dead, 3),
    'hero_dead': (s_hero_dead, 1),
    'bow': (s_bow, 3),
    'bow_full': (s_bow_full, 1),
    'bow_full_shot': (s_bow_full_shot, 2),
    'crossbow': (s_crossbow, 2),
    'slam': (s_slam, 2),
    'boom': (s_boom, 2),
    'boss_step': (s_boss_step, 2),
    'spin': (s_spin, 2),
    'dodge': (s_dodge, 2),
    'coin': (s_coin, 3),
    'loot': (s_loot, 1),
    'chest': (s_chest, 1),
    'crate': (s_crate, 2),
    'thud': (s_thud, 2),
    'lever': (s_lever, 1),
    'gate': (s_gate, 1),
    'potion': (s_potion, 1),
    'levelup': (s_levelup, 1),
    'anvil': (s_anvil, 1),
    'rubble': (s_rubble, 2),
    'croc_step': (s_croc_step, 2),
    'v_croc': (s_v_croc, 2),
    'v_croc_die': (s_v_croc_die, 1),
    'v_croc_hurt': (s_v_croc_hurt, 2),
    'poison_tick': (s_poison_tick, 2),
    'burn_tick': (s_burn_tick, 2),
}


# Kept as the old synth sound in audio.ts (the owner liked the chest better that way).
SYNTH_ONLY = {'chest'}


def write_wav(path, x):
    import wave
    pcm = (np.clip(x, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def main():
    wav_dir = None
    if '--wav' in sys.argv:
        wav_dir = sys.argv[sys.argv.index('--wav') + 1]
        os.makedirs(wav_dir, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    tmp = os.path.join(OUT, '_tmp.wav')
    manifest = {}
    for name, (fn, n) in SOUNDS.items():
        if name not in SYNTH_ONLY:
            manifest[name] = n
        for i in range(n):
            x = finish(fn(i))  # rendered even when skipped, so the random draws of later sounds stay the same
            if name in SYNTH_ONLY:
                continue
            write_wav(tmp, x)
            if wav_dir:
                write_wav(os.path.join(wav_dir, f'{name}_{i + 1}.wav'), x)
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', tmp, '-codec:a', 'libmp3lame', '-b:a', '64k',
                            os.path.join(OUT, f'{name}_{i + 1}.mp3')], check=True)
    os.remove(tmp)
    import json
    with open(os.path.join(OUT, 'sfx.json'), 'w') as f:
        json.dump(manifest, f, indent=1, sort_keys=True)
    total = sum(os.path.getsize(os.path.join(OUT, p)) for p in os.listdir(OUT))
    print(f'{sum(manifest.values())} files, {total / 1024:.0f} KB')


if __name__ == '__main__':
    main()
