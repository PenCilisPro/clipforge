import SwiftUI

/// Publishing calendar (the website's Calendar page): a month grid of
/// scheduled posts, the selected day's posts below it, cancel / reschedule,
/// and quick-schedule on a day.
struct CalendarView: View {
    @State private var posts: [ScheduledPost] = []
    @State private var loaded = false
    @State private var month: Date = Calendar.current.dateInterval(of: .month, for: Date())?.start ?? Date()
    @State private var selectedDay: Date = Calendar.current.startOfDay(for: Date())
    @State private var scheduleDay: ScheduleDay?
    @State private var reschedule: ScheduledPost?
    @State private var busyId: String?
    @State private var alert: AlertMessage?

    struct ScheduleDay: Identifiable {
        let date: Date
        var id: Date { date }
    }

    private let calendar = Calendar.current
    private let columns = Array(repeating: GridItem(.flexible(), spacing: 6), count: 7)

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    monthHeader
                    monthGrid
                    dayDetail
                }
                .padding(16)
            }
            .glassBackdrop()
            .navigationTitle("Calendar")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { scheduleDay = ScheduleDay(date: selectedDay) } label: {
                        Image(systemName: "plus")
                    }
                    .accessibilityLabel("Schedule a post")
                }
            }
            .refreshable { await load() }
            .task { await poll() }
            .sheet(item: $scheduleDay) { day in
                ScheduleSheet(clip: nil, presetDate: day.date) { Task { await load() } }
            }
            .sheet(item: $reschedule) { post in
                RescheduleSheet(post: post) { Task { await load() } }
                    .presentationDetents([.medium])
            }
            .errorAlert($alert)
        }
    }

    // MARK: Month

    private var monthHeader: some View {
        HStack {
            Button { shiftMonth(-1) } label: { Image(systemName: "chevron.left").frame(width: 32, height: 32) }
                .glassButton()
                .accessibilityLabel("Previous month")
            Spacer()
            Text(month.formatted(.dateTime.month(.wide).year()))
                .font(.headline)
            Spacer()
            Button { shiftMonth(1) } label: { Image(systemName: "chevron.right").frame(width: 32, height: 32) }
                .glassButton()
                .accessibilityLabel("Next month")
        }
    }

    private var monthGrid: some View {
        let days: [Date] = gridDays
        return VStack(spacing: 8) {
            HStack(spacing: 6) {
                ForEach(weekdaySymbols, id: \.self) { d in
                    Text(d).font(.caption2.weight(.semibold)).foregroundStyle(.secondary).frame(maxWidth: .infinity)
                }
            }
            LazyVGrid(columns: columns, spacing: 6) {
                ForEach(days, id: \.self) { day in
                    dayCell(day)
                }
            }
        }
        .glassCard(cornerRadius: 22, padding: 12)
    }

    private func dayCell(_ day: Date) -> some View {
        let inMonth: Bool = calendar.isDate(day, equalTo: month, toGranularity: .month)
        let isToday: Bool = calendar.isDateInToday(day)
        let isSelected: Bool = calendar.isDate(day, inSameDayAs: selectedDay)
        let dayPosts: [ScheduledPost] = posts(on: day)
        let numberColor: Color = isToday ? Color.brand : (inMonth ? Color.primary : Color.secondary)
        return Button { selectedDay = day } label: {
            VStack(spacing: 4) {
                Text("\(calendar.component(.day, from: day))")
                    .font(.system(size: 14, weight: isToday ? .bold : .medium))
                    .foregroundStyle(numberColor)
                HStack(spacing: 2) {
                    ForEach(dayPosts.prefix(3)) { post in
                        Circle().fill(post.statusTint).frame(width: 5, height: 5)
                    }
                }
                .frame(height: 5)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(isSelected ? Color.brand.opacity(0.22) : Color.clear,
                        in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous)
                .strokeBorder(isSelected ? Color.brand : Color.clear, lineWidth: 1))
            .opacity(inMonth ? 1 : 0.4)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(day.formatted(date: .complete, time: .omitted)), \(dayPosts.count) posts")
    }

    // MARK: Day

    private var dayDetail: some View {
        let dayPosts: [ScheduledPost] = posts(on: selectedDay)
        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(selectedDay.formatted(.dateTime.weekday(.wide).month().day()))
                    .font(.headline)
                Spacer()
                if selectedDay >= calendar.startOfDay(for: Date()) {
                    Button { scheduleDay = ScheduleDay(date: selectedDay) } label: {
                        Label("Schedule", systemImage: "plus")
                    }
                    .glassButton(prominent: true)
                    .controlSize(.small)
                }
            }
            if !loaded {
                ProgressView().frame(maxWidth: .infinity)
            } else if dayPosts.isEmpty {
                Text("Nothing scheduled this day.")
                    .font(.subheadline).foregroundStyle(.secondary)
            } else {
                ForEach(dayPosts) { post in postRow(post) }
            }
        }
        .glassCard(cornerRadius: 22)
    }

    private func postRow(_ post: ScheduledPost) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                GlassIcon(systemName: post.platformValue?.icon ?? "paperplane", tint: post.platformValue?.tint ?? .brand, size: 34)
                VStack(alignment: .leading, spacing: 2) {
                    Text(post.clipTitle?.nilIfBlank ?? "Clip").font(.subheadline.weight(.semibold)).lineLimit(1)
                    Text("\(post.platformLabel) · \(post.scheduledTime.formatted(date: .omitted, time: .shortened))")
                        .font(.caption).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                StatusPill(label: post.status.capitalized, tint: post.statusTint, spinning: post.status == "publishing")
            }
            if let error = post.errorMessage?.nilIfBlank {
                Text(error).font(.caption).foregroundStyle(.red)
            }
            if post.status == "scheduled" {
                HStack(spacing: 8) {
                    Button("Reschedule") { reschedule = post }
                        .glassButton()
                    Button("Cancel post", role: .destructive) { cancel(post) }
                        .glassButton()
                    if busyId == post.id { ProgressView() }
                }
                .controlSize(.small)
                .disabled(busyId != nil)
            }
        }
        .padding(12)
        .background(Color.black.opacity(0.2), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    // MARK: Helpers

    private var weekdaySymbols: [String] {
        let symbols = calendar.veryShortStandaloneWeekdaySymbols
        let first = calendar.firstWeekday - 1
        return Array(symbols[first...] + symbols[..<first])
    }

    /// Whole weeks covering the month.
    private var gridDays: [Date] {
        guard let interval = calendar.dateInterval(of: .month, for: month),
              let firstWeek = calendar.dateInterval(of: .weekOfMonth, for: interval.start),
              let lastWeek = calendar.dateInterval(of: .weekOfMonth, for: interval.end.addingTimeInterval(-1))
        else { return [] }
        var days: [Date] = []
        var day = firstWeek.start
        while day < lastWeek.end {
            days.append(day)
            day = calendar.date(byAdding: .day, value: 1, to: day) ?? lastWeek.end
        }
        return days
    }

    private func posts(on day: Date) -> [ScheduledPost] {
        posts.filter { calendar.isDate($0.scheduledTime, inSameDayAs: day) }
    }

    private func shiftMonth(_ delta: Int) {
        month = calendar.date(byAdding: .month, value: delta, to: month) ?? month
    }

    private func load() async {
        struct Response: Decodable { let posts: [ScheduledPost] }
        do {
            let response: Response = try await API.shared.get("/api/schedule")
            posts = response.posts
        } catch {
            if !loaded { alert = AlertMessage("Couldn't load the calendar", error) }
        }
        loaded = true
    }

    /// The website refreshes on database changes; here, every 20 s while a
    /// post is publishing (statuses change server-side), else on pull.
    private func poll() async {
        await load()
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(20))
            if posts.contains(where: { $0.status == "publishing" || ($0.status == "scheduled" && $0.scheduledTime < Date()) }) {
                await load()
            }
        }
    }

    private func cancel(_ post: ScheduledPost) {
        busyId = post.id
        Task {
            do {
                try await API.shared.perform("/api/schedule/\(post.id)", method: "PATCH", body: ["action": "cancel"])
                await load()
            } catch {
                alert = AlertMessage("Couldn't cancel the post", error)
            }
            busyId = nil
        }
    }
}

private struct RescheduleSheet: View {
    let post: ScheduledPost
    let onDone: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var date: Date
    @State private var saving = false
    @State private var alert: AlertMessage?

    init(post: ScheduledPost, onDone: @escaping () -> Void) {
        self.post = post
        self.onDone = onDone
        _date = State(initialValue: max(post.scheduledTime, Date().addingTimeInterval(300)))
    }

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 16) {
                Text(post.clipTitle?.nilIfBlank ?? "Clip").font(.headline)
                DatePicker("New time", selection: $date, in: Date()..., displayedComponents: [.date, .hourAndMinute])
                    .datePickerStyle(.compact)
                Spacer()
            }
            .padding(20)
            .navigationTitle("Reschedule")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    if saving { ProgressView() } else { Button("Save", action: save).fontWeight(.semibold) }
                }
            }
            .errorAlert($alert)
        }
    }

    private func save() {
        saving = true
        Task {
            do {
                try await API.shared.perform("/api/schedule/\(post.id)", method: "PATCH",
                                             body: ["scheduled_time_utc": ISO8601DateFormatter().string(from: date)])
                onDone()
                dismiss()
            } catch {
                alert = AlertMessage("Couldn't reschedule", error)
            }
            saving = false
        }
    }
}
