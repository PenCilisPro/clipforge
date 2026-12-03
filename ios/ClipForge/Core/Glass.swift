import SwiftUI

// Liquid Glass with a fallback.
//
// iOS 26 (built with Xcode 26 / Swift 6.2+): the real `glassEffect` and glass
// button styles. Older iOS, or an older Xcode: frosted material with a hairline
// edge, which reads as the same design. `#if compiler(>=6.2)` keeps the
// project building on Xcode 16, where the iOS 26 symbols don't exist.

extension View {
    /// A glass panel, the building block for cards and bars.
    @ViewBuilder
    func glassCard(cornerRadius: CGFloat = 20, tint: Color? = nil, padding: CGFloat? = 16) -> some View {
        let padded = self.padding(padding ?? 0)
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            padded.glassEffect(Glass.regular.tint(tint?.opacity(0.25)), in: .rect(cornerRadius: cornerRadius))
        } else {
            padded.modifier(FrostedFallback(cornerRadius: cornerRadius, tint: tint))
        }
        #else
        padded.modifier(FrostedFallback(cornerRadius: cornerRadius, tint: tint))
        #endif
    }

    /// Capsule-shaped glass for chips, badges and small controls.
    @ViewBuilder
    func glassCapsule(tint: Color? = nil) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            self.glassEffect(Glass.regular.tint(tint?.opacity(0.35)).interactive(), in: .capsule)
        } else {
            self.modifier(FrostedCapsuleFallback(tint: tint))
        }
        #else
        self.modifier(FrostedCapsuleFallback(tint: tint))
        #endif
    }

    /// A round tinted glass button face (the tab bar's Create button).
    @ViewBuilder
    func glassOrb(tint: Color) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            self.glassEffect(Glass.regular.tint(tint).interactive(), in: .circle)
        } else {
            self.modifier(OrbFallback(tint: tint))
        }
        #else
        self.modifier(OrbFallback(tint: tint))
        #endif
    }

    /// Glass button style. `prominent` is the orange call-to-action.
    @ViewBuilder
    func glassButton(prominent: Bool = false) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            if prominent {
                self.buttonStyle(.glassProminent).tint(Color.brand)
            } else {
                self.buttonStyle(.glass)
            }
        } else {
            self.legacyGlassButton(prominent: prominent)
        }
        #else
        self.legacyGlassButton(prominent: prominent)
        #endif
    }

    @ViewBuilder
    private func legacyGlassButton(prominent: Bool) -> some View {
        if prominent {
            self.buttonStyle(.borderedProminent).tint(Color.brand)
        } else {
            self.buttonStyle(.bordered).tint(Color.white)
        }
    }

    /// Screen background with soft orange light, so glass has something to
    /// refract. Flat black makes Liquid Glass look like plain grey.
    func glassBackdrop() -> some View {
        self.background(GlassBackdrop().ignoresSafeArea())
    }
}

private struct FrostedFallback: ViewModifier {
    let cornerRadius: CGFloat
    let tint: Color?

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        content
            .background(.ultraThinMaterial, in: shape)
            .background((tint ?? Color.clear).opacity(0.12), in: shape)
            .overlay(shape.strokeBorder(Color.white.opacity(0.10), lineWidth: 0.5))
    }
}

private struct FrostedCapsuleFallback: ViewModifier {
    let tint: Color?

    func body(content: Content) -> some View {
        content
            .background(.ultraThinMaterial, in: Capsule())
            .background((tint ?? Color.clear).opacity(0.18), in: Capsule())
            .overlay(Capsule().strokeBorder(Color.white.opacity(0.12), lineWidth: 0.5))
    }
}

private struct OrbFallback: ViewModifier {
    let tint: Color

    func body(content: Content) -> some View {
        content
            .background(
                Circle().fill(LinearGradient(colors: [tint.opacity(0.95), tint],
                                             startPoint: .top, endPoint: .bottom))
            )
            .overlay(Circle().strokeBorder(Color.white.opacity(0.35), lineWidth: 0.5))
    }
}

struct GlassBackdrop: View {
    var body: some View {
        ZStack {
            Color.appBackground
            RadialGradient(colors: [Color.brand.opacity(0.32), .clear],
                           center: .topLeading, startRadius: 10, endRadius: 420)
            RadialGradient(colors: [Color(red: 1, green: 0.55, blue: 0.2).opacity(0.18), .clear],
                           center: .bottomTrailing, startRadius: 10, endRadius: 480)
        }
    }
}

/// Section header used on the glass screens.
struct GlassSectionTitle: View {
    let text: String

    var body: some View {
        Text(text.uppercased())
            .font(.system(size: 12, weight: .semibold))
            .kerning(0.6)
            .foregroundStyle(.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 4)
    }
}

/// Icon in a tinted rounded square, like the web cards' header icons.
struct GlassIcon: View {
    let systemName: String
    var tint: Color = .brand
    var size: CGFloat = 40

    var body: some View {
        Image(systemName: systemName)
            .font(.system(size: size * 0.45, weight: .semibold))
            .foregroundStyle(tint)
            .frame(width: size, height: size)
            .background(tint.opacity(0.15), in: RoundedRectangle(cornerRadius: size * 0.28, style: .continuous))
    }
}

/// Big number + label, the web dashboard's stat cards.
struct GlassStat: View {
    let icon: String
    let label: String
    let value: String

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            GlassIcon(systemName: icon, size: 32)
            Text(value).font(.system(size: 26, weight: .heavy, design: .rounded)).monospacedDigit()
            Text(label).font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassCard(cornerRadius: 18, padding: 14)
    }
}
