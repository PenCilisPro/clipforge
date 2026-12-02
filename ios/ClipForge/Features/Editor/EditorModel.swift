import Foundation

/// Option lists. Keys must match the backend's zod enums in
/// backend/src/routes/clips.js, or /edit rejects the whole request.
enum EditorOptions {
    static let captionStyles: [(key: String, label: String)] = [
        ("classic", "Classic"), ("karaoke", "Karaoke"), ("bold-pop", "Bold Pop"), ("neon", "Neon"),
        ("meme", "Meme"), ("green-screen", "Green"), ("highlighter", "Highlighter"), ("ocean", "Ocean"),
        ("bubblegum", "Bubblegum"), ("royal", "Royal"), ("minimal-mono", "Minimal"),
    ]

    static let fonts: [String] = [
        "anton", "bebas-neue", "archivo-black", "poppins", "bangers", "luckiest-guy",
        "titan-one", "russo-one", "righteous", "permanent-marker", "lato", "bungee",
        "alfa-slab-one", "black-ops-one", "pacifico", "lobster", "kanit", "prompt", "mitr",
        "lilita-one", "chewy", "staatliches", "rubik-mono-one", "passion-one", "dela-gothic-one",
        "sigmar-one", "abril-fatface", "shrikhand", "press-start-2p", "monoton", "caveat-brush",
        "special-elite",
    ]

    static let animations: [(key: String, label: String)] = [
        ("none", "None"), ("pop", "Pop"), ("bounce", "Bounce"), ("shake", "Shake"),
        ("fade", "Fade"), ("typewriter", "Typewriter"), ("slideUp", "Slide Up"),
    ]

    static let musicMoods = ["upbeat", "chill", "dramatic", "corporate", "energetic", "happy", "epic", "background"]

    static func fontLabel(_ key: String) -> String {
        key.split(separator: "-").map { $0.prefix(1).uppercased() + $0.dropFirst() }.joined(separator: " ")
    }

    static func isHex(_ s: String) -> Bool {
        s.range(of: "^#[0-9a-fA-F]{6}$", options: .regularExpression) != nil
    }
}

// MARK: - SRT

struct Cue: Identifiable, Equatable {
    var id = UUID()
    var start: Double   // seconds from the clip's start
    var end: Double
    var text: String
}

enum SRT {
    static func parse(_ text: String) -> [Cue] {
        let blocks = text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n\n")
        return blocks.compactMap { block in
            let lines = block.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
            guard let timeIndex = lines.firstIndex(where: { $0.contains("-->") }) else { return nil }
            let parts = lines[timeIndex].components(separatedBy: "-->")
            guard parts.count == 2,
                  let start = seconds(parts[0]), let end = seconds(parts[1]) else { return nil }
            let body = lines[(timeIndex + 1)...].joined(separator: "\n").trimmed
            guard !body.isEmpty else { return nil }
            return Cue(start: start, end: end, text: body)
        }
    }

    static func serialize(_ cues: [Cue]) -> String {
        cues.enumerated().map { index, cue in
            "\(index + 1)\n\(stamp(cue.start)) --> \(stamp(cue.end))\n\(cue.text.trimmed)"
        }.joined(separator: "\n\n") + "\n"
    }

    /// "00:01:02,345" → 62.345
    private static func seconds(_ raw: String) -> Double? {
        let s = raw.trimmed.replacingOccurrences(of: ",", with: ".")
        let parts = s.split(separator: ":").compactMap { Double($0) }
        guard parts.count == 3 else { return nil }
        return parts[0] * 3600 + parts[1] * 60 + parts[2]
    }

    private static func stamp(_ t: Double) -> String {
        let ms = Int((max(0, t) * 1000).rounded())
        return String(format: "%02d:%02d:%02d,%03d", ms / 3_600_000, (ms / 60_000) % 60, (ms / 1000) % 60, ms % 1000)
    }

    /// Cut cues at `boundary` (clip-relative) for a split: part 2 is re-based to 0.
    static func split(_ cues: [Cue], at boundary: Double) -> (part1: [Cue], part2: [Cue]) {
        var a: [Cue] = [], b: [Cue] = []
        for cue in cues {
            if cue.end <= boundary {
                a.append(cue)
            } else if cue.start >= boundary {
                b.append(Cue(start: cue.start - boundary, end: cue.end - boundary, text: cue.text))
            } else {
                if boundary - cue.start >= 0.3 { a.append(Cue(start: cue.start, end: boundary, text: cue.text)) }
                if cue.end - boundary >= 0.3 { b.append(Cue(start: 0, end: cue.end - boundary, text: cue.text)) }
            }
        }
        return (a, b)
    }
}

// MARK: - Request body

extension Clip {
    /// Body for POST /api/clips/:id/edit. Values are rounded and clamped to
    /// what the backend's schema accepts (several fields must be integers).
    func editBody(original: Clip, cues: [Cue]?, sourceDuration: Double?) -> [String: Any] {
        func int(_ v: Double, _ lo: Double, _ hi: Double) -> Int { Int(min(hi, max(lo, v)).rounded()) }
        func num(_ v: Double, _ lo: Double, _ hi: Double) -> Double { (min(hi, max(lo, v)) * 100).rounded() / 100 }

        var body: [String: Any] = [
            "caption_font": captionFont,
            "caption_anim": captionAnim,
            "caption_position": captionPosition,
            "caption_stroke": captionStroke,
            "caption_stroke_size": int(captionStrokeSize, 1, 10),
            "caption_shadow": captionShadow,
            "caption_shadow_size": int(captionShadowSize, 1, 10),
            "caption_size": int(captionSize, 0, 200),
            "caption_words": int(captionWords, 0, 12),
            "caption_width": int(captionWidth, 20, 100),
            "caption_letter_spacing": int(captionLetterSpacing, -10, 100),
            "output_aspect": outputAspect,
            "video_fit": videoFit,
            "video_background_blur": videoBackgroundBlur,
            "video_scale": num(videoScale, 50, 300),
            "video_x": num(videoX, -50, 50),
            "video_y": num(videoY, -50, 50),
            "video_volume": num(videoVolume, 0, 2),
            "video_rotate": [0, 90, 180, 270].contains(Int(videoRotate)) ? Int(videoRotate) : 0,
            "video_flip": videoFlip,
            "video_brightness": int(videoBrightness, -50, 50),
            "video_contrast": int(videoContrast, -50, 50),
            "video_saturation": int(videoSaturation, -100, 100),
            "text_overlays": textOverlays.prefix(10).map(\.json),
        ]
        if EditorOptions.captionStyles.contains(where: { $0.key == captionStyle }) {
            body["caption_style"] = captionStyle
        }
        for (key, value) in [("caption_color", captionColor), ("caption_stroke_color", captionStrokeColor),
                             ("caption_shadow_color", captionShadowColor)] where EditorOptions.isHex(value) {
            body[key] = value
        }
        if let x = captionX, let y = captionY {
            body["caption_x"] = num(x, 0, 100)
            body["caption_y"] = num(y, 0, 100)
        }
        if title != original.title, let title = title?.trimmed {
            body["title"] = String(title.prefix(200))
        }
        if startTime != original.startTime || endTime != original.endTime {
            body["start_time"] = num(startTime, 0, sourceDuration ?? 43_200)
            body["end_time"] = num(endTime, 3, sourceDuration ?? 43_200)
        }
        // Only send captions the user edited. If the trim changed and the
        // captions didn't, the backend clears the override and regenerates
        // captions for the new window.
        if let cues {
            let window = endTime - startTime
            let inWindow = cues.filter { $0.end > 0.05 && $0.start < window - 0.05 }
            body["srt_content"] = inWindow.isEmpty ? "" : SRT.serialize(inWindow)
        }
        return body
    }
}
