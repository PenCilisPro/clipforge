"""python3 -m unittest modal/test_reframe.py   (needs opencv-python-headless)"""

import os
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import reframe  # noqa: E402

FPS, WINDOW = 25.0, 0.316
JOB = {"srcW": 1920, "srcH": 1080, "canvasW": 1080, "canvasH": 1920, "fpsValue": FPS}


def person(cx, frames, h=0.3):
    t = reframe.Track(0, (cx, 0.35, h * 0.45, h))
    for f in range(3, frames, 3):
        t.add(f, (cx, 0.35, h * 0.45, h))
    return t


class Camera(unittest.TestCase):
    def test_holds_still_while_the_speaker_sways(self):
        sway = 0.5 + 0.03 * np.sin(np.arange(250) / 9)
        self.assertEqual(np.ptp(reframe.camera_path(sway, WINDOW, FPS)), 0)

    def test_follows_a_walk_without_jumps(self):
        walk = np.concatenate([np.full(75, 0.25), np.linspace(0.25, 0.75, 100), np.full(75, 0.75)])
        cam = reframe.camera_path(walk, WINDOW, FPS)
        self.assertLess(np.abs(cam - walk).max(), WINDOW * 0.25)
        self.assertLess(np.abs(np.diff(cam)).max(), 0.02)
        self.assertAlmostEqual(cam[-1], 0.75, places=2)


class Layout(unittest.TestCase):
    def pick(self, *tracks, still=0.0):
        return reframe.choose_layout((0, 100, list(tracks)), JOB, still, False)[0]

    def test_one_person_is_centered(self):
        shot = self.pick(person(0.7, 100))
        self.assertEqual(shot["layout"], "follow")
        self.assertAlmostEqual(shot["_cx"][50], 0.7, places=3)

    def test_two_people_far_apart_stack_without_repeating_a_face(self):
        shot = self.pick(person(0.2, 100), person(0.8, 100))
        self.assertEqual(shot["layout"], "split")
        left, right = shot["panes"]
        self.assertLess(left["x"] + left["w"], 0.8 - 0.05)
        self.assertGreater(right["x"], 0.2 + 0.05)

    def test_two_people_close_together_share_one_window(self):
        self.assertEqual(self.pick(person(0.45, 100, 0.15), person(0.55, 100, 0.15))["layout"], "follow")

    def test_a_wide_group_shows_everybody(self):
        self.assertEqual(self.pick(*(person(x, 100) for x in (0.15, 0.5, 0.85)))["layout"], "fit")

    def test_camera_swinging_between_two_people_cuts_once(self):
        a, b = reframe.Track(0, (0.5, 0.35, 0.13, 0.3)), reframe.Track(0, (0.05, 0.35, 0.13, 0.3))
        for f in range(3, 60, 3):
            a.add(f, (0.5 + f * 0.0075, 0.35, 0.13, 0.3))
            b.add(f, (0.05 + f * 0.0075, 0.35, 0.13, 0.3))
        spans = reframe.hand_over(0, 60, [a, b], FPS)
        self.assertEqual([s[2] for s in spans], [[a], [b]])
        self.assertEqual((spans[0][0], spans[0][1], spans[1][1]), (0, spans[1][0], 60))

    def test_nobody(self):
        self.assertEqual(self.pick()["layout"], "center")
        self.assertEqual(self.pick(still=0.9)["layout"], "fit")


if __name__ == "__main__":
    unittest.main()
