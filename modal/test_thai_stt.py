"""python3 modal/test_thai_stt.py (needs numpy; the model isn't loaded)"""

import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import thai_stt  # noqa: E402


def quiet(seconds, *spans):
    """Speech everywhere except in the given spans."""
    out = np.zeros(int(seconds * 100), bool)
    for a, b in spans:
        out[int(a * 100) : int(b * 100)] = True
    return out


class ThaiStt(unittest.TestCase):
    def test_windows_cover_the_audio_and_cut_in_the_pause(self):
        audio = np.full(40 * 16000, 0.2, np.float32)
        audio[int(10.0 * 16000) : int(10.6 * 16000)] = 0
        spans = thai_stt.windows(audio)
        self.assertEqual((spans[0][0], spans[-1][1]), (0, len(audio)))
        self.assertTrue(all(a[1] == b[0] for a, b in zip(spans, spans[1:])))
        self.assertTrue(all(b - a <= 14 * 16000 for a, b in spans))
        self.assertTrue(10.0 <= spans[0][1] / 16000 <= 10.6)
        self.assertEqual(thai_stt.windows(audio[:50]), [])

    def test_a_word_reported_during_a_pause_starts_after_it(self):
        segs = thai_stt.to_segments(["สวัสดี", "ครับ", "วัน", "นี้"], [0.0, 0.5, 1.0, 1.7], quiet(3, (0.9, 1.4)), 10)
        self.assertEqual([s["text"] for s in segs], ["สวัสดีครับ", "วันนี้"])
        self.assertEqual(segs[1]["start"], 11.4)
        self.assertEqual(segs[0]["end"], 10.9)

    def test_loose_letters_stay_on_their_word(self):
        segs = thai_stt.to_segments(["เปลือ", "ก", "เ", "ขา"], [0.1, 0.9, 1.0, 1.1], quiet(2, (0.6, 0.85)), 0)
        self.assertEqual("".join(s["text"] for s in segs), "เปลือกเขา")
        self.assertEqual([w["word"] for s in segs for w in s["words"]][-1], "กเขา")

    def test_spelling_is_what_people_type(self):
        self.assertEqual(thai_stt.tidy("ส\u0e4d\u0e32หรับ น\u0e4d\u0e49\u0e32 ๒๕"), "สำหรับ น้ำ 25")

    def test_only_a_bare_greeting_counts_as_made_up(self):
        self.assertTrue(thai_stt.STOCK.fullmatch("สวัสดีครับ"))
        self.assertFalse(thai_stt.STOCK.fullmatch("สวัสดีครับวันนี้"))

    def test_times_never_run_backwards(self):
        segs = thai_stt.to_segments(list("กขคงจฉช"), [0, 0, 0, 0.1, 0.1, 0.2, 0.2], quiet(1, (0, 0.3)), 0)
        words = [w for s in segs for w in s["words"]]
        self.assertTrue(all(w["end"] >= w["start"] for w in words))
        self.assertTrue(all(a["start"] <= b["start"] for a, b in zip(words, words[1:])))


if __name__ == "__main__":
    unittest.main()
