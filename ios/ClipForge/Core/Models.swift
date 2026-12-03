import Foundation

// Decoding is deliberately lenient. Firestore documents written by older
// versions of the web app can hold a number as a string, or omit a field
// entirely. A single odd field must not make a whole project fail to load,
// so optional fields go through `container.get` / `container.num`, which
// return nil instead of throwing.

struct AnyKey: CodingKey {
    var stringValue: String
    var intValue: Int? { nil }
    init(_ string: String) { stringValue = string }
    init?(stringValue: String) { self.stringValue = stringValue }
    init?(intValue: Int) { return nil }
}

extension KeyedDecodingContainer where Key == AnyKey {
    func get<T: Decodable>(_ key: String) -> T? {
        (try? decodeIfPresent(T.self, forKey: AnyKey(key))) ?? nil
    }

    func num(_ key: String) -> Double? {
        if let d: Double = get(key) { return d }
        if let s: String = get(key) { return Double(s) }
        return nil
    }

    func bool(_ key: String) -> Bool? {
        if let b: Bool = get(key) { return b }
        if let n = num(key) { return n != 0 }
        return nil
    }
}

// MARK: - Account

struct Profile: Decodable {
    let id: String
    let email: String?
    let displayName: String?
    let avatarUrl: String?
    let plan: String
    let creditsRemaining: Double
    let isAdmin: Bool

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        id = c.get("id") ?? ""
        email = c.get("email")
        displayName = c.get("displayName")
        avatarUrl = c.get("avatarUrl")
        plan = c.get("plan") ?? "free"
        creditsRemaining = c.num("creditsRemaining") ?? 0
        isAdmin = c.bool("isAdmin") ?? false
    }

    var planLabel: String {
        switch plan {
        case "pro": return "Pro"
        case "business": return "Business"
        default: return "Free"
        }
    }
}

// MARK: - Projects

struct ProjectCover: Decodable {
    let clipId: String
    let thumbnailUrl: String
    let score: Double?
}

/// A row from GET /api/projects (clips are only counted there).
struct ProjectSummary: Decodable, Identifiable {
    let id: String
    let title: String?
    let sourceUrl: String?
    let sourceType: String
    let durationSeconds: Double?
    let status: String
    let errorMessage: String?
    let createdAt: Date?
    let projectMode: String
    let cover: ProjectCover?
    let clipCount: Int

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        id = c.get("id") ?? UUID().uuidString
        title = c.get("title")
        sourceUrl = c.get("sourceUrl")
        sourceType = c.get("sourceType") ?? "upload"
        durationSeconds = c.num("durationSeconds")
        status = c.get("status") ?? "pending"
        errorMessage = c.get("errorMessage")
        createdAt = (c.get("createdAt") as String?).flatMap(ISODate.parse)
        projectMode = c.get("projectMode") ?? "clips"
        cover = c.get("cover")
        let counts: [CountRow]? = c.get("clips")
        clipCount = Int(counts?.first?.count ?? 0)
    }

    private struct CountRow: Decodable { let count: Double }

    var displayTitle: String { title?.nilIfBlank ?? sourceUrl ?? "Untitled video" }
    var isBusy: Bool { status == "pending" || status == "processing" }
}

struct Job: Decodable, Identifiable {
    let id: String
    let jobType: String
    let status: String
    let errorMessage: String?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        id = c.get("id") ?? UUID().uuidString
        jobType = c.get("jobType") ?? ""
        status = c.get("status") ?? ""
        errorMessage = c.get("errorMessage")
    }
}

/// GET /api/projects/:id, with full clip and job rows.
struct ProjectDetail: Decodable, Identifiable {
    let id: String
    let title: String?
    let sourceUrl: String?
    let sourceType: String
    let durationSeconds: Double?
    let status: String
    let errorMessage: String?
    let createdAt: Date?
    let projectMode: String
    let musicTitle: String?
    let musicArtist: String?
    let musicMood: String?
    let clips: [Clip]
    let jobs: [Job]

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        id = c.get("id") ?? ""
        title = c.get("title")
        sourceUrl = c.get("sourceUrl")
        sourceType = c.get("sourceType") ?? "upload"
        durationSeconds = c.num("durationSeconds")
        status = c.get("status") ?? "pending"
        errorMessage = c.get("errorMessage")
        createdAt = (c.get("createdAt") as String?).flatMap(ISODate.parse)
        projectMode = c.get("projectMode") ?? "clips"
        musicTitle = c.get("musicTitle")
        musicArtist = c.get("musicArtist")
        musicMood = c.get("musicMood")
        clips = c.get("clips") ?? []
        jobs = c.get("jobs") ?? []
    }

    var displayTitle: String { title?.nilIfBlank ?? sourceUrl ?? "Untitled video" }
    var isBusy: Bool { status == "pending" || status == "processing" }
    var sortedClips: [Clip] { clips.sorted { ($0.viralityScore ?? -1) > ($1.viralityScore ?? -1) } }
}

// MARK: - Clips

struct TextOverlay: Codable, Identifiable, Equatable {
    var id: String = UUID().uuidString
    var text: String = "Your text"
    var font: String? = "anton"
    var x: Double = 50
    var y: Double = 30
    var size: Double = 60
    var width: Double = 90
    var color: String = "#FFFFFF"
    var bold: Bool = true
    var bg: Bool = false
    var start: Double? = nil
    var end: Double? = nil

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        id = c.get("id") ?? UUID().uuidString
        text = c.get("text") ?? ""
        font = c.get("font")
        x = c.num("x") ?? 50
        y = c.num("y") ?? 50
        size = c.num("size") ?? 60
        width = c.num("width") ?? 90
        color = c.get("color") ?? "#FFFFFF"
        bold = c.bool("bold") ?? true
        bg = c.bool("bg") ?? false
        start = c.num("start")
        end = c.num("end")
    }

    var json: [String: Any] {
        var d: [String: Any] = [
            "id": id, "text": text, "x": x, "y": y, "size": size, "width": width,
            "color": color, "bold": bold, "bg": bg,
        ]
        if let font { d["font"] = font }
        if let start, let end { d["start"] = start; d["end"] = end }
        return d
    }
}

struct BrollSegment: Codable, Identifiable, Equatable {
    var start: Double
    var end: Double
    var src: String
    var id: String { "\(start)-\(src)" }

    var json: [String: Any] { ["start": start, "end": end, "src": src] }
}

struct Clip: Decodable, Identifiable, Equatable {
    let id: String
    let projectId: String
    var title: String?
    var hookText: String?
    var startTime: Double
    var endTime: Double
    var viralityScore: Double?
    var reason: String?
    var hashtags: [String]
    var status: String
    var errorMessage: String?
    var storagePath: String?
    var srtOverride: String?

    // Caption look
    var captionStyle: String
    var captionFont: String
    var captionColor: String
    var captionAnim: String
    var captionStroke: Bool
    var captionStrokeColor: String
    var captionStrokeSize: Double
    var captionShadow: Bool
    var captionShadowColor: String
    var captionShadowSize: Double
    var captionPosition: String
    var captionSize: Double
    var captionWords: Double
    var captionWidth: Double
    var captionLetterSpacing: Double
    var captionX: Double?
    var captionY: Double?

    // Layout and adjust
    var outputAspect: String
    var videoFit: String
    var videoBackgroundBlur: Bool
    var videoScale: Double
    var videoX: Double
    var videoY: Double
    var videoVolume: Double
    var videoRotate: Double
    var videoFlip: String
    var videoBrightness: Double
    var videoContrast: Double
    var videoSaturation: Double

    var textOverlays: [TextOverlay]
    /// nil = AI-planned at render, [] = explicitly off.
    var brollJson: [BrollSegment]?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        id = c.get("id") ?? UUID().uuidString
        projectId = c.get("projectId") ?? ""
        title = c.get("title")
        hookText = c.get("hookText")
        startTime = c.num("startTime") ?? 0
        endTime = c.num("endTime") ?? 0
        viralityScore = c.num("viralityScore")
        reason = c.get("reason")
        hashtags = c.get("hashtags") ?? []
        status = c.get("status") ?? "queued"
        errorMessage = c.get("errorMessage")
        storagePath = c.get("storagePath")
        srtOverride = c.get("srtOverride")

        captionStyle = c.get("captionStyle") ?? "classic"
        captionFont = c.get("captionFont") ?? "anton"
        captionColor = c.get("captionColor") ?? "#FFFFFF"
        captionAnim = c.get("captionAnim") ?? "none"
        captionStroke = c.bool("captionStroke") ?? true
        captionStrokeColor = c.get("captionStrokeColor") ?? "#000000"
        captionStrokeSize = c.num("captionStrokeSize") ?? 3
        captionShadow = c.bool("captionShadow") ?? false
        captionShadowColor = c.get("captionShadowColor") ?? "#000000"
        captionShadowSize = c.num("captionShadowSize") ?? 3
        captionPosition = c.get("captionPosition") ?? "bottom"
        captionSize = c.num("captionSize") ?? 0
        captionWords = c.num("captionWords") ?? 0
        captionWidth = c.num("captionWidth") ?? 90
        captionLetterSpacing = c.num("captionLetterSpacing") ?? 0
        captionX = c.num("captionX")
        captionY = c.num("captionY")

        outputAspect = c.get("outputAspect") ?? "9:16"
        videoFit = c.get("videoFit") ?? "cover"
        videoBackgroundBlur = c.bool("videoBackgroundBlur") ?? true
        videoScale = c.num("videoScale") ?? 100
        videoX = c.num("videoX") ?? 0
        videoY = c.num("videoY") ?? 0
        videoVolume = c.num("videoVolume") ?? 1
        videoRotate = c.num("videoRotate") ?? 0
        videoFlip = c.get("videoFlip") ?? "none"
        videoBrightness = c.num("videoBrightness") ?? 0
        videoContrast = c.num("videoContrast") ?? 0
        videoSaturation = c.num("videoSaturation") ?? 0

        textOverlays = c.get("textOverlays") ?? []
        brollJson = c.get("brollJson")
    }

    var duration: Double { max(0, endTime - startTime) }
    var displayTitle: String { title?.nilIfBlank ?? hookText?.nilIfBlank ?? "Untitled clip" }
    var isReady: Bool { status == "ready" }
    var isBusy: Bool { status == "queued" || status == "rendering" }
    var hashtagLine: String {
        hashtags.map { $0.hasPrefix("#") ? $0 : "#\($0)" }.joined(separator: " ")
    }
}

struct Playback: Decodable {
    let videoUrl: String
    let srtUrl: String?
    let thumbnailUrl: String?
    let isFinalRender: Bool?
}

struct SourcePlayback: Decodable {
    let videoUrl: String?
    let split: Bool?
    let duration: Double?
}

// MARK: - Editor extras

struct StockClip: Decodable, Identifiable {
    let url: String
    let poster: String?
    let provider: String?
    let duration: Double?
    var id: String { url }
}

struct MusicTrack: Decodable, Identifiable {
    let id: String
    let name: String
    let artist: String
    let audio: String
    let duration: Double?
    let image: String?
}

// MARK: - Helpers

enum ISODate {
    private static let withFraction: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    private static let plain = ISO8601DateFormatter()

    static func parse(_ s: String) -> Date? {
        if let d = withFraction.date(from: s) ?? plain.date(from: s) { return d }
        // Postgres sends microseconds ("…:00.123456+00:00"); the formatter
        // only reliably takes milliseconds, so trim to 3 digits and retry.
        guard let dot = s.firstIndex(of: ".") else { return nil }
        let digits = s[s.index(after: dot)...].prefix(while: \.isNumber)
        guard digits.count > 3 else { return nil }
        let trimmed: String = String(s[..<dot]) + "." + String(digits.prefix(3)) + String(s[digits.endIndex...])
        return withFraction.date(from: trimmed)
    }
}

extension String {
    var nilIfBlank: String? {
        trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : self
    }
}

enum Format {
    static func duration(_ seconds: Double?) -> String {
        guard let seconds, seconds.isFinite, seconds >= 0 else { return "" }
        let s = Int(seconds.rounded())
        let h = s / 3600, m = (s % 3600) / 60, sec = s % 60
        return h > 0
            ? String(format: "%d:%02d:%02d", h, m, sec)
            : String(format: "%d:%02d", m, sec)
    }

    /// "1:02.3"
    static func tenths(_ seconds: Double) -> String {
        let tenth: Int = Int((seconds * 10).rounded(.down)) % 10
        return duration(seconds.rounded(.down)) + "." + String(tenth)
    }

    static func ago(_ date: Date?) -> String {
        guard let date else { return "" }
        let f = RelativeDateTimeFormatter()
        f.unitsStyle = .short
        return f.localizedString(for: date, relativeTo: Date())
    }
}
