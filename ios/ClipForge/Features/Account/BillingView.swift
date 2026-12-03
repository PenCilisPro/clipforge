import FirebaseAuth
import PhotosUI
import SwiftUI

// MARK: - Billing

/// Plan, credits and available plans (the website's Billing page). There's no
/// in-app purchase: "Request this plan" files a billing request the team
/// confirms by email, exactly like the website.
struct BillingView: View {
    @Environment(Session.self) private var session
    @State private var plans: [PlanRow] = []
    @State private var loaded = false
    @State private var requesting: String?
    @State private var alert: AlertMessage?
    @State private var sentFor: String?

    private var currentKey: String { session.profile?.plan ?? "free" }
    private var current: PlanRow? { plans.first { $0.planKey == currentKey } }

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                currentCard
                GlassSectionTitle(text: "Available plans")
                if !loaded {
                    ProgressView().padding(.vertical, 30)
                }
                ForEach(plans) { plan in planCard(plan) }
                Text("How upgrades work: tap \"Request this plan\" and we'll confirm the price with you by email before anything changes. No automatic charges. To cancel, email support@clipforge.app.")
                    .font(.caption).foregroundStyle(.secondary)
                    .padding(.horizontal, 4)
                NavigationLink {
                    UpgradeRequestView()
                } label: {
                    Label("Apply for a free upgrade", systemImage: "gift")
                        .frame(maxWidth: .infinity)
                }
                .glassButton()
                .controlSize(.large)
            }
            .padding(16)
        }
        .glassBackdrop()
        .navigationTitle("Billing")
        .refreshable { await load() }
        .task { await load() }
        .alert("Request sent", isPresented: Binding(get: { sentFor != nil }, set: { if !$0 { sentFor = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("The team has been notified about \"\(sentFor ?? "")\" and will apply it.")
        }
        .errorAlert($alert)
    }

    private var currentCard: some View {
        HStack(spacing: 14) {
            GlassIcon(systemName: current?.symbol ?? "bolt.fill", size: 48)
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(current?.name ?? (session.profile?.planLabel ?? "Free") + " plan").font(.headline)
                    StatusPill(label: "Current", tint: .brand)
                }
                Text(current?.creditsLabel.nilIfBlank ?? "Your plan's credits")
                    .font(.caption).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            VStack(alignment: .trailing, spacing: 0) {
                Text(String(Int(session.profile?.creditsRemaining ?? 0)))
                    .font(.system(size: 30, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                Text("credits left").font(.caption2).foregroundStyle(.secondary)
            }
        }
        .glassCard(cornerRadius: 22, tint: .brand)
    }

    private func planCard(_ plan: PlanRow) -> some View {
        let isCurrent: Bool = plan.planKey == currentKey
        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                GlassIcon(systemName: plan.symbol, size: 36)
                Spacer()
                if isCurrent {
                    StatusPill(label: "Current", tint: .brand)
                } else if plan.highlighted {
                    StatusPill(label: "Popular", tint: .success)
                }
            }
            Text(plan.name).font(.title3.bold())
            if !plan.tagline.isEmpty {
                Text(plan.tagline).font(.caption).foregroundStyle(.secondary)
            }
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text("$\(Self.price(plan.annualPrice))").font(.system(size: 28, weight: .heavy, design: .rounded))
                Text("/month, billed annually").font(.caption).foregroundStyle(.secondary)
            }
            VStack(alignment: .leading, spacing: 6) {
                ForEach(plan.features.prefix(4), id: \.self) { feature in
                    Label {
                        Text(feature).font(.footnote).foregroundStyle(.secondary)
                    } icon: {
                        Image(systemName: "checkmark").font(.caption.bold()).foregroundStyle(Color.brand)
                    }
                }
            }
            Button {
                request(plan)
            } label: {
                Group {
                    if requesting == plan.planKey {
                        ProgressView()
                    } else {
                        Text(isCurrent ? "Your plan" : "Request this plan")
                    }
                }
                .frame(maxWidth: .infinity)
            }
            .glassButton(prominent: !isCurrent && plan.highlighted)
            .disabled(isCurrent || requesting != nil)
        }
        .glassCard(cornerRadius: 22, tint: isCurrent ? .brand : nil)
    }

    private static func price(_ value: Double) -> String {
        value.rounded() == value ? String(Int(value)) : String(format: "%.2f", value)
    }

    private func load() async {
        struct Response: Decodable { let plans: [PlanRow] }
        do {
            let response: Response = try await API.shared.get("/api/pricing")
            plans = response.plans
        } catch {
            alert = AlertMessage("Couldn't load plans", error)
        }
        await session.refreshProfile()
        loaded = true
    }

    private func request(_ plan: PlanRow) {
        requesting = plan.planKey
        Task {
            do {
                try await API.shared.perform("/api/feedback", body: [
                    "category": "billing",
                    "message": "Upgrade request: please move my account to the \"\(plan.name)\" plan.",
                ])
                sentFor = plan.name
            } catch {
                alert = AlertMessage("Couldn't send the request", error)
            }
            requesting = nil
        }
    }
}

// MARK: - Free upgrade request

/// The website's "Request a free upgrade" form (POST /api/upgrade-requests).
struct UpgradeRequestView: View {
    @State private var firstName = ""
    @State private var lastName = ""
    @State private var email = Auth.auth().currentUser?.email ?? ""
    @State private var phoneCountry = "+1"
    @State private var phoneNumber = ""
    @State private var header = ""
    @State private var planUse = ""
    @State private var otherInfo = ""
    @State private var pickerItem: PhotosPickerItem?
    @State private var attachment: UIImage?
    @State private var history: [MyUpgradeRequest] = []
    @State private var submitting = false
    @State private var alert: AlertMessage?
    @State private var submitted = false

    /// Calling codes the backend accepts (backend/src/routes/upgrade-requests.js).
    private static let countries: [(code: String, label: String)] = [
        ("+1", "USA / Canada"), ("+66", "Thailand"), ("+44", "United Kingdom"), ("+61", "Australia"),
        ("+64", "New Zealand"), ("+81", "Japan"), ("+82", "South Korea"), ("+86", "China"),
        ("+852", "Hong Kong"), ("+853", "Macau"), ("+886", "Taiwan"), ("+65", "Singapore"),
        ("+60", "Malaysia"), ("+62", "Indonesia"), ("+63", "Philippines"), ("+84", "Vietnam"),
        ("+91", "India"), ("+92", "Pakistan"), ("+880", "Bangladesh"), ("+94", "Sri Lanka"),
        ("+95", "Myanmar"), ("+855", "Cambodia"), ("+856", "Laos"), ("+960", "Maldives"),
        ("+7", "Russia / Kazakhstan"), ("+971", "UAE"), ("+966", "Saudi Arabia"), ("+974", "Qatar"),
        ("+973", "Bahrain"), ("+968", "Oman"), ("+962", "Jordan"), ("+961", "Lebanon"),
        ("+963", "Syria"), ("+964", "Iraq"), ("+98", "Iran"), ("+90", "Turkey"),
        ("+49", "Germany"), ("+33", "France"), ("+31", "Netherlands"), ("+34", "Spain"),
        ("+39", "Italy"), ("+41", "Switzerland"), ("+43", "Austria"), ("+48", "Poland"),
        ("+45", "Denmark"), ("+46", "Sweden"), ("+47", "Norway"), ("+20", "Egypt"),
        ("+27", "South Africa"), ("+234", "Nigeria"), ("+254", "Kenya"), ("+233", "Ghana"),
        ("+256", "Uganda"), ("+237", "Cameroon"), ("+221", "Senegal"), ("+220", "Gambia"),
        ("+211", "South Sudan"), ("+213", "Algeria"), ("+216", "Tunisia"), ("+218", "Libya"),
        ("+52", "Mexico"), ("+55", "Brazil"), ("+51", "Peru"), ("+58", "Venezuela"),
        ("+593", "Ecuador"), ("+595", "Paraguay"), ("+598", "Uruguay"), ("+507", "Panama"),
    ]

    private var pending: MyUpgradeRequest? { history.first { $0.status == "pending" } }
    private var approved: Bool { history.contains { $0.status == "approved" } }

    private var canSubmit: Bool {
        !firstName.trimmed.isEmpty && !lastName.trimmed.isEmpty && email.contains("@")
            && phoneNumber.trimmed.range(of: "^[0-9 ()-]{4,20}$", options: .regularExpression) != nil
            && !header.trimmed.isEmpty && !planUse.trimmed.isEmpty && pending == nil
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                Text("Tell us what you're building and why Pro would help. Approved requests get a complimentary subscription.")
                    .font(.subheadline).foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 4)
                if approved {
                    Label("Your upgrade was approved. Pro features are already unlocked.", systemImage: "checkmark.seal.fill")
                        .font(.subheadline).foregroundStyle(Color.success)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .glassCard(tint: .success, padding: 14)
                }
                if let pending {
                    Label("A request is already being reviewed\(pending.createdAt.map { " (submitted \($0.shortDateTime))" } ?? ""). You can send a new one once it's reviewed.",
                          systemImage: "clock")
                        .font(.subheadline)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .glassCard(tint: .orange, padding: 14)
                }
                form
                if !history.isEmpty { historyCard }
            }
            .padding(16)
        }
        .glassBackdrop()
        .navigationTitle("Free upgrade")
        .navigationBarTitleDisplayMode(.inline)
        .task { await loadHistory() }
        .onChange(of: pickerItem) { _, item in Task { await loadAttachment(item) } }
        .alert("Request submitted", isPresented: $submitted) {
            Button("OK", role: .cancel) {}
        } message: { Text("We'll get back to you soon.") }
        .errorAlert($alert)
    }

    private var form: some View {
        VStack(alignment: .leading, spacing: 12) {
            GlassSectionTitle(text: "About you")
            HStack(spacing: 10) {
                field("First name", text: $firstName).textContentType(.givenName)
                field("Last name", text: $lastName).textContentType(.familyName)
            }
            field("Email", text: $email)
                .textContentType(.emailAddress)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
            HStack(spacing: 10) {
                Menu {
                    Picker("Country code", selection: $phoneCountry) {
                        ForEach(Self.countries, id: \.code) { c in Text("\(c.label) (\(c.code))").tag(c.code) }
                    }
                } label: {
                    Text(phoneCountry).font(.body.monospacedDigit()).frame(width: 64, height: 44)
                        .background(Color.black.opacity(0.25), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                }
                field("Phone number", text: $phoneNumber).keyboardType(.phonePad).textContentType(.telephoneNumber)
            }

            GlassSectionTitle(text: "Your request")
            field("Headline (e.g. Podcast clips for my show)", text: $header)
            area("What will you use Pro for?", text: $planUse)
            area("Anything else? (optional)", text: $otherInfo)

            HStack {
                PhotosPicker(selection: $pickerItem, matching: .images) {
                    Label(attachment == nil ? "Attach a screenshot" : "Replace screenshot", systemImage: "photo")
                }
                .glassButton()
                .controlSize(.small)
                if let attachment {
                    Image(uiImage: attachment).resizable().scaledToFill()
                        .frame(width: 40, height: 40)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                    Button { self.attachment = nil; pickerItem = nil } label: { Image(systemName: "xmark.circle.fill") }
                        .foregroundStyle(.secondary)
                        .accessibilityLabel("Remove screenshot")
                }
                Spacer()
            }

            Button(action: submit) {
                Group {
                    if submitting { ProgressView() } else { Text("Submit request") }
                }
                .frame(maxWidth: .infinity)
            }
            .glassButton(prominent: true)
            .controlSize(.large)
            .disabled(!canSubmit || submitting)
        }
        .glassCard(cornerRadius: 22)
    }

    private func field(_ placeholder: String, text: Binding<String>) -> some View {
        TextField(placeholder, text: text)
            .padding(.horizontal, 12)
            .frame(height: 44)
            .background(Color.black.opacity(0.25), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private func area(_ placeholder: String, text: Binding<String>) -> some View {
        TextField(placeholder, text: text, axis: .vertical)
            .lineLimit(3...8)
            .padding(12)
            .background(Color.black.opacity(0.25), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private var historyCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            GlassSectionTitle(text: "Your requests")
            ForEach(history) { r in
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        StatusPill(label: r.status.capitalized, tint: Self.tint(r.status))
                        Spacer()
                        if let at = r.createdAt { Text(at.shortDateTime).font(.caption).foregroundStyle(.secondary) }
                    }
                    if let note = r.adminNote?.nilIfBlank {
                        Text(note).font(.footnote).foregroundStyle(.secondary)
                    }
                }
            }
        }
        .glassCard(cornerRadius: 22)
    }

    private static func tint(_ status: String) -> Color {
        switch status {
        case "approved": return .success
        case "rejected": return .red
        default: return .orange
        }
    }

    // MARK: Data

    private func loadHistory() async {
        struct Response: Decodable { let requests: [MyUpgradeRequest] }
        if let response: Response = try? await API.shared.get("/api/upgrade-requests") {
            history = response.requests
        }
    }

    private func loadAttachment(_ item: PhotosPickerItem?) async {
        guard let item, let data = try? await item.loadTransferable(type: Data.self),
              let image = UIImage(data: data) else { return }
        attachment = image
    }

    /// The assets bucket takes images only, so screenshots go up as JPEG.
    private func uploadAttachment(_ image: UIImage) async throws -> String {
        guard let uid = Auth.auth().currentUser?.uid else { throw APIError.notSignedIn }
        guard let jpeg = image.jpegData(compressionQuality: 0.8) else { throw APIError.badResponse }
        guard jpeg.count < 40 * 1024 * 1024 else {
            throw APIError.server(message: "The screenshot must be under 40 MB.", status: 413)
        }
        let path = "\(uid)/upgrade-\(Int(Date().timeIntervalSince1970 * 1000)).jpg"
        struct Presign: Decodable { let url: String }
        let presign: Presign = try await API.shared.send(
            "/api/uploads/presign", body: ["bucket": "assets", "path": path, "contentType": "image/jpeg"]
        )
        guard let url = URL(string: presign.url) else { throw APIError.badResponse }
        var request = URLRequest(url: url)
        request.httpMethod = "PUT"
        request.setValue("image/jpeg", forHTTPHeaderField: "Content-Type")
        let (_, response) = try await URLSession.shared.upload(for: request, from: jpeg)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else { throw UploadError.failed(status) }
        return path
    }

    private func submit() {
        submitting = true
        Task {
            do {
                var body: [String: Any] = [
                    "first_name": firstName.trimmed,
                    "last_name": lastName.trimmed,
                    "email": email.trimmed,
                    "phone_country": phoneCountry,
                    "phone_number": phoneNumber.trimmed,
                    "header": header.trimmed,
                    "plan_use": planUse.trimmed,
                ]
                if let other = otherInfo.trimmed.nilIfBlank { body["other_info"] = other }
                if let attachment { body["attachment_path"] = try await uploadAttachment(attachment) }
                try await API.shared.perform("/api/upgrade-requests", body: body)
                header = ""
                planUse = ""
                otherInfo = ""
                phoneNumber = ""
                attachment = nil
                pickerItem = nil
                submitted = true
                await loadHistory()
            } catch {
                alert = AlertMessage("Couldn't submit the request", error)
            }
            submitting = false
        }
    }
}
