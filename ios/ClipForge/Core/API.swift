import FirebaseAuth
import Foundation

enum AppConfig {
    static var apiURL: String { string("ClipForgeAPIURL") }
    static var webURL: String { string("ClipForgeWebURL") }

    private static func string(_ key: String) -> String {
        let raw = Bundle.main.object(forInfoDictionaryKey: key) as? String ?? ""
        return raw.hasSuffix("/") ? String(raw.dropLast()) : raw
    }
}

enum APIError: LocalizedError {
    case notSignedIn
    case server(message: String, status: Int)
    case badResponse

    var errorDescription: String? {
        switch self {
        case .notSignedIn: return "You're signed out. Sign in again."
        case .server(let message, _): return message
        case .badResponse: return "The server sent something unexpected. Try again."
        }
    }

    var status: Int? {
        if case .server(_, let status) = self { return status }
        return nil
    }
}

/// The ClipForge Express API, the same endpoints the website calls. Every
/// request carries the user's Firebase ID token.
final class API {
    static let shared = API()

    private let session: URLSession = {
        let c = URLSessionConfiguration.default
        c.timeoutIntervalForRequest = 60
        return URLSession(configuration: c)
    }()

    let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.keyDecodingStrategy = .convertFromSnakeCase
        return d
    }()

    func get<T: Decodable>(_ path: String) async throws -> T {
        try decoder.decode(T.self, from: try await data(path, method: "GET"))
    }

    func send<T: Decodable>(_ path: String, method: String = "POST", body: [String: Any]? = nil) async throws -> T {
        try decoder.decode(T.self, from: try await data(path, method: method, body: body))
    }

    /// For endpoints whose response the caller doesn't need.
    func perform(_ path: String, method: String = "POST", body: [String: Any]? = nil) async throws {
        _ = try await data(path, method: method, body: body)
    }

    func text(_ path: String) async throws -> String {
        String(decoding: try await data(path, method: "GET"), as: UTF8.self)
    }

    func data(_ path: String, method: String, body: [String: Any]? = nil) async throws -> Data {
        guard let user = Auth.auth().currentUser else { throw APIError.notSignedIn }
        guard let url = URL(string: AppConfig.apiURL + path) else { throw APIError.badResponse }
        let payload = try body.map { try JSONSerialization.data(withJSONObject: $0) }

        // A 401 means the backend rejected this token (expired, or invalidated
        // by a custom-claims change). Force-refresh once and retry.
        for attempt in 0..<2 {
            let token = try await Self.idToken(user, forceRefresh: attempt > 0)
            var request = URLRequest(url: url)
            request.httpMethod = method
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            request.httpBody = payload

            let (data, response) = try await session.data(for: request)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if status == 401 && attempt == 0 { continue }
            guard (200..<300).contains(status) else {
                let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
                let message = (json?["error"] as? String) ?? "Request failed (\(status))"
                throw APIError.server(message: message, status: status)
            }
            return data
        }
        throw APIError.notSignedIn
    }

    /// POST that answers with server-sent events (the assistant). Returns the
    /// byte stream once the server has said 2xx; errors before the stream
    /// starts come back as a normal JSON error, like `data`.
    func stream(_ path: String, body: [String: Any]) async throws -> URLSession.AsyncBytes {
        guard let user = Auth.auth().currentUser else { throw APIError.notSignedIn }
        guard let url = URL(string: AppConfig.apiURL + path) else { throw APIError.badResponse }
        let payload = try JSONSerialization.data(withJSONObject: body)
        for attempt in 0..<2 {
            let token = try await Self.idToken(user, forceRefresh: attempt > 0)
            var request = URLRequest(url: url)
            request.httpMethod = "POST"
            request.timeoutInterval = 120
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            request.httpBody = payload

            let (bytes, response) = try await session.bytes(for: request)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if status == 401 && attempt == 0 { continue }
            guard (200..<300).contains(status) else {
                var data = Data()
                for try await byte in bytes { data.append(byte) }
                let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
                let message = (json?["error"] as? String) ?? "Request failed (\(status))"
                throw APIError.server(message: message, status: status)
            }
            return bytes
        }
        throw APIError.notSignedIn
    }

    private static func idToken(_ user: User, forceRefresh: Bool) async throws -> String {
        try await withCheckedThrowingContinuation { continuation in
            user.getIDTokenForcingRefresh(forceRefresh) { token, error in
                if let token {
                    continuation.resume(returning: token)
                } else {
                    continuation.resume(throwing: error ?? APIError.notSignedIn)
                }
            }
        }
    }
}

/// Signed R2 URLs last an hour; reuse them for 45 minutes.
actor PlaybackCache {
    static let shared = PlaybackCache()
    private var entries: [String: (at: Date, value: Playback)] = [:]

    func playback(for clipId: String) async throws -> Playback {
        if let hit = entries[clipId], Date().timeIntervalSince(hit.at) < 45 * 60 {
            return hit.value
        }
        let value: Playback = try await API.shared.get("/api/clips/\(clipId)/playback")
        entries[clipId] = (Date(), value)
        return value
    }

    func invalidate(_ clipId: String) {
        entries[clipId] = nil
    }
}
