"""
Thai speech to text on the CPU, for modal_render.py's /transcribe endpoint.

Whisper gets about one Thai word in three wrong. This model was trained on
10,000 hours of Thai YouTube speech and gets about half as many wrong, at
roughly 25 times the speed of the audio on two cores. It writes everything in
Thai letters, English words included.

Model: icefall-asr-gigaspeech2-th-zipformer-2024-06-20 (Apache 2.0), packed for
sherpa-onnx (Apache 2.0). Silero VAD (MIT) finds the speech. The model's training speech, GigaSpeech 2, was shared for
non-commercial research and education only.
"""

import os
import re
from functools import lru_cache

import numpy as np

SAMPLE_RATE = 16_000
MODEL_DIR = os.environ.get("THAI_STT_MODEL", "/models/thai")
THREADS = int(os.environ.get("THAI_STT_THREADS", "2"))

# The model learned on short clips and drops words in long ones. 14 s scored
# best on the test speech (8 s and 20 s were both worse).
WINDOW_S = 14
# A quiet moment this long between two words ends a phrase.
PAUSE_S = 0.2

# What the model writes when nobody is talking.
STOCK = re.compile("(สวัสดี|ขอบคุณ)?(ครับ|ค่ะ|คะ)?")

FRAME = SAMPLE_RATE // 100
THAI_DIGITS = str.maketrans("๐๑๒๓๔๕๖๗๘๙", "0123456789")


@lru_cache(maxsize=1)
def recognizer():
    import sherpa_onnx

    part = lambda name: os.path.join(MODEL_DIR, name)
    return sherpa_onnx.OfflineRecognizer.from_transducer(
        encoder=part("encoder-epoch-12-avg-5.int8.onnx"),
        decoder=part("decoder-epoch-12-avg-5.onnx"),
        joiner=part("joiner-epoch-12-avg-5.int8.onnx"),
        tokens=part("tokens.txt"),
        num_threads=THREADS,
    )


def find_speech(samples: np.ndarray) -> list[tuple[float, float]]:
    """Where somebody talks, in seconds. Leans towards hearing too much."""
    import sherpa_onnx

    config = sherpa_onnx.VadModelConfig()
    config.silero_vad.model = os.path.join(MODEL_DIR, "silero_vad.onnx")
    config.silero_vad.threshold = 0.3
    config.silero_vad.min_speech_duration = 0.2
    config.silero_vad.max_speech_duration = 600
    config.sample_rate = SAMPLE_RATE
    vad = sherpa_onnx.VoiceActivityDetector(config, buffer_size_in_seconds=len(samples) / SAMPLE_RATE + 10)
    size = config.silero_vad.window_size
    for at in range(0, len(samples) - size + 1, size):
        vad.accept_waveform(samples[at : at + size])
    vad.flush()
    out = []
    while not vad.empty():
        out.append((vad.front.start / SAMPLE_RATE, (vad.front.start + len(vad.front.samples)) / SAMPLE_RATE))
        vad.pop()
    return out


def loudness(samples: np.ndarray) -> np.ndarray:
    """One value per 10 ms."""
    frames = len(samples) // FRAME
    return np.sqrt((samples[: frames * FRAME].reshape(frames, FRAME) ** 2).mean(axis=1))


def windows(samples: np.ndarray) -> list[tuple[int, int]]:
    """Cut into pieces of at most WINDOW_S, each cut at the quietest spot near its end."""
    loud = loudness(samples)
    frames = len(loud)
    size = WINDOW_S * 100
    quiet = 25  # frames averaged when looking for a pause
    out = []
    start = 0
    while start < frames:
        end = min(frames, start + size)
        if end < frames:
            first = start + size * 2 // 5
            end = first + int(np.argmin(np.convolve(loud[first:end], np.ones(quiet) / quiet, "valid"))) + quiet // 2
        out.append((start * FRAME, end * FRAME if end < frames else len(samples)))
        start = end
    return out


def tidy(text: str) -> str:
    """Write am as one letter, the way people type it, and use 0-9."""
    return re.sub("\u0e4d([\u0e48-\u0e4b]?)\u0e32", "\\1\u0e33", text).translate(THAI_DIGITS)


def pauses(quiet: np.ndarray) -> list[tuple[float, float]]:
    """Quiet stretches of at least PAUSE_S, in seconds."""
    edges = np.flatnonzero(np.diff(np.concatenate([[0], quiet.astype(np.int8), [0]])))
    return [(int(a) / 100, int(b) / 100) for a, b in zip(edges[::2], edges[1::2]) if b - a >= PAUSE_S * 100]


def to_segments(tokens: list[str], starts: list[float], quiet: np.ndarray, offset: float) -> list[dict]:
    """
    Model tokens and their start times → one segment per phrase, with word times.
    `quiet` says for every 10 ms of this piece whether nobody is speaking.
    """
    words = []
    for token, start in zip(tokens, starts):
        spaced = token.startswith((" ", "\u2581"))
        text = token.strip(" \u2581")
        if not text:
            continue
        # A mark can't start a word, and เ แ โ ใ ไ or a lone consonant can't end one.
        if words and not spaced and (
            re.match("[\u0e30-\u0e3a\u0e45\u0e47-\u0e4e]", text)
            or re.search("[\u0e40-\u0e44]$|^[\u0e01-\u0e2e]$", words[-1]["word"])
        ):
            words[-1]["word"] += text
            continue
        words.append({"word": text, "start": start, "spaced": spaced})

    for word in words:
        word["word"] = tidy(word["word"])
        letters = len(re.sub("[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]", "", word["word"]))
        word["length"] = 0.15 + 0.1 * letters  # a guess: the model only says when a word starts
    gaps = pauses(quiet)
    for i, word in enumerate(words):
        # The model often reports the word after a pause while the pause is still on.
        for begin, stop in gaps:
            if begin - 0.4 * word["length"] <= word["start"] < stop:
                word["start"] = stop
                word["spaced"] |= i > 0 and words[i - 1]["start"] < stop
        if i:
            word["start"] = max(word["start"], words[i - 1]["start"] + 0.08)
    # The first word of a piece is always reported at its very start.
    if len(words) > 1:
        words[0]["start"] = max(words[0]["start"], words[1]["start"] - words[0]["length"])

    segments = []
    for i, word in enumerate(words):
        if i == 0 or word["spaced"]:
            segments.append([])
        segments[-1].append(word)
        word["end"] = word["start"] + word["length"] * 1.5
        if i + 1 < len(words):
            following = words[i + 1]
            word["end"] = min(word["end"], following["start"])
            following["spaced"] |= any(word["start"] < a and b <= following["start"] + 0.05 for a, b in gaps)
            # A lone consonant is the tail of the word before it.
            following["spaced"] &= not re.fullmatch("[\u0e01-\u0e2e]\u0e4c?", following["word"])
        hush = [a for a, _ in gaps if word["start"] < a < word["end"]]
        word["end"] = min([word["end"], len(quiet) / 100, *hush])
    timed = lambda w: {
        "word": w["word"], "start": round(offset + w["start"], 3), "end": round(offset + w["end"], 3)
    }
    return [
        {
            "text": "".join(w["word"] for w in seg),
            "start": timed(seg[0])["start"],
            "end": timed(seg[-1])["end"],
            "words": [timed(w) for w in seg],
        }
        for seg in segments
    ]


def transcribe(pcm: bytes) -> list[dict]:
    """Raw 16-bit mono 16 kHz audio → [{text, start, end, words}], in seconds."""
    samples = np.frombuffer(pcm[: len(pcm) // 2 * 2], dtype="<i2").astype(np.float32) / 32768
    model = recognizer()
    speech = find_speech(samples)
    out = []
    for first, last in windows(samples):
        begin, stop = first / SAMPLE_RATE, last / SAMPLE_RATE
        spoken = sum(max(0, min(b, stop) - max(a, begin)) for a, b in speech)
        if spoken == 0:
            continue
        stream = model.create_stream()
        stream.accept_waveform(SAMPLE_RATE, samples[first:last])
        model.decode_stream(stream)
        if spoken < 2 and STOCK.fullmatch(stream.result.text.strip(" \u2581")):
            continue  # a greeting made up over music
        loud = loudness(samples[first:last])
        quiet = loud < 0.06 * np.percentile(loud, 90) if len(loud) else loud > 0  # 24 dB under the voice
        out += to_segments(stream.result.tokens, stream.result.timestamps, quiet, begin)
    return out
