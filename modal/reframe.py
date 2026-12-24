#!/usr/bin/env python3
"""
Speaker framing: decides where the crop window sits in every frame of ONE clip.

Runs next to the renderer in the Modal image. It reads the clip through ffmpeg
(same seek and same scene cuts as the render, so frame N here is frame N
there), finds faces with YuNet, and prints a JSON plan that localRender.js
turns into ffmpeg filters. It never encodes video.

    python3 reframe.py job.json      (plan goes to the file named in job["out"])

Layouts, chosen per span of frames:
    follow  one crop window that keeps the speaker (or a close group) in frame
    split   two people too far apart for one window: one above the other
    fit     whole frame over a blurred backdrop (3+ spread-out people, slides
            and screen recordings, a small webcam in a corner)
    center  the plain middle crop (nobody found)

Model: YuNet (Shiqi Yu, BSD 3-Clause; also MIT in OpenCV Zoo) via OpenCV
(Apache 2.0). Both allow commercial use.
"""

import json
import os
import subprocess
import sys
import time

import cv2
import numpy as np

DETECT_HZ = 8.0  # face detections per second of video
ANALYSIS_WIDTH = 640
MIN_SCORE = 0.72
MIN_SPAN_S = 1.5  # inside one camera shot, a layout lasts at least this long
MIN_TRACK_S = 1.0  # a face seen for less than this is ignored
MIN_STILL_S = 3.0  # slides count as slides once they stay up this long
PAIR_DRIFT = 0.15  # of the frame width: two people who move more than this are not stacked
TINY_FACE = 0.09  # of the frame height: distant people
TRACK_GAP_S = 1.5  # a face may vanish (head turned) this long and stay itself
STILL_RANGE = 0.24  # of the window: movement below this keeps the camera still
DEAD_ZONE = 0.15  # of the window: how far the face drifts before we follow
MOVING = 0.18  # windows per second: faster than this is a real move, not a sway
SMOOTH_S = 0.35  # gaussian sigma of a camera move
HOOK_WINDOW_S = 3.5  # head positions reported for placing the hook caption


# ------------------------------------------------------------------ reading


def read_clip(job, on_frame):
    """Decode the clip at analysis size; calls on_frame(index, bgr)."""
    width = ANALYSIS_WIDTH if job["srcW"] >= job["srcH"] else 360
    height = int(round(width * job["srcH"] / job["srcW"] / 2) * 2)
    source = "[vcut]" if job.get("cutFilter") else "[0:v]"
    graph = (
        (job["cutFilter"] + ";" if job.get("cutFilter") else "")
        + f"{source}fps={job['fps']},scale={width}:{height}:flags=area,setsar=1[out]"
    )
    args = [
        job.get("ffmpeg", "ffmpeg"), "-hide_banner", "-nostdin", "-loglevel", "error",
        "-ss", str(job["seek"]), *job.get("inputFlags", []), "-i", job["input"],
        "-t", str(job["duration"]), "-filter_complex", graph, "-map", "[out]",
        "-f", "rawvideo", "-pix_fmt", "bgr24", "-",
    ]
    proc = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    size = width * height * 3
    index = 0
    try:
        while True:
            buf = proc.stdout.read(size)
            if len(buf) < size:
                break
            on_frame(index, np.frombuffer(buf, np.uint8).reshape(height, width, 3))
            index += 1
    finally:
        proc.stdout.close()
        err = proc.stderr.read().decode("utf-8", "replace")
        code = proc.wait()
    if index == 0:
        raise RuntimeError(f"no frames decoded (ffmpeg exit {code}): {err[-400:]}")
    return index


# ------------------------------------------------------------------ shots


def find_cuts(diffs, fps, known):
    """Frame indices where a new camera shot starts (0 excluded)."""
    n = len(diffs)
    reach = max(4, int(round(fps * 0.4)))
    cuts = set()
    for i in range(1, n):
        around = np.concatenate([diffs[max(1, i - reach):i], diffs[i + 1:i + 1 + reach]])
        base = float(np.median(around)) if len(around) else 0.0
        if diffs[i] > 14.0 and diffs[i] > 3.0 * base + 4.0:
            cuts.add(i)
    for k in known:
        f = int(round(k * fps))
        # The renderer's own scene cuts are known exactly; prefer them over a
        # detection one frame off.
        cuts = {c for c in cuts if abs(c - f) > 2}
        if 0 < f < n:
            cuts.add(f)
    out = []
    for c in sorted(cuts):
        if not out or c - out[-1] >= 3:
            out.append(c)
    return out


# ------------------------------------------------------------------ tracks


class Track:
    def __init__(self, frame, box):
        self.frames = [frame]
        self.boxes = [box]

    def add(self, frame, box):
        self.frames.append(frame)
        self.boxes.append(box)

    def interp(self, frames):
        """cx, cy, w, h at the given frames (ends held)."""
        b = np.array(self.boxes)
        return np.stack([np.interp(frames, self.frames, b[:, k]) for k in range(4)], axis=1)


def build_tracks(samples, start, end, fps, aspect):
    """Link detections inside one shot. Boxes are (cx, cy, w, h) in 0..1."""
    tracks = []
    gap = TRACK_GAP_S * fps
    for frame, boxes in samples:
        if not start <= frame < end:
            continue
        pairs = []
        for ti, t in enumerate(tracks):
            if frame - t.frames[-1] > gap:
                continue
            lx, ly, lw, lh = t.boxes[-1]
            for bi, (cx, cy, w, h) in enumerate(boxes):
                size = max(w, lw)
                dist = np.hypot(cx - lx, (cy - ly) / aspect)
                ratio = h / max(lh, 1e-6)
                if dist < 1.1 * size and 0.5 < ratio < 2.0:
                    pairs.append((dist / size, ti, bi))
        used_t, used_b = set(), set()
        for _, ti, bi in sorted(pairs):
            if ti in used_t or bi in used_b:
                continue
            tracks[ti].add(frame, boxes[bi])
            used_t.add(ti)
            used_b.add(bi)
        for bi, box in enumerate(boxes):
            if bi not in used_b:
                tracks.append(Track(frame, box))
    return tracks


# ------------------------------------------------------------------ layout


def split_spans(tracks, start, end, fps):
    """Cut a shot where people enter or leave; returns [(a, b, [tracks])]."""
    need = min(MIN_TRACK_S * fps, 0.4 * (end - start))
    step = fps / DETECT_HZ
    lasting = [
        t for t in tracks
        if t.frames[-1] - t.frames[0] + step >= need
        # Real faces are found in most samples; flickering textures are not.
        and len(t.frames) * step >= 0.35 * (t.frames[-1] - t.frames[0] + step)
    ]
    if not lasting:
        return [(start, end, [])]
    # A distant group (orchestra, audience, wide panel): faces come and go with
    # every turn of a head, and picking one of them is a guess. Hold one layout
    # that shows everybody for the whole shot.
    if len(lasting) >= 3 and max(np.median(np.array(t.boxes)[:, 3]) for t in lasting) < TINY_FACE:
        return [(start, end, lasting)]
    slack = 0.5 * fps
    ranges = []
    for t in lasting:
        a, b = t.frames[0], t.frames[-1] + step
        ranges.append((start if a - start < slack else int(a), end if end - b < slack else int(b)))
    edges = sorted({start, end, *(r[0] for r in ranges), *(r[1] for r in ranges)})
    spans = []
    for a, b in zip(edges, edges[1:]):
        active = [t for t, r in zip(lasting, ranges) if r[0] <= a and r[1] >= b]
        spans.append([a, b, active])
    # Absorb blips into the longer neighbour.
    while len(spans) > 1:
        i = min(range(len(spans)), key=lambda k: spans[k][1] - spans[k][0])
        if spans[i][1] - spans[i][0] >= MIN_SPAN_S * fps:
            break
        near = [k for k in (i - 1, i + 1) if 0 <= k < len(spans)]
        j = max(near, key=lambda k: (len(spans[k][2]) > 0, spans[k][1] - spans[k][0]))
        spans[j][0] = min(spans[i][0], spans[j][0])
        spans[j][1] = max(spans[i][1], spans[j][1])
        del spans[i]
    out = []
    for a, b, active in spans:
        parts = hand_over(a, b, active, fps) if len(active) == 2 else [(a, b, active)]
        for c, d, who in parts:
            if out and out[-1][2] == who:  # one person throughout: one calm move
                out[-1] = (out[-1][0], d, who)
            else:
                out.append((c, d, who))
    return out


def hand_over(start, end, pair, fps):
    """Two people while the camera swings from one to the other.

    Stacking needs people who stay put, or a pane slides onto the wrong face.
    So show whoever is nearer the middle and cut once when that changes.
    """
    frames = np.arange(start, end)
    cx = [t.interp(frames)[:, 0] for t in pair]
    if max(np.percentile(x, 95) - np.percentile(x, 5) for x in cx) <= PAIR_DRIFT:
        return [(start, end, pair)]
    if np.median(np.abs(cx[0] - cx[1])) < 0.25:  # moving together, side by side
        return [(start, end, pair)]
    second = (np.abs(cx[1] - 0.5) < np.abs(cx[0] - 0.5)).astype(float)
    second = blur(second, 0.3 * fps) > 0.5
    edges = [0, *(np.flatnonzero(np.diff(second.astype(int))) + 1), len(frames)]
    return [(start + int(a), start + int(b), [pair[int(second[a])]]) for a, b in zip(edges, edges[1:])]


def camera_path(target, window, fps):
    """Turn a face position per frame into a calm camera position per frame."""
    target = np.asarray(target, float)
    lo, hi = np.percentile(target, 3), np.percentile(target, 97)
    if hi - lo <= STILL_RANGE * window:
        return np.full(len(target), (lo + hi) / 2)
    smooth = blur(target, 0.2 * fps)
    speed = np.abs(np.gradient(smooth)) * fps / window  # windows per second
    settle = max(1, int(fps * 0.5))
    ahead = max(1, int(fps * 0.8))
    cam = np.empty(len(target))
    at = float(np.median(target[:settle]))
    tracking = bool(speed[:settle].max() > MOVING)
    for i, x in enumerate(smooth):
        # Hold while the speaker sways in place. Once they really move (or the
        # camera pans), stay on them until they settle, then hold again. A crop
        # that chases every sway looks nervous; one that jumps looks broken.
        if tracking:
            at = x
            if speed[i:i + settle].max() < MOVING:
                tracking = False
                at = float(np.median(target[i:i + ahead]))
        elif abs(x - at) > DEAD_ZONE * window:
            tracking = bool(speed[i:i + settle].max() > MOVING)
            at = x if tracking else float(np.median(target[i:i + ahead]))
        cam[i] = at
    return blur(cam, SMOOTH_S * fps)


def blur(values, sigma):
    """Gaussian smoothing that looks both ways, so moves never lag."""
    reach = max(1, int(3 * sigma))
    kernel = np.exp(-0.5 * (np.arange(-reach, reach + 1) / sigma) ** 2)
    return np.convolve(np.pad(values, reach, mode="edge"), kernel / kernel.sum(), mode="valid")


def choose_layout(span, job, still_share, only_corner):
    a, b, tracks = span
    fps = job["fpsValue"]
    aspect = job["srcW"] / job["srcH"]
    canvas = job["canvasW"] / job["canvasH"]
    win_w = min(1.0, canvas / aspect)  # crop window as a share of the source
    win_h = min(1.0, aspect / canvas)
    frames = np.arange(a, b)
    people = [t.interp(frames) for t in tracks]

    if people:
        biggest = max(np.median(p[:, 3]) for p in people)
        people = [p for p in people if np.median(p[:, 3]) >= 0.45 * biggest]
        if len(people) > 1:  # half a head at the edge of the frame
            inside = [p for p in people if 0.03 < np.median(p[:, 0]) < 0.97]
            people = inside or people
    if not people:
        layout = "fit" if still_share > 0.6 and b - a >= MIN_STILL_S * fps else "center"
        return {"from": a, "to": b, "layout": layout}, []

    if (len(people) == 1 and only_corner) or (len(tracks) >= 3 and biggest < TINY_FACE):
        return {"from": a, "to": b, "layout": "fit"}, people

    left = np.min([p[:, 0] - 0.75 * p[:, 2] for p in people], axis=0)
    right = np.max([p[:, 0] + 0.75 * p[:, 2] for p in people], axis=0)
    top = np.min([p[:, 1] - 0.9 * p[:, 3] for p in people], axis=0)
    low = np.max([p[:, 1] + 0.9 * p[:, 3] for p in people], axis=0)
    fits = np.median(right - left) <= win_w and np.median(low - top) <= win_h

    if len(people) == 1 or fits:
        cx = camera_path((left + right) / 2, win_w, fps) if win_w < 1 else np.full(b - a, 0.5)
        # Eyes sit a little above the middle of the window.
        cy = camera_path((top + low) / 2 + 0.08 * win_h, win_h, fps) if win_h < 1 else np.full(b - a, 0.5)
        cx = np.clip(cx, win_w / 2, 1 - win_w / 2)
        cy = np.clip(cy, win_h / 2, 1 - win_h / 2)
        return {"from": a, "to": b, "layout": "follow", "_cx": cx, "_cy": cy}, people

    if len(people) == 2 and canvas < 1 and win_w < 1:
        people = sorted(people, key=lambda p: np.median(p[:, 0]))
        mids = [np.median(p, axis=0) for p in people]
        pane = job["canvasW"] / (job["canvasH"] / 2)  # each pane is half the height
        tall = max(m[3] for m in mids)
        gap = abs(mids[1][0] - mids[0][0]) - 0.65 * max(m[2] for m in mids)
        h = min(1.0, max(0.5, 3.0 * tall))
        # Never show the other person's face a second time.
        h = min(h, max(0.34, 2 * gap * aspect / pane), aspect / pane)
        w = h * pane / aspect
        panes = []
        for m in mids:
            x = float(np.clip(m[0] - w / 2, 0, 1 - w))
            y = float(np.clip(m[1] - 0.46 * h, 0, 1 - h))
            panes.append({"x": x, "y": y, "w": float(w), "h": float(h)})
        return {"from": a, "to": b, "layout": "split", "panes": panes}, people

    return {"from": a, "to": b, "layout": "fit"}, people


def heads_on_canvas(shot, people, job, fps):
    """Where faces land on the finished frame, 0..1, for the opening seconds."""
    out = []
    aspect = job["srcW"] / job["srcH"]
    canvas = job["canvasW"] / job["canvasH"]
    win_w, win_h = min(1.0, canvas / aspect), min(1.0, aspect / canvas)
    last = min(shot["to"], int(HOOK_WINDOW_S * fps))
    for f in range(shot["from"], last, max(1, int(fps / 2))):
        i = f - shot["from"]
        for k, p in enumerate(people):
            cx, cy, w, h = p[i]
            if shot["layout"] == "follow":
                x0, y0 = shot["_cx"][i] - win_w / 2, shot["_cy"][i] - win_h / 2
                box = [(cx - x0) / win_w, (cy - y0) / win_h, w / win_w, h / win_h]
            elif shot["layout"] == "split":
                pane = shot["panes"][k]
                box = [(cx - pane["x"]) / pane["w"], ((cy - pane["y"]) / pane["h"] + k) / 2,
                       w / pane["w"], h / pane["h"] / 2]
            else:
                share = min(1.0, canvas / aspect)
                box = [cx, 0.5 + (cy - 0.5) * share, w, h * share]
            out.append([round(float(v), 3) for v in box])
    return out


# ------------------------------------------------------------------ main


def make_plan(job):
    t0 = time.time()
    fps = job["fpsValue"]
    aspect = job["srcW"] / job["srcH"]
    every = max(1, int(round(fps / DETECT_HZ)))
    cv2.setNumThreads(int(job.get("threads", 4)))

    diffs, changed, samples = [], [], []
    state = {"prev": None, "net": None, "last": None}

    def on_frame(i, img):
        small = cv2.resize(img, (64, 36), interpolation=cv2.INTER_AREA).astype(np.int16)
        delta = np.abs(small - state["prev"]) if state["prev"] is not None else np.zeros_like(small)
        state["prev"] = small
        diffs.append(float(delta.mean()))
        if i % every:
            return
        # Share of the picture that moved since the last sample: near zero on
        # slides and screen recordings.
        last = state["last"]
        changed.append((i, float((np.abs(small - last).max(axis=2) > 6).mean()) if last is not None else 0.0))
        state["last"] = small
        h, w = img.shape[:2]
        if state["net"] is None:
            state["net"] = cv2.FaceDetectorYN.create(job["model"], "", (w, h), MIN_SCORE, 0.3, 200)
        _, found = state["net"].detect(img)
        boxes = []
        for r in found if found is not None else []:
            x, y, bw, bh = (float(v) for v in r[:4])
            if bh / h < 0.03:
                continue
            boxes.append(((x + bw / 2) / w, (y + bh / 2) / h, bw / w, bh / h))
        samples.append((i, boxes))

    total = read_clip(job, on_frame)
    cuts = find_cuts(np.array(diffs), fps, job.get("cutTimes", []))
    bounds = [0, *cuts, total]

    spans, everyone = [], []
    for start, end in zip(bounds, bounds[1:]):
        tracks = build_tracks(samples, start, end, fps, aspect)
        parts = split_spans(tracks, start, end, fps)
        spans.extend(parts)
        everyone.extend((b - a, t) for a, b, ts in parts for t in ts)

    # A webcam box in the corner of a game or screen recording: always the same
    # small face in the same corner. Following it would crop the content away.
    def cornered(t):
        cx, cy, _, h = np.median(np.array(t.boxes), axis=0)
        return h < 0.22 and (cx < 0.17 or cx > 0.83) and (cy < 0.27 or cy > 0.73)

    only_corner = bool(everyone) and sum(n for n, t in everyone if cornered(t)) > 0.9 * sum(n for n, _ in everyone)

    shots, heads = [], []
    for span in spans:
        moved = [c for i, c in changed if span[0] < i < span[1]]
        still = float(np.mean([c < 0.02 for c in moved])) if moved else 0.0
        shot, people = choose_layout(span, job, still, only_corner)
        if shot["from"] < HOOK_WINDOW_S * fps:
            heads.extend(heads_on_canvas(shot, people, job, fps))
        if shot["layout"] == "follow":
            # Positions only where the camera actually moved.
            path, last = [], None
            for k, (x, y) in enumerate(zip(shot.pop("_cx"), shot.pop("_cy"))):
                key = (round(float(x), 5), round(float(y), 5))
                if key != last:
                    path.append([shot["from"] + k, *key])
                    last = key
            shot["path"] = path
        prev = shots[-1] if shots else None
        if prev and prev["layout"] == shot["layout"] and shot["layout"] in ("fit", "center"):
            prev["to"] = shot["to"]
        else:
            shots.append(shot)

    return {
        "version": 1,
        "frames": total,
        "shots": shots,
        "heads": heads,
        "cuts": len(cuts),
        "seconds": round(time.time() - t0, 2),
    }


def main():
    with open(sys.argv[1], encoding="utf-8") as handle:
        job = json.load(handle)
    job.setdefault("model", os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                         "models", "face_detection_yunet_2023mar.onnx"))
    plan = make_plan(job)
    with open(job["out"], "w", encoding="utf-8") as handle:
        json.dump(plan, handle, separators=(",", ":"))


if __name__ == "__main__":
    main()
