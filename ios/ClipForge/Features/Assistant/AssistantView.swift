import FirebaseAuth
import Observation
import SwiftUI

// MARK: - Store

struct ChatMessage: Codable, Identifiable, Equatable {
    var id = UUID()
    var role: String          // "user" | "assistant"
    var content: String
    var createdAt = Date()
}

struct ChatThread: Codable, Identifiable, Equatable {
    var id = UUID()
    var title: String = "New chat"
    var messages: [ChatMessage] = []
    var updatedAt = Date()
}

/// Chat threads live on the device, per account, like the website keeps them
/// in localStorage. Nothing is stored on the server.
@Observable
@MainActor
final class AssistantStore {
    var threads: [ChatThread] = []
    var activeId: UUID?
    var credits: Int?
    var streamingId: UUID?

    @ObservationIgnored private var task: Task<Void, Never>?

    var active: ChatThread? { threads.first { $0.id == activeId } }
    var isStreaming: Bool { streamingId != nil }

    private var fileURL: URL? {
        guard let uid = Auth.auth().currentUser?.uid,
              let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
        else { return nil }
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("assistant-\(uid).json")
    }

    func load() {
        guard let url = fileURL, let data = try? Data(contentsOf: url),
              let saved = try? JSONDecoder().decode([ChatThread].self, from: data) else { return }
        threads = saved.sorted { $0.updatedAt > $1.updatedAt }
        activeId = activeId ?? threads.first?.id
    }

    func save() {
        guard let url = fileURL, let data = try? JSONEncoder().encode(threads) else { return }
        try? data.write(to: url, options: [.atomic, .completeFileProtection])
    }

    func newChat() {
        stop()
        if let current = active, current.messages.isEmpty { return }
        let thread = ChatThread()
        threads.insert(thread, at: 0)
        activeId = thread.id
    }

    func delete(_ id: UUID) {
        if streamingId != nil, activeId == id { stop() }
        threads.removeAll { $0.id == id }
        if activeId == id { activeId = threads.first?.id }
        save()
    }

    private func index(of id: UUID) -> Int? { threads.firstIndex { $0.id == id } }

    func send(_ text: String) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !isStreaming else { return }
        lastError = nil
        if active == nil {
            let thread = ChatThread()
            threads.insert(thread, at: 0)
            activeId = thread.id
        }
        guard let threadId = activeId, let ti = index(of: threadId) else { return }

        if threads[ti].messages.isEmpty {
            threads[ti].title = String(trimmed.prefix(48))
        }
        threads[ti].messages.append(ChatMessage(role: "user", content: String(trimmed.prefix(4000))))
        let history: [[String: Any]] = threads[ti].messages
            .filter { !$0.content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
            .suffix(24)
            .map { ["role": $0.role, "content": $0.content] }
        let reply = ChatMessage(role: "assistant", content: "")
        threads[ti].messages.append(reply)
        threads[ti].updatedAt = Date()
        streamingId = reply.id
        save()

        task = Task { [weak self] in
            await self?.stream(history: history, threadId: threadId, replyId: reply.id)
        }
    }

    private func stream(history: [[String: Any]], threadId: UUID, replyId: UUID) async {
        var streamError: String?
        do {
            let bytes = try await API.shared.stream("/api/chat", body: ["messages": history])
            for try await line in bytes.lines {
                if Task.isCancelled { break }
                guard line.hasPrefix("data:") else { continue }
                let json = line.dropFirst(5).trimmingCharacters(in: .whitespaces)
                guard let data = json.data(using: .utf8),
                      let event = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { continue }
                if let token = event["t"] as? String, !token.isEmpty {
                    append(token, threadId: threadId, replyId: replyId)
                } else if let error = event["error"] {
                    streamError = String(describing: error)
                } else if event["done"] != nil, let left = event["credits_remaining"] as? Double {
                    credits = Int(left)
                }
            }
        } catch is CancellationError {
            // Stopped by the user: keep what streamed.
        } catch {
            if !Task.isCancelled { streamError = error.localizedDescription }
        }
        finish(threadId: threadId, replyId: replyId, error: streamError)
    }

    private func append(_ token: String, threadId: UUID, replyId: UUID) {
        guard let ti = index(of: threadId),
              let mi = threads[ti].messages.firstIndex(where: { $0.id == replyId }) else { return }
        threads[ti].messages[mi].content += token
    }

    /// Keep partial text; drop an empty reply so the thread stays valid for
    /// the API (which rejects empty messages); surface the error inline.
    private func finish(threadId: UUID, replyId: UUID, error: String?) {
        if let ti = index(of: threadId),
           let mi = threads[ti].messages.firstIndex(where: { $0.id == replyId }) {
            if threads[ti].messages[mi].content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                threads[ti].messages.remove(at: mi)
            }
            threads[ti].updatedAt = Date()
        }
        lastError = error
        streamingId = nil
        task = nil
        save()
    }

    var lastError: String?

    func stop() {
        task?.cancel()
    }
}

// MARK: - View

/// The website's AI assistant: streamed replies, saved threads, suggestions.
/// Each message costs 1 credit (charged by the server).
struct AssistantView: View {
    @State private var store = AssistantStore()
    @State private var draft = ""
    @State private var showThreads = false
    @FocusState private var composerFocused: Bool

    private static let suggestions = [
        "How do I get more viral hooks?",
        "What's the best clip length for TikTok?",
        "How do scheduled uploads work?",
        "How do I connect multiple YouTube channels?",
        "Give me caption ideas for a fitness podcast",
        "What makes a thumbnail clickable?",
    ]

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(spacing: 14) {
                        if let credits = store.credits {
                            Text("\(credits) credits left · 1 per message")
                                .font(.caption.weight(.medium))
                                .padding(.horizontal, 12).padding(.vertical, 6)
                                .glassCapsule()
                        }
                        if (store.active?.messages ?? []).isEmpty {
                            emptyState
                        }
                        ForEach(store.active?.messages ?? []) { message in
                            bubble(message).id(message.id)
                        }
                        if let streaming = store.streamingId,
                           store.active?.messages.first(where: { $0.id == streaming })?.content.isEmpty ?? false {
                            ThinkingDots().frame(maxWidth: .infinity, alignment: .leading)
                        }
                        if let error = store.lastError {
                            Label(error, systemImage: "exclamationmark.triangle")
                                .font(.footnote).foregroundStyle(.red)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .glassCard(tint: .red, padding: 12)
                        }
                        Color.clear.frame(height: 1).id("bottom")
                    }
                    .padding(16)
                }
                .scrollDismissesKeyboard(.interactively)
                .onChange(of: store.active?.messages.last?.content) { _, _ in
                    proxy.scrollTo("bottom", anchor: .bottom)
                }
                .onChange(of: store.activeId) { _, _ in
                    proxy.scrollTo("bottom", anchor: .bottom)
                }
            }
            .safeAreaInset(edge: .bottom) { composer }
            .glassBackdrop()
            .navigationTitle(store.active?.title ?? "Assistant")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button { showThreads = true } label: { Image(systemName: "list.bullet") }
                        .accessibilityLabel("Chats")
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button { store.newChat() } label: { Image(systemName: "square.and.pencil") }
                        .accessibilityLabel("New chat")
                        .disabled(store.isStreaming)
                }
            }
            .sheet(isPresented: $showThreads) { threadList }
            .task {
                store.load()
                await loadCredits()
            }
        }
    }

    private var emptyState: some View {
        VStack(spacing: 16) {
            GlassIcon(systemName: "sparkles", size: 56)
                .padding(.top, 30)
            Text("Ask ClipForge AI").font(.title2.bold())
            Text("Hooks, captions, posting strategy, or how anything in the app works.")
                .font(.subheadline).foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            VStack(spacing: 8) {
                ForEach(Self.suggestions, id: \.self) { s in
                    Button { store.send(s) } label: {
                        Text(s)
                            .font(.subheadline)
                            .multilineTextAlignment(.leading)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 14).padding(.vertical, 11)
                            .glassCard(cornerRadius: 14, padding: 0)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    @ViewBuilder
    private func bubble(_ message: ChatMessage) -> some View {
        let isUser: Bool = message.role == "user"
        HStack(alignment: .top, spacing: 8) {
            if isUser { Spacer(minLength: 48) } else {
                Image(systemName: "sparkles")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(Color.brand)
                    .frame(width: 28, height: 28)
                    .glassCapsule()
            }
            Text(Self.markdown(message.content))
                .font(.body)
                .textSelection(.enabled)
                .padding(.horizontal, 14).padding(.vertical, 10)
                .glassCard(cornerRadius: 18, tint: isUser ? Color.brand : nil, padding: 0)
                .contextMenu {
                    Button { UIPasteboard.general.string = message.content } label: {
                        Label("Copy", systemImage: "doc.on.doc")
                    }
                }
            if !isUser { Spacer(minLength: 24) }
        }
    }

    private var composer: some View {
        HStack(alignment: .bottom, spacing: 10) {
            TextField("Message", text: $draft, axis: .vertical)
                .lineLimit(1...6)
                .focused($composerFocused)
                .padding(.horizontal, 16).padding(.vertical, 12)
                .glassCard(cornerRadius: 22, padding: 0)
            if store.isStreaming {
                Button { store.stop() } label: {
                    Image(systemName: "stop.fill").frame(width: 22, height: 22)
                }
                .glassButton()
                .buttonBorderShape(.circle)
                .controlSize(.large)
                .accessibilityLabel("Stop")
            } else {
                Button(action: sendDraft) {
                    Image(systemName: "arrow.up").font(.headline).frame(width: 22, height: 22)
                }
                .glassButton(prominent: true)
                .buttonBorderShape(.circle)
                .controlSize(.large)
                .disabled(draft.trimmed.isEmpty)
                .accessibilityLabel("Send")
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
    }

    private var threadList: some View {
        NavigationStack {
            List {
                ForEach(store.threads) { thread in
                    Button {
                        store.activeId = thread.id
                        showThreads = false
                    } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(thread.title).lineLimit(1)
                                .fontWeight(thread.id == store.activeId ? .semibold : .regular)
                            Text("\(thread.messages.count) messages · \(Format.ago(thread.updatedAt))")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    .foregroundStyle(.primary)
                }
                .onDelete { offsets in
                    for i in offsets { store.delete(store.threads[i].id) }
                }
            }
            .overlay {
                if store.threads.isEmpty {
                    ContentUnavailableView("No chats yet", systemImage: "bubble.left.and.bubble.right")
                }
            }
            .navigationTitle("Chats")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { showThreads = false } }
                ToolbarItem(placement: .topBarLeading) {
                    Button {
                        store.newChat()
                        showThreads = false
                    } label: { Label("New chat", systemImage: "square.and.pencil") }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func sendDraft() {
        let text = draft
        draft = ""
        store.send(text)
    }

    private func loadCredits() async {
        struct Response: Decodable { let profile: Profile }
        if let response: Response = try? await API.shared.get("/api/me") {
            store.credits = Int(response.profile.creditsRemaining)
        }
    }

    /// Inline markdown (bold, italics, code, links); plain text if it fails.
    static func markdown(_ s: String) -> AttributedString {
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        return (try? AttributedString(markdown: s, options: options)) ?? AttributedString(s)
    }
}

private struct ThinkingDots: View {
    @State private var phase = 0

    var body: some View {
        HStack(spacing: 5) {
            ForEach(0..<3, id: \.self) { i in
                Circle()
                    .fill(Color.secondary)
                    .frame(width: 7, height: 7)
                    .opacity(phase == i ? 1 : 0.35)
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 12)
        .glassCard(cornerRadius: 18, padding: 0)
        .padding(.leading, 36)
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(300))
                withAnimation(.easeInOut(duration: 0.2)) { phase = (phase + 1) % 3 }
            }
        }
        .accessibilityLabel("Thinking")
    }
}
