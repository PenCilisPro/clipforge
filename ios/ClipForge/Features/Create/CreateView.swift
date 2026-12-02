import UIKit
import PhotosUI
import SwiftUI

struct CreateView: View {
    let onCreated: (String) -> Void

    @Environment(Session.self) private var session
    @State private var link = ""
    @State private var pickerItem: PhotosPickerItem?
    @State private var movie: PickedMovie?
    @State private var loadingMovie = false
    @State private var options = ProjectOptions()
    @State private var rightsConfirmed = false
    @State private var progress: Double?
    @State private var submitting = false
    @State private var uploadTask: Task<Void, Never>?
    @State private var alert: AlertMessage?

    private static let lengths: [(String, String)] = [
        ("ai_optimized", "Auto"), ("10-14", "10–14s"), ("15-30", "15–30s"), ("31-45", "30–45s"), ("60+", "60s+"),
    ]
    private static let counts: [(String, String)] = [("1-5", "1–5"), ("6-10", "6–10"), ("11-15", "11–15")]
    private static let styles = ["funny", "hype", "inspiring", "informative", "dramatic", "wholesome", "sad", "controversial"]

    private var isPro: Bool { session.profile.map { $0.plan != "free" || $0.isAdmin } ?? false }
    private var hasSource: Bool {
        movie != nil || (URL(string: link.trimmed)?.scheme?.hasPrefix("http") == true && link.contains("."))
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    source
                    optionsSection
                    Toggle("I own this video or have permission to use it", isOn: $rightsConfirmed)
                        .tint(Color.brand)
                        .padding(.top, 14)
                    submitArea
                    Text("Each project uses credits from your plan.")
                        .font(.caption)
                        .foregroundStyle(.tertiary)
                        .frame(maxWidth: .infinity)
                }
                .padding(16)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Color.appBackground)
            .navigationTitle("New project")
            .disabled(submitting && progress == nil)
            .errorAlert($alert)
        }
        .onChange(of: pickerItem) { _, item in loadMovie(item) }
    }

    // MARK: Source

    @ViewBuilder private var source: some View {
        if let movie {
            HStack(spacing: 14) {
                Image(systemName: "film.fill")
                    .font(.title2)
                    .foregroundStyle(Color.brand)
                    .frame(width: 56, height: 72)
                    .background(Color.surfaceHigh, in: RoundedRectangle(cornerRadius: 10))
                VStack(alignment: .leading, spacing: 4) {
                    Text(movie.url.lastPathComponent).font(.subheadline.weight(.semibold)).lineLimit(2)
                    Text(ByteCountFormatter.string(fromByteCount: movie.fileSize, countStyle: .file))
                        .font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                if !submitting {
                    Button {
                        self.movie = nil
                        pickerItem = nil
                    } label: {
                        Image(systemName: "xmark.circle.fill").font(.title3).foregroundStyle(.tertiary)
                    }
                    .accessibilityLabel("Remove video")
                }
            }
            .card(padding: 12)
        } else {
            HStack(spacing: 10) {
                Image(systemName: "link").foregroundStyle(.secondary)
                TextField("Paste a YouTube or video link", text: $link)
                    .keyboardType(.URL)
                    .textContentType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                if link.isEmpty {
                    PasteButton(payloadType: String.self) { strings in
                        if let first = strings.first { link = first }
                    }
                    .labelStyle(.iconOnly)
                    .buttonBorderShape(.capsule)
                }
            }
            .padding(.horizontal, 16)
            .frame(height: 56)
            .background(Color.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))

            Text("or").font(.footnote).foregroundStyle(.tertiary).frame(maxWidth: .infinity)

            PhotosPicker(selection: $pickerItem, matching: .videos, preferredItemEncoding: .current) {
                HStack(spacing: 14) {
                    Image(systemName: "photo.on.rectangle.angled")
                        .font(.title2)
                        .foregroundStyle(Color.brand)
                        .frame(width: 48, height: 48)
                        .background(Color.brandSoft, in: RoundedRectangle(cornerRadius: 14))
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Choose from Photos").font(.headline).foregroundStyle(.primary)
                        Text("Up to 1 GB").font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    if loadingMovie { ProgressView() } else {
                        Image(systemName: "chevron.right").font(.footnote).foregroundStyle(.tertiary)
                    }
                }
                .card()
            }
        }
    }

    // MARK: Options

    private var optionsSection: some View {
        VStack(alignment: .leading, spacing: 14) {
            sectionLabel("Title")
            TextField("Optional", text: $options.title).fieldStyle()

            sectionLabel("What do you want?")
            Picker("Mode", selection: $options.mode) {
                Text("Viral clips").tag("clips")
                Text("Transcript only").tag("transcript")
            }
            .pickerStyle(.segmented)

            if options.mode == "clips" {
                sectionLabel("Clip length")
                ChipRow(items: Self.lengths, selection: $options.clipLength)

                sectionLabel("How many clips")
                ChipRow(items: Self.counts, selection: $options.clipCountTier, locked: isPro ? [] : ["6-10", "11-15"])
                if !isPro {
                    Text("More than 5 clips needs a Pro plan.").font(.caption).foregroundStyle(.secondary)
                }

                sectionLabel("Moments to look for (up to 4)")
                FlowLayout(spacing: 8) {
                    ForEach(Self.styles, id: \.self) { style in
                        Chip(label: style.capitalized, selected: options.styles.contains(style)) {
                            if let i = options.styles.firstIndex(of: style) {
                                options.styles.remove(at: i)
                            } else if options.styles.count < 4 {
                                options.styles.append(style)
                            }
                        }
                    }
                }

                Toggle("Add AI b-roll", isOn: $options.brollEnabled).tint(Color.brand).padding(.top, 6)
            }
        }
    }

    private func sectionLabel(_ text: String) -> some View {
        Text(text).font(.subheadline.weight(.semibold)).padding(.top, 10)
    }

    // MARK: Submit

    @ViewBuilder private var submitArea: some View {
        if let progress {
            VStack(spacing: 10) {
                ProgressView(value: progress).tint(Color.brand)
                Text(progress < 1 ? "Uploading… \(Int(progress * 100))%" : "Starting your project…")
                    .font(.subheadline).foregroundStyle(.secondary)
                if progress < 1 {
                    Button("Cancel upload", role: .cancel) { uploadTask?.cancel() }
                }
            }
        } else {
            Button(action: submit) {
                if submitting { ProgressView().tint(Color.white) } else {
                    Label(options.mode == "clips" ? "Find clips" : "Transcribe", systemImage: "sparkles")
                }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(!hasSource || !rightsConfirmed || submitting)
        }
    }

    private func loadMovie(_ item: PhotosPickerItem?) {
        guard let item else { return }
        loadingMovie = true
        Task {
            do {
                movie = try await item.loadTransferable(type: PickedMovie.self)
                link = ""
            } catch {
                alert = AlertMessage("Couldn't open that video", error)
            }
            loadingMovie = false
        }
    }

    private func submit() {
        guard rightsConfirmed else { return }
        submitting = true
        uploadTask = Task {
            do {
                let id: String
                if let movie {
                    progress = 0
                    id = try await ProjectCreator.create(movie: movie, options: options) { p in
                        progress = p
                    }
                } else {
                    id = try await ProjectCreator.create(url: link, options: options)
                }
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                reset()
                onCreated(id)
            } catch is CancellationError {
                // user cancelled
            } catch let error as URLError where error.code == .cancelled {
                // user cancelled the upload
            } catch {
                alert = AlertMessage("Couldn't start the project", error)
            }
            progress = nil
            submitting = false
            uploadTask = nil
        }
    }

    private func reset() {
        movie = nil
        pickerItem = nil
        link = ""
        options = ProjectOptions()
        rightsConfirmed = false
    }
}

// MARK: - Chips

struct Chip: View {
    let label: String
    let selected: Bool
    var locked = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 4) {
                if locked { Image(systemName: "lock.fill").font(.caption2) }
                Text(label).font(.subheadline.weight(.medium))
            }
            .padding(.horizontal, 14)
            .frame(height: 36)
            .foregroundStyle(selected ? Color.brand : (locked ? Color.secondary : Color.primary))
            .background(selected ? Color.brandSoft : Color.surface, in: Capsule())
            .overlay(Capsule().strokeBorder(selected ? Color.brand : .clear, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .disabled(locked)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// Single-choice chip row.
struct ChipRow: View {
    let items: [(String, String)]
    @Binding var selection: String
    var locked: Set<String> = []

    var body: some View {
        FlowLayout(spacing: 8) {
            ForEach(items, id: \.0) { item in
                Chip(label: item.1, selected: selection == item.0, locked: locked.contains(item.0)) {
                    selection = item.0
                }
            }
        }
    }
}

/// Wrapping horizontal layout for chips.
struct FlowLayout: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0, maxX: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > 0 && x + size.width > width {
                x = 0
                y += rowHeight + spacing
                rowHeight = 0
            }
            x += size.width + spacing
            maxX = max(maxX, x - spacing)
            rowHeight = max(rowHeight, size.height)
        }
        return CGSize(width: proposal.width ?? maxX, height: y + rowHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, rowHeight: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > bounds.minX && x + size.width > bounds.maxX {
                x = bounds.minX
                y += rowHeight + spacing
                rowHeight = 0
            }
            view.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
    }
}
