import UIKit
import SwiftUI

extension Color {
    static let brand = Color(red: 1.0, green: 0x5D / 255, blue: 0x1C / 255)
    static let brandSoft = Color.brand.opacity(0.15)
    static let appBackground = Color(red: 0x0A / 255, green: 0x0A / 255, blue: 0x0A / 255)
    static let surface = Color(white: 0.086)
    static let surfaceHigh = Color(white: 0.125)
    static let success = Color(red: 0x3D / 255, green: 0xD6 / 255, blue: 0x8C / 255)

    /// "#RRGGBB" → Color. Falls back to white.
    init(hex: String) {
        let s = hex.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: "#", with: "")
        let value: UInt64 = s.count == 6 ? (UInt64(s, radix: 16) ?? 0xFFFFFF) : 0xFFFFFF
        self.init(
            red: Double((value >> 16) & 0xFF) / 255,
            green: Double((value >> 8) & 0xFF) / 255,
            blue: Double(value & 0xFF) / 255
        )
    }

    /// Color → "#RRGGBB" for the API (which only accepts 6-digit hex).
    var hexString: String {
        let ui = UIColor(self)
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        ui.getRed(&r, green: &g, blue: &b, alpha: &a)
        let clamp = { (v: CGFloat) in Int((min(max(v, 0), 1) * 255).rounded()) }
        return String(format: "#%02X%02X%02X", clamp(r), clamp(g), clamp(b))
    }
}

struct StatusPill: View {
    let label: String
    var tint: Color = .secondary
    var spinning = false

    var body: some View {
        HStack(spacing: 4) {
            if spinning { ProgressView().controlSize(.mini).tint(tint) }
            Text(label).font(.caption.weight(.semibold))
        }
        .foregroundStyle(tint)
        .padding(.horizontal, 8)
        .padding(.vertical, 3)
        .background(tint.opacity(0.15), in: Capsule())
    }
}

struct PrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, minHeight: 50)
            .background(Color.brand, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .opacity(isEnabled ? (configuration.isPressed ? 0.75 : 1) : 0.4)
    }
}

extension View {
    /// Surface card used across the app.
    func card(padding: CGFloat = 16) -> some View {
        self.padding(padding)
            .background(Color.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    }
}

/// A user-facing error shown in an alert.
struct AlertMessage: Identifiable {
    let id = UUID()
    let title: String
    let message: String

    init(_ title: String, _ error: Error) {
        self.title = title
        self.message = error.localizedDescription
    }

    init(title: String, message: String) {
        self.title = title
        self.message = message
    }
}

extension View {
    func errorAlert(_ alert: Binding<AlertMessage?>) -> some View {
        self.alert(item: alert) { a in
            Alert(title: Text(a.title), message: Text(a.message), dismissButton: .default(Text("OK")))
        }
    }
}
