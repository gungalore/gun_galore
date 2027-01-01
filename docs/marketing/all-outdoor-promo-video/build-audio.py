#!/usr/bin/env python3
"""Build the upbeat 20-second soundtrack for the ALL Outdoor promo video.

No narration. The mix is an original, locally synthesised track plus animation-
locked sound effects:

  - 120 BPM, D major, ten two-second bars: D–A–Bm–G ×2, then D–D.
  - Warm pad, bright plucked arpeggio, bouncing bass, kick, clap and shaker.
  - Scene-change whooshes, marker chimes on icon pops, a left-to-right courier
    route sweep and bell ticks as the partner logos appear in the CTA.

Run from this directory with Python + numpy/scipy:
    python build-audio.py
"""

from __future__ import annotations

import math
import wave
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt

BASE = Path(__file__).resolve().parent
SR = 48_000
DURATION = 20.0
N = int(SR * DURATION)
BPM = 120
BEAT = 60 / BPM  # 0.5 s
BAR = BEAT * 4  # 2.0 s; ten bars = exactly 20 s
PROGRESSION = ["D", "A", "Bm", "G", "D", "A", "Bm", "G", "D", "D"]
RNG = np.random.default_rng(26122026)


def midi_to_hz(note: int) -> float:
    return 440.0 * 2 ** ((note - 69) / 12)


def pan(mono: np.ndarray, position: float) -> np.ndarray:
    """Constant-power pan from -1 (left) to +1 (right)."""
    angle = (position + 1) * math.pi / 4
    return np.stack([mono * math.cos(angle), mono * math.sin(angle)], axis=1)


def add(mix: np.ndarray, signal: np.ndarray, start: float, gain: float = 1.0) -> None:
    if signal.ndim == 1:
        signal = np.stack([signal, signal], axis=1)
    start_index = round(start * SR)
    if start_index < 0:
        signal = signal[-start_index:]
        start_index = 0
    end_index = min(N, start_index + len(signal))
    if end_index > start_index:
        mix[start_index:end_index] += signal[: end_index - start_index] * gain


def edge_envelope(length: int, attack: float, release: float) -> np.ndarray:
    env = np.ones(length, dtype=np.float64)
    a = min(length, round(attack * SR))
    r = min(length, round(release * SR))
    if a:
        env[:a] = np.sin(np.linspace(0, math.pi / 2, a)) ** 2
    if r:
        env[-r:] *= np.cos(np.linspace(0, math.pi / 2, r)) ** 2
    return env


def rms(signal: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(signal, dtype=np.float64))))


def scale_to_rms(signal: np.ndarray, target: float) -> np.ndarray:
    current = rms(signal)
    return signal * (target / current) if current > 1e-12 else signal


def bandpass(signal: np.ndarray, low: float, high: float, order: int = 2) -> np.ndarray:
    sos = butter(order, [low, high], btype="bandpass", fs=SR, output="sos")
    return sosfilt(sos, signal)


def lowpass(signal: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    sos = butter(order, cutoff, btype="lowpass", fs=SR, output="sos")
    return sosfilt(sos, signal)


def highpass(signal: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    sos = butter(order, cutoff, btype="highpass", fs=SR, output="sos")
    return sosfilt(sos, signal)


# ── Upbeat music bed ───────────────────────────────────────────────────────

CHORDS = {
    "D": {"bass": 38, "tones": [50, 57, 62, 66, 69]},
    "A": {"bass": 45, "tones": [52, 57, 61, 64, 69]},
    "Bm": {"bass": 47, "tones": [54, 59, 62, 66, 71]},
    "G": {"bass": 43, "tones": [50, 55, 59, 62, 67]},
}
PAN_POSITIONS = [-0.62, 0.34, -0.22, 0.56, -0.4]


def build_pad() -> np.ndarray:
    pad = np.zeros((N, 2), dtype=np.float64)
    for bar_index, chord_name in enumerate(PROGRESSION):
        duration = BAR + 0.12
        length = round(duration * SR)
        time = np.arange(length) / SR
        env = edge_envelope(length, 0.18, 0.3)
        for note_index, note in enumerate(CHORDS[chord_name]["tones"]):
            frequency = midi_to_hz(note)
            phase = RNG.uniform(0, 2 * math.pi)
            voice = np.zeros(length, dtype=np.float64)
            for detune, weight in [(-0.0024, 0.58), (0.0, 0.76), (0.0024, 0.58)]:
                wave_phase = 2 * math.pi * frequency * (1 + detune) * time + phase
                voice += weight * (
                    np.sin(wave_phase)
                    + 0.26 * np.sin(2 * wave_phase + 0.2)
                    + 0.09 * np.sin(3 * wave_phase + 0.4)
                )
            voice *= env * (1 + 0.055 * np.sin(2 * math.pi * 0.24 * time + phase))
            add(pad, pan(voice, PAN_POSITIONS[note_index]), bar_index * BAR)
    pad = np.stack(
        [lowpass(pad[:, channel], 2400, order=2) for channel in range(2)], axis=1
    )
    return scale_to_rms(pad, 0.044)


def pluck(frequency: float, duration: float = 0.62) -> np.ndarray:
    length = round(duration * SR)
    time = np.arange(length) / SR
    phase = 2 * math.pi * frequency * time
    attack = 1 - np.exp(-time * 300)
    signal = (
        np.sin(phase) * np.exp(-time * 6.3)
        + 0.25 * np.sin(2 * phase + 0.15) * np.exp(-time * 10.2)
        + 0.095 * np.sin(3 * phase + 0.3) * np.exp(-time * 14)
    ) * attack
    tail = min(length, round(0.09 * SR))
    signal[-tail:] *= np.linspace(1, 0, tail)
    return signal


def build_arp() -> np.ndarray:
    arp = np.zeros((N, 2), dtype=np.float64)
    pattern = [0, 1, 2, 4, 3, 2, 1, 2]
    accents = [1.0, 0.66, 0.84, 0.68, 0.95, 0.67, 0.84, 0.64]

    for bar_index, chord_name in enumerate(PROGRESSION):
        notes = [note + 12 for note in CHORDS[chord_name]["tones"]]
        for step, (note_index, accent) in enumerate(zip(pattern, accents)):
            start = bar_index * BAR + step * (BEAT / 2)
            voice = pluck(midi_to_hz(notes[note_index]))
            position = -0.27 if step % 2 == 0 else 0.27
            add(arp, pan(voice * accent, position), start)

    delayed = np.zeros_like(arp)
    delay = round((BEAT * 0.75) * SR)
    delayed[delay:, 0] = arp[:-delay, 1] * 0.12
    delayed[delay:, 1] = arp[:-delay, 0] * 0.12
    arp += delayed
    return scale_to_rms(arp, 0.052)


def build_bass() -> np.ndarray:
    bass = np.zeros((N, 2), dtype=np.float64)
    for bar_index, chord_name in enumerate(PROGRESSION):
        root = CHORDS[chord_name]["bass"]
        for beat_index, interval in enumerate([0, 0, 12, 7]):
            frequency = midi_to_hz(root + interval)
            duration = 0.36
            length = round(duration * SR)
            time = np.arange(length) / SR
            env = edge_envelope(length, 0.012, 0.055) * np.exp(-time * 5.1)
            phase = 2 * math.pi * frequency * time
            voice = (
                np.sin(phase) + 0.28 * np.sin(2 * phase + 0.08) + 0.09 * np.sin(3 * phase)
            ) * env
            gain = [1.0, 0.82, 0.93, 0.8][beat_index]
            add(bass, pan(voice * gain, 0), bar_index * BAR + beat_index * BEAT)
    return scale_to_rms(bass, 0.057)


def kick_sample(duration: float = 0.26) -> np.ndarray:
    length = round(duration * SR)
    time = np.arange(length) / SR
    frequency = 52 + 76 * np.exp(-time * 34)
    phase = 2 * math.pi * np.cumsum(frequency) / SR
    body = np.sin(phase) * np.exp(-time * 16.5)
    click = 0.1 * np.sin(2 * math.pi * 180 * time) * np.exp(-time * 80)
    return body + click


def clap_sample() -> np.ndarray:
    duration = 0.22
    length = round(duration * SR)
    time = np.arange(length) / SR
    noise = bandpass(RNG.normal(0, 1, length), 850, 6200, order=2)
    env = (1 - np.exp(-time * 320)) * np.exp(-time * 29)
    body = 0.1 * np.sin(2 * math.pi * 185 * time) * np.exp(-time * 45)
    return noise * env * 0.85 + body


def shaker_sample() -> np.ndarray:
    duration = 0.07
    length = round(duration * SR)
    time = np.arange(length) / SR
    noise = highpass(RNG.normal(0, 1, length), 4800, order=3)
    return noise * np.exp(-time * 58) * (1 - np.exp(-time * 520))


def build_percussion() -> np.ndarray:
    percussion = np.zeros((N, 2), dtype=np.float64)
    kick = kick_sample()
    clap = clap_sample()

    for bar_index in range(len(PROGRESSION)):
        bar_start = bar_index * BAR
        # Four-on-the-floor soft kick with a little velocity movement.
        for beat_index, gain in enumerate([0.95, 0.7, 0.91, 0.72]):
            add(percussion, pan(kick, 0), bar_start + beat_index * BEAT, gain)
        # Clap on two and four.
        for beat_index in (1, 3):
            add(
                percussion,
                pan(clap, -0.13 if beat_index == 1 else 0.13),
                bar_start + beat_index * BEAT,
                0.29,
            )
        # Bright eighth-note shaker, slightly louder on the off-beat.
        for eighth in range(8):
            start = bar_start + eighth * (BEAT / 2)
            gain = 0.052 if eighth % 2 == 0 else 0.087
            add(
                percussion,
                pan(shaker_sample(), -0.3 if eighth % 2 == 0 else 0.3),
                start,
                gain,
            )

    return scale_to_rms(percussion, 0.057)


def build_air() -> np.ndarray:
    air = np.zeros((N, 2), dtype=np.float64)
    time = np.arange(N) / SR
    for channel in range(2):
        noise = bandpass(RNG.normal(0, 1, N), 220, 1500, order=2)
        noise = lowpass(noise, 1900, order=2)
        air[:, channel] = noise * (0.68 + 0.32 * np.sin(2 * math.pi * 0.11 * time + channel))
    env = np.ones(N, dtype=np.float64)
    env[: round(0.35 * SR)] = np.linspace(0, 1, round(0.35 * SR))
    env[-round(0.6 * SR) :] = np.linspace(1, 0, round(0.6 * SR))
    return scale_to_rms(air * env[:, None], 0.008)


# ── Animation-locked sound effects ─────────────────────────────────────────

SCENE_STARTS = [0, 2.5, 5.5, 7.5, 10.5, 13.0, 17.0]
TRANSITIONS = SCENE_STARTS[1:]


def bell(frequency: float, duration: float = 0.58, decay: float = 7.0) -> np.ndarray:
    length = round(duration * SR)
    time = np.arange(length) / SR
    phase = 2 * math.pi * frequency * time
    env = (1 - np.exp(-time * 170)) * np.exp(-time * decay)
    return (
        np.sin(phase) + 0.32 * np.sin(2.01 * phase) + 0.12 * np.sin(3.03 * phase)
    ) * env


def build_whooshes() -> np.ndarray:
    fx = np.zeros((N, 2), dtype=np.float64)
    for index, boundary in enumerate(TRANSITIONS):
        duration = 0.46
        length = round(duration * SR)
        progress = np.linspace(0, 1, length)
        peak_at = 0.6
        env = np.where(
            progress < peak_at,
            (progress / peak_at) ** 2.3,
            ((1 - progress) / (1 - peak_at)) ** 1.7,
        )
        low = bandpass(RNG.normal(0, 1, length), 360, 2600, order=2)
        high = bandpass(RNG.normal(0, 1, length), 900, 6400, order=2)
        sweep = np.sin(np.pi * progress)
        noise_l = (1 - sweep) * low + sweep * high
        noise_r = (1 - sweep) * np.roll(low, 17) + sweep * np.roll(high, 23)
        whoosh = np.stack([noise_l, noise_r], axis=1)
        whoosh /= max(1e-9, np.max(np.abs(whoosh)))
        add(
            fx,
            whoosh * env[:, None],
            boundary - duration * peak_at,
            0.17 if index == len(TRANSITIONS) - 1 else 0.125,
        )
    return fx


def blip(frequency: float, duration: float = 0.12, glide: float = 0.07) -> np.ndarray:
    """A short friendly upward blip for an icon pop."""
    length = round(duration * SR)
    time = np.arange(length) / SR
    phase = 2 * math.pi * frequency * ((1 + glide * time / duration) * time)
    env = np.sin(np.pi * np.minimum(time / duration, 1)) ** 2
    return np.sin(phase) * env


def build_marker_chimes() -> np.ndarray:
    fx = np.zeros((N, 2), dtype=np.float64)

    # Pops on the scene icons (the hook gets a small lift on its first headline).
    markers = [
        (0.27, 74),   # hook: D5
        (2.60, 76),   # list: E5 over A
        (5.58, 78),   # protection: F#5 over Bm
        (7.58, 79),   # courier: G5 over G
        (10.58, 81),  # community: A5 over D
        (13.10, 83),  # motivation: B5 over Bm
    ]
    for index, (when, note) in enumerate(markers):
        position = -0.15 if index % 2 == 0 else 0.15
        add(fx, pan(bell(midi_to_hz(note), 0.52, 8.0) * 0.55, position), when, 0.106)
        add(fx, pan(blip(midi_to_hz(note), 0.1) * 0.25, position), when, 0.106)

    # QR pop, a rising bell run as the partner logos arrive, and a high CTA accent.
    add(fx, pan(blip(midi_to_hz(81), 0.13, 0.1), 0.12), 17.55, 0.11)
    logo_notes = [74, 78, 81, 86]  # D5 F#5 A5 D6
    for index, note in enumerate(logo_notes):
        voice = bell(midi_to_hz(note), 0.48, 8.5)
        add(fx, pan(voice, -0.42 + index * 0.28), 17.76 + index * 0.11, 0.085)

    # A bright D-major shimmer as the orange CTA arrives.
    for index, note in enumerate([78, 81, 86]):
        voice = bell(midi_to_hz(note), 0.84, 5.1)
        add(fx, pan(voice, -0.24 + index * 0.24), 17.0 + index * 0.024, 0.07)

    return fx


def build_route_sweep() -> np.ndarray:
    """Stereo sweep while the parcel marker travels Seller → Buyer."""
    fx = np.zeros((N, 2), dtype=np.float64)
    start = 8.28
    duration = 1.32
    length = round(duration * SR)
    progress = np.linspace(0, 1, length)
    env = np.sin(np.pi * progress) ** 0.78

    low = bandpass(RNG.normal(0, 1, length), 300, 1600, order=2)
    mid = bandpass(RNG.normal(0, 1, length), 1100, 4500, order=2)
    high = bandpass(RNG.normal(0, 1, length), 2800, 7200, order=2)
    weight = progress ** 1.35
    mono = (1 - weight) * low * 0.9 + weight * (mid * 0.78 + high * 0.35)
    left_gain = np.cos((progress * 0.9 + 0.05) * math.pi / 2)
    right_gain = np.sin((progress * 0.9 + 0.05) * math.pi / 2)
    sweep = np.stack([mono * left_gain, mono * right_gain], axis=1)
    sweep /= max(1e-9, np.max(np.abs(sweep)))
    add(fx, sweep * env[:, None], start, 0.085)

    # Arrival tick when the truck reaches the Buyer dot.
    arrival = bell(midi_to_hz(86), 0.5, 8.5)
    add(fx, pan(arrival, 0.55), 9.60, 0.095)
    return fx


def main() -> None:
    bed = (
        build_pad()
        + build_arp()
        + build_bass()
        + build_percussion()
        + build_air()
    )
    bed = scale_to_rms(bed, 0.097)
    fx = build_whooshes() + build_marker_chimes() + build_route_sweep()

    mix = bed + fx
    fade_in = round(0.045 * SR)
    fade_out = round(0.24 * SR)
    mix[:fade_in] *= np.linspace(0, 1, fade_in)[:, None]
    mix[-fade_out:] *= np.cos(np.linspace(0, math.pi / 2, fade_out))[:, None] ** 2
    for channel in range(2):
        mix[:, channel] = highpass(mix[:, channel], 30, order=2)
    mix *= 0.88 / np.max(np.abs(mix))

    output = BASE / "all-outdoor-promo-ad-20s-audio.wav"
    with wave.open(str(output), "wb") as handle:
        handle.setnchannels(2)
        handle.setsampwidth(2)
        handle.setframerate(SR)
        handle.writeframes((np.clip(mix, -1, 1) * 32767).astype("<i2").tobytes())

    print(f"Wrote {output.name}: {N / SR:.3f}s, {SR} Hz stereo")
    print(f"Peak: {np.max(np.abs(mix)):.3f}; RMS: {rms(mix):.4f}")
    print("Bed RMS:", round(rms(bed), 4), "| Effects RMS:", round(rms(fx), 4))
    print("Transition whooshes at:", ", ".join(f"{t:.2f}" for t in TRANSITIONS))


if __name__ == "__main__":
    main()
