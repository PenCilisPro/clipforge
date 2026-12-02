import UIKit
import CoreTransferable
import FirebaseAuth
import Photos
import SwiftUI
import UniformTypeIdentifiers

/// A video picked with PhotosPicker, copied into our temp directory so it
/// can be streamed to R2 from disk.
struct PickedMovie: Transferable {
    let url: URL

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(contentType: .movie) { movie in
            SentTransferredFile(movie.url)
        } importing: { received in
            let dest = FileManager.default.temporaryDirectory
                .appendingPathComponent("\(UUID().uuidString)-\(received.file.lastPathComponent)")
            try? FileManager.default.removeItem(at: dest)
            try FileManager.default.copyItem(at: received.file, to: dest)
            return PickedMovie(url: dest)
        }
    }

    var fileSize: Int64 {
        (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? Int64) ?? 0
    }
}

struct ProjectOptions {
    var title = ""
    var mode = "clips"              // "clips" | "transcript"
    var clipLength = "ai_optimized" // ai_optimized | 10-14 | 15-30 | 31-45 | 60+
    var clipCountTier = "1-5"       // 1-5 | 6-10 | 11-15 (above 1-5 needs Pro)
    var styles: [String] = []       // up to 4 moment styles
    var brollEnabled = true

    var body: [String: Any] {
        [
            "rights_confirmed": true,
            "mode": mode,
            "clip_length_pref": clipLength,
            "clip_count_tier": clipCountTier,
            "style_prefs": styles,
            "broll_enabled": brollEnabled,
        ]
    }
}

enum ProjectCreator {
    static let maxUploadBytes: Int64 = 1024 * 1024 * 1024

    private struct Created: Decodable {
        struct Inner: Decodable { let id: String }
        let project: Inner
    }

    static func create(url: String, options: ProjectOptions) async throws -> String {
        var body = options.body
        body["source_type"] = "url"
        body["source_url"] = url.trimmed
        if let title = options.title.nilIfBlank { body["title"] = title }
        let created: Created = try await API.shared.send("/api/projects", body: body)
        return created.project.id
    }

    /// The website splits big files into 64 MB parts because a browser can't
    /// stream a 1 GB file. Native can: one presigned PUT streamed from disk
    /// (R2 accepts up to 5 GB per PUT), so memory stays flat.
    static func create(
        movie: PickedMovie,
        options: ProjectOptions,
        progress: @escaping (Double) -> Void
    ) async throws -> String {
        guard let uid = Auth.auth().currentUser?.uid else { throw APIError.notSignedIn }
        let size = movie.fileSize
        if size > maxUploadBytes {
            throw UploadError.tooLarge(size)
        }

        let name = movie.url.lastPathComponent
            .replacingOccurrences(of: "[^a-zA-Z0-9._-]+", with: "_", options: .regularExpression)
        let path = "\(uid)/\(Int(Date().timeIntervalSince1970 * 1000))-\(String(name.suffix(80)))"

        struct Presign: Decodable { let url: String }
        // The bucket only accepts video/mp4 here; the worker probes the real
        // container with ffmpeg, so .mov from the camera roll is fine.
        let presign: Presign = try await API.shared.send(
            "/api/uploads/presign",
            body: ["bucket": "source-videos", "path": path, "contentType": "video/mp4"]
        )
        guard let putURL = URL(string: presign.url) else { throw APIError.badResponse }

        var request = URLRequest(url: putURL)
        request.httpMethod = "PUT"
        request.setValue("video/mp4", forHTTPHeaderField: "Content-Type")
        let delegate = UploadProgressDelegate(onProgress: progress)
        let (_, response) = try await URLSession.shared.upload(for: request, fromFile: movie.url, delegate: delegate)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else { throw UploadError.failed(status) }
        progress(1)
        try? FileManager.default.removeItem(at: movie.url)

        var body = options.body
        body["source_type"] = "upload"
        body["storage_path"] = path
        body["title"] = options.title.nilIfBlank ?? movie.url.deletingPathExtension().lastPathComponent
        let created: Created = try await API.shared.send("/api/projects", body: body)
        return created.project.id
    }
}

enum UploadError: LocalizedError {
    case tooLarge(Int64)
    case failed(Int)

    var errorDescription: String? {
        switch self {
        case .tooLarge(let size):
            let gb = Double(size) / 1_073_741_824
            return String(format: "This video is %.2f GB. The limit is 1 GB, so trim it or export it smaller.", gb)
        case .failed(let status):
            return "Upload failed (\(status)). Try again."
        }
    }
}

final class UploadProgressDelegate: NSObject, URLSessionTaskDelegate {
    private let onProgress: (Double) -> Void
    init(onProgress: @escaping (Double) -> Void) { self.onProgress = onProgress }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        didSendBodyData bytesSent: Int64,
        totalBytesSent: Int64,
        totalBytesExpectedToSend: Int64
    ) {
        guard totalBytesExpectedToSend > 0 else { return }
        let fraction = Double(totalBytesSent) / Double(totalBytesExpectedToSend)
        DispatchQueue.main.async { self.onProgress(fraction) }
    }
}

/// Rendered clip files: downloaded once to Caches, reused for Save and Share.
enum ClipFiles {
    static func localFile(for clipId: String) async throws -> URL {
        let dest = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("clip-\(clipId).mp4")
        if FileManager.default.fileExists(atPath: dest.path) { return dest }
        let playback = try await PlaybackCache.shared.playback(for: clipId)
        guard let url = URL(string: playback.videoUrl) else { throw APIError.badResponse }
        let (tmp, response) = try await URLSession.shared.download(from: url)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else { throw UploadError.failed(status) }
        try? FileManager.default.removeItem(at: dest)
        try FileManager.default.moveItem(at: tmp, to: dest)
        return dest
    }

    /// Clips rendered again get a new file, so drop the cached copy.
    static func forget(_ clipId: String) {
        let dest = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("clip-\(clipId).mp4")
        try? FileManager.default.removeItem(at: dest)
    }

    /// Add-only Photos access: we never read the library.
    static func saveToPhotos(clipId: String) async throws {
        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized || status == .limited else { throw MediaError.photosDenied }
        let file = try await localFile(for: clipId)
        try await PHPhotoLibrary.shared().performChanges {
            PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: file)
        }
    }
}

enum MediaError: LocalizedError {
    case photosDenied
    var errorDescription: String? {
        "Allow ClipForge to add videos in Settings › ClipForge › Photos."
    }
}

/// UIActivityViewController for files (TikTok, Instagram, Messages, AirDrop…).
struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

struct ShareItem: Identifiable {
    let id = UUID()
    let items: [Any]
}
