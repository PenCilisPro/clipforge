import AVFoundation
import SwiftUI
import UIKit

/// Full-screen vertical pager over finished clips (Shorts / TikTok style).
struct ClipPlayerView: View {
    let clips: [Clip]
    let startClipId: String

    @Environment(\.dismiss) private var dismiss
    @State private var current: String?

    var body: some View {
        ScrollView(.vertical) {
            LazyVStack(spacing: 0) {
                ForEach(clips) { clip in
                    ClipPage(clip: clip, isActive: current == clip.id)
                        .containerRelativeFrame([.horizontal, .vertical])
                        .id(clip.id)
                }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.paging)
        .scrollPosition(id: $current)
        .scrollIndicators(.hidden)
        .ignoresSafeArea()
        .background(.black)
        .overlay(alignment: .topLeading) {
            Button { dismiss() } label: {
                Image(systemName: "xmark")
                    .font(.headline)
                    .foregroundStyle(.white)
                    .frame(width: 36, height: 36)
                    .background(.black.opacity(0.45), in: Circle())
            }
            .accessibilityLabel("Close")
            .padding(16)
        }
        .overlay {
            if clips.isEmpty {
                Text("No finished clips yet.").foregroundStyle(.secondary)
            }
        }
        .onAppear { current = startClipId }
        .statusBarHidden()
    }
}

private struct ClipPage: View {
    let clip: Clip
    let isActive: Bool

    @State private var player: AVQueuePlayer?
    @State private var looper: AVPlayerLooper?
    @State private var paused = false
    @State private var busy: String?
    @State private var share: ShareItem?
    @State private var alert: AlertMessage?
    @State private var copied = false

    var body: some View {
        ZStack {
            Color.black
            if let player {
                PlayerLayerView(player: player)
                    .onTapGesture { togglePause() }
            } else {
                ProgressView().tint(Color.white)
            }
            if paused {
                Image(systemName: "play.fill")
                    .font(.system(size: 30))
                    .foregroundStyle(.white)
                    .frame(width: 72, height: 72)
                    .background(.black.opacity(0.4), in: Circle())
                    .allowsHitTesting(false)
            }
        }
        .overlay(alignment: .bottomTrailing) { rail.padding(.trailing, 12).padding(.bottom, 130) }
        .overlay(alignment: .bottomLeading) { info.padding(.leading, 16).padding(.trailing, 84).padding(.bottom, 40) }
        .task { await prepare() }
        .onChange(of: isActive) { _, active in apply(active: active) }
        .onDisappear { player?.pause() }
        .sheet(item: $share) { item in ShareSheet(items: item.items).presentationDetents([.medium, .large]) }
        .errorAlert($alert)
    }

    private var rail: some View {
        VStack(spacing: 20) {
            RailButton(icon: "square.and.arrow.down", label: "Save", loading: busy == "save") {
                run("save") {
                    try await ClipFiles.saveToPhotos(clipId: clip.id)
                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                    alert = AlertMessage(title: "Saved to Photos", message: "")
                }
            }
            RailButton(icon: "square.and.arrow.up", label: "Share", loading: busy == "share") {
                run("share") {
                    let url = try await ClipFiles.localFile(for: clip.id)
                    share = ShareItem(items: [url])
                }
            }
            RailButton(icon: copied ? "checkmark" : "doc.on.doc", label: "Caption", loading: false) {
                UIPasteboard.general.string = [clip.hookText ?? clip.title, clip.hashtagLine]
                    .compactMap { $0?.nilIfBlank }
                    .joined(separator: "\n\n")
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                copied = true
            }
        }
    }

    private var info: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let score = clip.viralityScore {
                Label("\(Int(score)) virality", systemImage: "flame.fill")
                    .font(.footnote.bold())
                    .labelStyle(BrandIconLabelStyle())
            }
            Text(clip.displayTitle).font(.headline).lineLimit(2)
            if !clip.hashtags.isEmpty {
                Text(clip.hashtagLine).font(.subheadline).opacity(0.85).lineLimit(1)
            }
        }
        .foregroundStyle(.white)
        .shadow(color: .black.opacity(0.6), radius: 6, y: 1)
        .allowsHitTesting(false)
    }

    private func prepare() async {
        guard player == nil else { return }
        do {
            let playback = try await PlaybackCache.shared.playback(for: clip.id)
            guard let url = URL(string: playback.videoUrl) else { return }
            let queue = AVQueuePlayer()
            looper = AVPlayerLooper(player: queue, templateItem: AVPlayerItem(url: url))
            player = queue
            apply(active: isActive)
        } catch {
            alert = AlertMessage("Couldn't load this clip", error)
        }
    }

    private func apply(active: Bool) {
        guard let player else { return }
        if active {
            player.seek(to: .zero)
            player.play()
            paused = false
        } else {
            player.pause()
        }
    }

    private func togglePause() {
        guard let player else { return }
        if player.timeControlStatus == .paused {
            player.play()
            paused = false
        } else {
            player.pause()
            paused = true
        }
    }

    private func run(_ kind: String, _ work: @escaping () async throws -> Void) {
        busy = kind
        Task {
            do { try await work() } catch { alert = AlertMessage(kind == "save" ? "Couldn't save" : "Couldn't share", error) }
            busy = nil
        }
    }
}

private struct BrandIconLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 4) {
            configuration.icon.foregroundStyle(Color.brand)
            configuration.title
        }
    }
}

private struct RailButton: View {
    let icon: String
    let label: String
    let loading: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 4) {
                ZStack {
                    Circle().fill(.black.opacity(0.35))
                    if loading { ProgressView().tint(Color.white) } else {
                        Image(systemName: icon).font(.title3).foregroundStyle(.white)
                    }
                }
                .frame(width: 48, height: 48)
                Text(label).font(.caption.weight(.semibold)).foregroundStyle(.white)
            }
        }
        .disabled(loading)
        .accessibilityLabel(label)
    }
}

/// AVPlayerLayer without AVKit's controls.
struct PlayerLayerView: UIViewRepresentable {
    let player: AVPlayer
    var gravity: AVLayerVideoGravity = .resizeAspect

    final class LayerView: UIView {
        override class var layerClass: AnyClass { AVPlayerLayer.self }
        var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }
    }

    func makeUIView(context: Context) -> LayerView {
        let view = LayerView()
        view.backgroundColor = .black
        view.playerLayer.videoGravity = gravity
        view.playerLayer.player = player
        return view
    }

    func updateUIView(_ view: LayerView, context: Context) {
        view.playerLayer.player = player
        view.playerLayer.videoGravity = gravity
    }
}
