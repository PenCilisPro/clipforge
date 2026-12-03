import SwiftUI

// Models for scheduling, connections, analytics, plans and feedback history.
// Keys arrive camelCased (API.decoder converts from snake_case) and decoding
// is lenient, like Models.swift.

enum Platform: String, CaseIterable, Identifiable {
    case youtube, instagram, tiktok, facebook
    var id: String { rawValue }

    var label: String {
        switch self {
        case .youtube: return "YouTube Shorts"
        case .instagram: return "Instagram Reels"
        case .tiktok: return "TikTok"
        case .facebook: return "Facebook Reels"
        }
    }

    var shortLabel: String {
        switch self {
        case .youtube: return "YouTube"
        case .instagram: return "Instagram"
        case .tiktok: return "TikTok"
        case .facebook: return "Facebook"
        }
    }

    var blurb: String {
        switch self {
        case .youtube: return "Upload vertical clips as Shorts on your channels."
        case .instagram: return "Publish Reels to professional/business accounts."
        case .tiktok: return "Post clips directly to your TikTok profiles."
        case .facebook: return "Publish Reels to your Facebook pages."
        }
    }

    /// SF Symbols has no brand logos; these are neutral stand-ins.
    var icon: String {
        switch self {
        case .youtube: return "play.rectangle.fill"
        case .instagram: return "camera.fill"
        case .tiktok: return "music.note"
        case .facebook: return "person.2.fill"
        }
    }

    var tint: Color {
        switch self {
        case .youtube: return Color(red: 1, green: 0.27, blue: 0.27)
        case .instagram: return Color(red: 0.93, green: 0.36, blue: 0.62)
        case .tiktok: return Color(red: 0.35, green: 0.9, blue: 0.9)
        case .facebook: return Color(red: 0.33, green: 0.55, blue: 1)
        }
    }
}

struct SocialConnection: Decodable, Identifiable, Hashable {
    let id: String
    let platform: String
    let platformAccountId: String?
    let platformUsername: String?
    let connectedAt: Date?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        id = c.get("id") ?? UUID().uuidString
        platform = c.get("platform") ?? ""
        platformAccountId = c.get("platformAccountId")
        platformUsername = c.get("platformUsername")
        connectedAt = (c.get("connectedAt") as String?).flatMap(ISODate.parse)
    }

    var handle: String { "@" + (platformUsername ?? platformAccountId ?? "account") }
}

struct ScheduledPost: Decodable, Identifiable, Equatable {
    let id: String
    let clipId: String
    let platform: String
    var captionText: String?
    var scheduledTime: Date
    var status: String
    let externalPostId: String?
    let errorMessage: String?
    let clipTitle: String?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        id = c.get("id") ?? UUID().uuidString
        clipId = c.get("clipId") ?? ""
        platform = c.get("platform") ?? ""
        captionText = c.get("captionText")
        scheduledTime = (c.get("scheduledTimeUtc") as String?).flatMap(ISODate.parse) ?? .distantPast
        status = c.get("status") ?? "scheduled"
        externalPostId = c.get("externalPostId")
        errorMessage = c.get("errorMessage")
        struct ClipRef: Decodable { let title: String? }
        let clip: ClipRef? = c.get("clips")
        clipTitle = clip?.title
    }

    var platformValue: Platform? { Platform(rawValue: platform) }
    var platformLabel: String { platformValue?.shortLabel ?? platform.capitalized }

    var statusTint: Color {
        switch status {
        case "published": return .success
        case "failed": return .red
        case "publishing": return .blue
        case "canceled": return .secondary
        default: return .brand
        }
    }
}

struct PlanRow: Decodable, Identifiable {
    let planKey: String
    let name: String
    let tagline: String
    let monthlyPrice: Double
    let annualPrice: Double
    let creditsLabel: String
    let features: [String]
    let highlighted: Bool
    let icon: String

    var id: String { planKey }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        planKey = c.get("planKey") ?? ""
        name = c.get("name") ?? "Plan"
        tagline = c.get("tagline") ?? ""
        monthlyPrice = c.num("monthlyPrice") ?? 0
        annualPrice = c.num("annualPrice") ?? 0
        creditsLabel = c.get("creditsLabel") ?? ""
        features = c.get("features") ?? []
        highlighted = c.bool("highlighted") ?? false
        icon = c.get("icon") ?? ""
    }

    /// Web icon names (lucide) → SF Symbols.
    var symbol: String {
        switch icon.lowercased() {
        case "crown": return "crown.fill"
        case "rocket": return "airplane"
        case "building", "building2", "briefcase": return "building.2.fill"
        case "star": return "star.fill"
        case "sparkles": return "sparkles"
        default: return "bolt.fill"
        }
    }
}

struct MyUpgradeRequest: Decodable, Identifiable {
    let id: String
    let status: String
    let adminNote: String?
    let reviewedAt: Date?
    let createdAt: Date?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        id = c.get("id") ?? UUID().uuidString
        status = c.get("status") ?? "pending"
        adminNote = c.get("adminNote")
        reviewedAt = (c.get("reviewedAt") as String?).flatMap(ISODate.parse)
        createdAt = (c.get("createdAt") as String?).flatMap(ISODate.parse)
    }
}

struct FeedbackRow: Decodable, Identifiable {
    let id: String
    let message: String
    let category: String
    let rating: Int?
    let adminReply: String?
    let adminRepliedAt: Date?
    let createdAt: Date?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        id = c.get("id") ?? UUID().uuidString
        message = c.get("message") ?? ""
        category = c.get("category") ?? "general"
        rating = c.num("rating").map { Int($0) }
        adminReply = c.get("adminReply")
        adminRepliedAt = (c.get("adminRepliedAt") as String?).flatMap(ISODate.parse)
        createdAt = (c.get("createdAt") as String?).flatMap(ISODate.parse)
    }

    var categoryLabel: String {
        switch category {
        case "bug_report": return "Bug"
        case "feature_request": return "Feature idea"
        case "billing": return "Billing"
        default: return "General"
        }
    }
}

struct PlatformAnalytics: Decodable {
    struct Totals: Decodable {
        let views: Double
        let likes: Double
        let comments: Double
        let published: Double
    }

    struct Video: Decodable, Identifiable {
        let postId: String
        let videoId: String
        let clipTitle: String?
        let title: String
        let thumbnail: String?
        let views: Double
        let likes: Double
        let comments: Double
        let publishedAt: Date?

        var id: String { postId }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: AnyKey.self)
            postId = c.get("postId") ?? UUID().uuidString
            videoId = c.get("videoId") ?? ""
            clipTitle = c.get("clipTitle")
            title = c.get("title") ?? "Untitled"
            thumbnail = c.get("thumbnail")
            views = c.num("views") ?? 0
            likes = c.num("likes") ?? 0
            comments = c.num("comments") ?? 0
            publishedAt = (c.get("publishedAt") as String?).flatMap(ISODate.parse)
        }
    }

    let totals: Totals
    let videos: [Video]
    let unavailablePlatforms: [String]
    let youtubeError: String?
}

enum CountFormat {
    /// 1234 → "1.2K", like the web dashboard.
    static func short(_ n: Double) -> String {
        if n >= 1_000_000 { return String(format: "%.1fM", n / 1_000_000) }
        if n >= 1_000 { return String(format: "%.1fK", n / 1_000) }
        return String(Int(n))
    }
}

extension Date {
    var shortDateTime: String { formatted(date: .abbreviated, time: .shortened) }
}
