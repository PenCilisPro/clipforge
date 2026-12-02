import UIKit
import PhotosUI
import SwiftUI

// The tab only appears for profiles with is_admin. That's a convenience:
// every /api/admin route is enforced server-side by requireAdmin.

struct AdminView: View {
    var body: some View {
        NavigationStack {
            List {
                NavigationLink { AdminUsersView() } label: { Label("Users & credits", systemImage: "person.2") }
                NavigationLink { AdminFeedbackView() } label: { Label("Feedback", systemImage: "bubble.left.and.bubble.right") }
                NavigationLink { AdminUpgradeRequestsView() } label: { Label("Upgrade requests", systemImage: "arrow.up.circle") }
                NavigationLink { AdminPricingView() } label: { Label("Pricing plans", systemImage: "tag") }
                NavigationLink { AdminFAQView() } label: { Label("FAQ", systemImage: "questionmark.bubble") }
                NavigationLink { AdminBrandingView() } label: { Label("Branding", systemImage: "seal") }
            }
            .navigationTitle("Admin")
        }
    }
}

// MARK: - Users

private struct AdminUser: Decodable, Identifiable {
    let id: String
    let email: String?
    let displayName: String?
    let plan: String?
    let creditsRemaining: Double?
    let projectCount: Int?
    let clipCount: Int?
}

struct AdminUsersView: View {
    @State private var users: [AdminUser] = []
    @State private var query = ""
    @State private var loading = true
    @State private var editing: AdminUser?
    @State private var creditsText = ""
    @State private var alert: AlertMessage?

    private var filtered: [AdminUser] {
        let q = query.trimmed.lowercased()
        guard !q.isEmpty else { return users }
        return users.filter {
            ($0.email ?? "").lowercased().contains(q) || ($0.displayName ?? "").lowercased().contains(q)
        }
    }

    var body: some View {
        List(filtered) { user in
            Button {
                creditsText = String(Int(user.creditsRemaining ?? 0))
                editing = user
            } label: {
                VStack(alignment: .leading, spacing: 4) {
                    Text(user.displayName?.nilIfBlank ?? user.email ?? user.id).font(.headline)
                    if user.displayName?.nilIfBlank != nil, let email = user.email {
                        Text(email).font(.subheadline).foregroundStyle(.secondary)
                    }
                    Text("\((user.plan ?? "free").capitalized) · \(Int(user.creditsRemaining ?? 0)) credits · \(user.projectCount ?? 0) projects · \(user.clipCount ?? 0) clips")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            .tint(Color.primary)
        }
        .overlay { if loading { ProgressView() } }
        .searchable(text: $query, prompt: "Search email or name")
        .navigationTitle("Users (\(users.count))")
        .refreshable { await load() }
        .task { await load() }
        .alert("Set credits", isPresented: Binding(get: { editing != nil }, set: { if !$0 { editing = nil } })) {
            TextField("Credits", text: $creditsText).keyboardType(.numberPad)
            Button("Save", action: saveCredits)
            Button("Cancel", role: .cancel) { editing = nil }
        } message: {
            Text(editing?.email ?? "")
        }
        .errorAlert($alert)
    }

    private func load() async {
        struct Response: Decodable { let users: [AdminUser] }
        do {
            let response: Response = try await API.shared.get("/api/admin/users")
            users = response.users
        } catch {
            alert = AlertMessage("Couldn't load users", error)
        }
        loading = false
    }

    private func saveCredits() {
        guard let user = editing, let credits = Int(creditsText.trimmed), credits >= 0 else { return }
        editing = nil
        Task {
            do {
                try await API.shared.perform("/api/admin/users/\(user.id)/credits", method: "PATCH", body: ["credits": credits])
                await load()
            } catch {
                alert = AlertMessage("Couldn't update credits", error)
            }
        }
    }
}

// MARK: - Feedback

private struct AdminFeedback: Decodable, Identifiable {
    let id: String
    let message: String
    let category: String?
    let rating: Double?
    let contactEmail: String?
    let adminReply: String?
    let createdAt: String?
    let email: String?
    let displayName: String?
}

struct AdminFeedbackView: View {
    @State private var items: [AdminFeedback] = []
    @State private var loading = true
    @State private var replying: AdminFeedback?
    @State private var alert: AlertMessage?

    var body: some View {
        List(items) { item in
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(item.displayName?.nilIfBlank ?? item.email ?? "Unknown user").font(.headline)
                    Spacer()
                    if let rating = item.rating {
                        Text(String(repeating: "★", count: Int(rating))).foregroundStyle(Color.brand)
                    }
                }
                Text((item.category ?? "general").replacingOccurrences(of: "_", with: " ").capitalized)
                    .font(.caption).foregroundStyle(.secondary)
                Text(item.message).font(.subheadline)
                if let reply = item.adminReply?.nilIfBlank {
                    Text("Reply: \(reply)").font(.subheadline).foregroundStyle(.secondary).padding(.top, 2)
                }
                Button(item.adminReply == nil ? "Reply" : "Edit reply") { replying = item }
                    .font(.subheadline.weight(.semibold))
                    .buttonStyle(.borderless)
            }
            .padding(.vertical, 4)
        }
        .overlay { if loading { ProgressView() } else if items.isEmpty { ContentUnavailableView("No feedback yet", systemImage: "tray") } }
        .navigationTitle("Feedback")
        .refreshable { await load() }
        .task { await load() }
        .sheet(item: $replying) { item in
            ReplySheet(title: "Reply to feedback", initial: item.adminReply ?? "") { text in
                try await API.shared.perform("/api/admin/feedback/\(item.id)/reply", method: "PATCH", body: ["reply": text])
                await load()
            }
        }
        .errorAlert($alert)
    }

    private func load() async {
        struct Response: Decodable { let feedback: [AdminFeedback] }
        do {
            let response: Response = try await API.shared.get("/api/admin/feedback")
            items = response.feedback
        } catch {
            alert = AlertMessage("Couldn't load feedback", error)
        }
        loading = false
    }
}

/// Text sheet used for feedback replies and review notes.
struct ReplySheet: View {
    let title: String
    let initial: String
    var allowEmpty = false
    let onSend: (String) async throws -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var sending = false
    @State private var alert: AlertMessage?

    var body: some View {
        NavigationStack {
            Form {
                TextEditor(text: $text).frame(minHeight: 180)
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    if sending { ProgressView() } else {
                        Button("Send") {
                            sending = true
                            Task {
                                do {
                                    try await onSend(text.trimmed)
                                    dismiss()
                                } catch {
                                    alert = AlertMessage("Couldn't send", error)
                                }
                                sending = false
                            }
                        }
                        .disabled(!allowEmpty && text.trimmed.isEmpty)
                    }
                }
            }
            .onAppear { text = initial }
            .errorAlert($alert)
        }
    }
}

// MARK: - Upgrade requests

private struct UpgradeRequest: Decodable, Identifiable {
    let id: String
    let firstName: String?
    let lastName: String?
    let email: String?
    let phoneCountry: String?
    let phoneNumber: String?
    let header: String?
    let planUse: String?
    let otherInfo: String?
    let status: String?
    let adminNote: String?
    let accountEmail: String?
    let accountPlan: String?
}

struct AdminUpgradeRequestsView: View {
    @State private var requests: [UpgradeRequest] = []
    @State private var loading = true
    @State private var reviewing: (request: UpgradeRequest, approve: Bool)?
    @State private var alert: AlertMessage?

    var body: some View {
        List(requests) { r in
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text([r.firstName, r.lastName].compactMap { $0 }.joined(separator: " ")).font(.headline)
                    Spacer()
                    StatusPill(label: (r.status ?? "pending").capitalized, tint: tint(r.status))
                }
                Text(r.accountEmail ?? r.email ?? "").font(.subheadline).foregroundStyle(.secondary)
                if let header = r.header { Text(header).font(.subheadline.weight(.semibold)) }
                if let use = r.planUse { Text(use).font(.subheadline) }
                if let other = r.otherInfo?.nilIfBlank { Text(other).font(.footnote).foregroundStyle(.secondary) }
                if let phone = r.phoneNumber {
                    Text("\(r.phoneCountry ?? "") \(phone)").font(.footnote).foregroundStyle(.secondary)
                }
                if let note = r.adminNote?.nilIfBlank { Text("Note: \(note)").font(.footnote).foregroundStyle(.secondary) }
                if (r.status ?? "pending") == "pending" {
                    HStack {
                        Button("Approve") { reviewing = (r, true) }.buttonStyle(.borderedProminent)
                        Button("Reject", role: .destructive) { reviewing = (r, false) }.buttonStyle(.bordered)
                    }
                    .padding(.top, 4)
                }
            }
            .padding(.vertical, 4)
        }
        .overlay { if loading { ProgressView() } else if requests.isEmpty { ContentUnavailableView("No requests", systemImage: "tray") } }
        .navigationTitle("Upgrade requests")
        .refreshable { await load() }
        .task { await load() }
        .sheet(isPresented: Binding(get: { reviewing != nil }, set: { if !$0 { reviewing = nil } })) {
            if let reviewing {
                ReplySheet(title: reviewing.approve ? "Approve (optional note)" : "Reject (optional note)",
                           initial: "", allowEmpty: true) { note in
                    var body: [String: Any] = ["action": reviewing.approve ? "approve" : "reject"]
                    if !note.isEmpty { body["note"] = note }
                    try await API.shared.perform("/api/admin/upgrade-requests/\(reviewing.request.id)/review",
                                                 method: "PATCH", body: body)
                    await load()
                }
            }
        }
        .errorAlert($alert)
    }

    private func tint(_ status: String?) -> Color {
        switch status {
        case "approved": return .success
        case "rejected": return .red
        default: return .brand
        }
    }

    private func load() async {
        struct Response: Decodable { let requests: [UpgradeRequest] }
        do {
            let response: Response = try await API.shared.get("/api/admin/upgrade-requests")
            requests = response.requests
        } catch {
            alert = AlertMessage("Couldn't load requests", error)
        }
        loading = false
    }
}

// MARK: - Pricing

private struct PricingPlan: Decodable, Identifiable {
    let planKey: String
    var name: String
    var tagline: String?
    var monthlyPrice: Double?
    var annualPrice: Double?
    var creditsPerMonth: Double?
    var creditsLabel: String?
    var features: [String]?
    var ctaLabel: String?
    var highlighted: Bool?
    var icon: String?
    var id: String { planKey }
}

struct AdminPricingView: View {
    @State private var plans: [PricingPlan] = []
    @State private var loading = true
    @State private var alert: AlertMessage?

    var body: some View {
        List(plans) { plan in
            NavigationLink {
                PlanEditor(plan: plan) { await load() }
            } label: {
                VStack(alignment: .leading) {
                    Text(plan.name).font(.headline)
                    Text("$\(plan.monthlyPrice ?? 0, specifier: "%.2f")/mo · \(Int(plan.creditsPerMonth ?? 0)) credits")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
            }
        }
        .overlay { if loading { ProgressView() } }
        .navigationTitle("Pricing plans")
        .task { await load() }
        .errorAlert($alert)
    }

    private func load() async {
        struct Response: Decodable { let plans: [PricingPlan] }
        do {
            let response: Response = try await API.shared.get("/api/pricing")
            plans = response.plans
        } catch {
            alert = AlertMessage("Couldn't load plans", error)
        }
        loading = false
    }
}

private struct PlanEditor: View {
    let plan: PricingPlan
    let onSaved: () async -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var tagline = ""
    @State private var monthly = ""
    @State private var annual = ""
    @State private var credits = ""
    @State private var creditsLabel = ""
    @State private var features = ""
    @State private var cta = ""
    @State private var highlighted = false
    @State private var saving = false
    @State private var alert: AlertMessage?

    var body: some View {
        Form {
            Section("Plan") {
                TextField("Name", text: $name)
                TextField("Tagline", text: $tagline)
                TextField("Button label", text: $cta)
                Toggle("Highlighted", isOn: $highlighted)
            }
            Section("Price") {
                TextField("Monthly price", text: $monthly).keyboardType(.decimalPad)
                TextField("Annual price", text: $annual).keyboardType(.decimalPad)
            }
            Section("Credits") {
                TextField("Credits per month", text: $credits).keyboardType(.numberPad)
                TextField("Credits label", text: $creditsLabel)
            }
            Section("Features (one per line)") {
                TextEditor(text: $features).frame(minHeight: 160)
            }
        }
        .navigationTitle(plan.name)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                if saving { ProgressView() } else { Button("Save", action: save).disabled(name.trimmed.isEmpty) }
            }
        }
        .onAppear {
            name = plan.name
            tagline = plan.tagline ?? ""
            monthly = String(plan.monthlyPrice ?? 0)
            annual = String(plan.annualPrice ?? 0)
            credits = String(Int(plan.creditsPerMonth ?? 0))
            creditsLabel = plan.creditsLabel ?? ""
            features = (plan.features ?? []).joined(separator: "\n")
            cta = plan.ctaLabel ?? "Get started"
            highlighted = plan.highlighted ?? false
        }
        .errorAlert($alert)
    }

    private func save() {
        saving = true
        Task {
            do {
                var body: [String: Any] = [
                    "name": name.trimmed,
                    "tagline": tagline.trimmed,
                    "monthly_price": Double(monthly) ?? 0,
                    "annual_price": Double(annual) ?? 0,
                    "credits_per_month": Int(credits) ?? 0,
                    "credits_label": creditsLabel.trimmed,
                    "features": features.split(separator: "\n").map { String($0).trimmed }.filter { !$0.isEmpty },
                    "cta_label": cta.trimmed.nilIfBlank ?? "Get started",
                    "highlighted": highlighted,
                ]
                if let icon = plan.icon { body["icon"] = icon }
                try await API.shared.perform("/api/admin/pricing/\(plan.planKey)", method: "PATCH", body: body)
                await onSaved()
                dismiss()
            } catch {
                alert = AlertMessage("Couldn't save the plan", error)
            }
            saving = false
        }
    }
}

// MARK: - FAQ

private struct FAQItem: Codable, Identifiable {
    var id = UUID()
    var q: String
    var a: String

    enum CodingKeys: String, CodingKey { case q, a }
}

private struct Branding: Decodable {
    let logoUrl: String?
    let faviconUrl: String?
    let faq: [FAQItem]?
}

struct AdminFAQView: View {
    @State private var items: [FAQItem] = []
    @State private var loading = true
    @State private var saving = false
    @State private var alert: AlertMessage?

    var body: some View {
        List {
            ForEach($items) { $item in
                VStack(alignment: .leading, spacing: 8) {
                    TextField("Question", text: $item.q, axis: .vertical).font(.headline)
                    TextField("Answer", text: $item.a, axis: .vertical).font(.subheadline)
                }
                .padding(.vertical, 4)
            }
            .onDelete { items.remove(atOffsets: $0) }
            .onMove { items.move(fromOffsets: $0, toOffset: $1) }

            Button {
                items.append(FAQItem(q: "", a: ""))
            } label: { Label("Add question", systemImage: "plus") }
            .disabled(items.count >= 30)
        }
        .overlay { if loading { ProgressView() } }
        .navigationTitle("FAQ")
        .toolbar {
            ToolbarItem(placement: .topBarLeading) { EditButton() }
            ToolbarItem(placement: .confirmationAction) {
                if saving { ProgressView() } else { Button("Save", action: save).disabled(items.isEmpty) }
            }
        }
        .task { await load() }
        .errorAlert($alert)
    }

    private func load() async {
        do {
            let branding: Branding = try await API.shared.get("/api/branding")
            items = branding.faq ?? []
        } catch {
            alert = AlertMessage("Couldn't load the FAQ", error)
        }
        loading = false
    }

    private func save() {
        let faqs = items
            .map { ["q": $0.q.trimmed, "a": $0.a.trimmed] }
            .filter { !($0["q"] ?? "").isEmpty && !($0["a"] ?? "").isEmpty }
        saving = true
        Task {
            do {
                try await API.shared.perform("/api/admin/faq", method: "PUT", body: ["faqs": faqs])
                alert = AlertMessage(title: "Saved", message: "The FAQ on the website is updated.")
            } catch {
                alert = AlertMessage("Couldn't save the FAQ", error)
            }
            saving = false
        }
    }
}

// MARK: - Branding

struct AdminBrandingView: View {
    @State private var logoURL: URL?
    @State private var pickerItem: PhotosPickerItem?
    @State private var busy = false
    @State private var alert: AlertMessage?

    var body: some View {
        Form {
            Section("Current logo") {
                if let logoURL {
                    AsyncImage(url: logoURL) { $0.resizable().scaledToFit() } placeholder: { ProgressView() }
                        .frame(height: 80)
                } else {
                    Text("Using the default ClipForge logo.").foregroundStyle(.secondary)
                }
            }
            Section {
                PhotosPicker(selection: $pickerItem, matching: .images) {
                    Label("Upload a new logo (PNG)", systemImage: "photo")
                }
                if logoURL != nil {
                    Button("Restore default logo", role: .destructive, action: reset)
                }
            } footer: {
                Text("Used as the website logo and favicon. Max about 1.4 MB.")
            }
        }
        .disabled(busy)
        .overlay { if busy { ProgressView() } }
        .navigationTitle("Branding")
        .task { await load() }
        .onChange(of: pickerItem) { _, item in upload(item) }
        .errorAlert($alert)
    }

    private func load() async {
        if let branding: Branding = try? await API.shared.get("/api/branding") {
            logoURL = branding.logoUrl.flatMap(URL.init(string:))
        }
    }

    private func upload(_ item: PhotosPickerItem?) {
        guard let item else { return }
        busy = true
        Task {
            do {
                guard let data = try await item.loadTransferable(type: Data.self),
                      let image = UIImage(data: data),
                      let png = image.pngData() else {
                    throw APIError.server(message: "Couldn't read that image.", status: 0)
                }
                try await API.shared.perform("/api/admin/branding", body: [
                    "filename": "logo.png",
                    "data_base64": png.base64EncodedString(),
                ])
                await load()
            } catch {
                alert = AlertMessage("Couldn't upload the logo", error)
            }
            pickerItem = nil
            busy = false
        }
    }

    private func reset() {
        busy = true
        Task {
            do {
                try await API.shared.perform("/api/admin/branding", method: "DELETE")
                logoURL = nil
            } catch {
                alert = AlertMessage("Couldn't restore the default", error)
            }
            busy = false
        }
    }
}
