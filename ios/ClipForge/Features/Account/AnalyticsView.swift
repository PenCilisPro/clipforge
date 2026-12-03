import SwiftUI

/// Views and engagement for clips published through ClipForge (the website's
/// Analytics page). YouTube stats come live from the YouTube Data API; other
/// platforms need insights scopes the app doesn't request.
struct AnalyticsView: View {
    @Environment(\.openURL) private var openURL
    @State private var data: PlatformAnalytics?
    @State private var loading = true
    @State private var error: String?

    private let columns = [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                Text("Views and engagement for the clips you've published through ClipForge.")
                    .font(.subheadline).foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 4)
                stats
                if let message = data?.youtubeError ?? error {
                    Label("Couldn't load YouTube stats: \(message)", systemImage: "exclamationmark.triangle")
                        .font(.footnote).foregroundStyle(.red)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .glassCard(tint: .red, padding: 12)
                }
                if let unavailable = data?.unavailablePlatforms, !unavailable.isEmpty {
                    Text("Views for \(unavailable.joined(separator: ", ")) aren't shown. Those platforms need extra insights permissions the app doesn't request.")
                        .font(.caption).foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 4)
                }
                videoList
            }
            .padding(16)
        }
        .glassBackdrop()
        .navigationTitle("Analytics")
        .refreshable { await load() }
        .task { await load() }
    }

    private var stats: some View {
        let totals = data?.totals
        let dash = "–"
        return LazyVGrid(columns: columns, spacing: 12) {
            GlassStat(icon: "eye.fill", label: "Total views", value: totals.map { CountFormat.short($0.views) } ?? dash)
            GlassStat(icon: "heart.fill", label: "Total likes", value: totals.map { CountFormat.short($0.likes) } ?? dash)
            GlassStat(icon: "bubble.left.fill", label: "Comments", value: totals.map { CountFormat.short($0.comments) } ?? dash)
            GlassStat(icon: "video.fill", label: "Posts published", value: totals.map { String(Int($0.published)) } ?? dash)
        }
        .redacted(reason: loading && data == nil ? .placeholder : [])
    }

    private var videoList: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Video performance").font(.headline)
            Text("Published clips sorted by views").font(.caption).foregroundStyle(.secondary)
            if loading && data == nil {
                ProgressView().frame(maxWidth: .infinity).padding(.vertical, 20)
            } else if (data?.videos ?? []).isEmpty {
                Text("No published videos yet. Schedule a post and its views show up here once it's live.")
                    .font(.subheadline).foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 20)
            } else {
                ForEach(data?.videos ?? []) { video in row(video) }
            }
        }
        .glassCard(cornerRadius: 22)
    }

    private func row(_ video: PlatformAnalytics.Video) -> some View {
        Button {
            if let url = URL(string: "https://www.youtube.com/watch?v=\(video.videoId)") { openURL(url) }
        } label: {
            HStack(spacing: 12) {
                AsyncImage(url: video.thumbnail.flatMap { URL(string: $0) }) { image in
                    image.resizable().scaledToFill()
                } placeholder: {
                    Image(systemName: "video").foregroundStyle(.secondary)
                }
                .frame(width: 84, height: 48)
                .background(Color.surfaceHigh)
                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))

                VStack(alignment: .leading, spacing: 3) {
                    Text(video.title).font(.subheadline.weight(.semibold)).lineLimit(1)
                    if let at = video.publishedAt {
                        Text("Published \(at.shortDateTime)").font(.caption2).foregroundStyle(.secondary)
                    }
                    HStack(spacing: 10) {
                        Label(CountFormat.short(video.views), systemImage: "eye")
                        Label(CountFormat.short(video.likes), systemImage: "heart")
                        Label(CountFormat.short(video.comments), systemImage: "bubble.left")
                    }
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func load() async {
        loading = true
        do {
            let response: PlatformAnalytics = try await API.shared.get("/api/analytics/platform")
            data = response
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
        loading = false
    }
}
