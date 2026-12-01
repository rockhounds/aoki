import SwiftUI

enum ProviderInstanceDisplay {
    static func name(instanceID: String, driver: String, displayName: String?) -> String {
        let brand = UsageLimitsPresentation.providerLabel(driver: driver)
        let trimmed = displayName?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let trimmed, !trimmed.isEmpty, trimmed != brand { return trimmed }
        if instanceID != driver {
            let label = instanceID
                .replacingOccurrences(of: "([a-z])([A-Z])", with: "$1 $2", options: .regularExpression)
                .replacingOccurrences(of: "[_-]+", with: " ", options: .regularExpression)
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .split(whereSeparator: \.isWhitespace)
                .map { $0.prefix(1).uppercased() + $0.dropFirst() }
                .joined(separator: " ")
            if !label.isEmpty { return label }
        }
        if let trimmed, !trimmed.isEmpty { return trimmed }
        return brand
    }

    static func initials(_ name: String) -> String {
        let words = name.replacingOccurrences(of: "[_-]+", with: " ", options: .regularExpression)
            .split(whereSeparator: \.isWhitespace)
        if words.count == 1 { return String(words[0].prefix(2)).uppercased() }
        return words.prefix(2).compactMap(\.first).map(String.init).joined().uppercased()
    }

    static func accentColor(_ value: String?) -> String? {
        guard let value = value?.trimmingCharacters(in: .whitespacesAndNewlines),
              value.range(of: "^#[0-9a-fA-F]{6}$", options: .regularExpression) != nil else { return nil }
        return value
    }

    static func badgeColors(_ value: String?) -> (foreground: Color, background: Color) {
        guard let value = accentColor(value),
              let rgb = UInt32(value.dropFirst(), radix: 16) else { return (.white, Color(white: 0.3)) }

        let red = Double(rgb >> 16) / 255
        let green = Double((rgb >> 8) & 255) / 255
        let blue = Double(rgb & 255) / 255
        func linear(_ channel: Double) -> Double {
            channel <= 0.04045 ? channel / 12.92 : pow((channel + 0.055) / 1.055, 2.4)
        }
        let luminance = 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
        let blackContrast = (luminance + 0.05) / 0.05
        let whiteContrast = 1.05 / (luminance + 0.05)
        return (blackContrast >= whiteContrast ? .black : .white, Color(red: red, green: green, blue: blue))
    }
}

struct ProviderAccountBadge: Equatable {
    let initials: String
    let accentColor: String?
}

enum ProviderBrand: String {
    case openAI = "ProviderOpenAI"
    case claude = "ProviderClaude"
    case cursor = "ProviderCursor"
    case grok = "ProviderGrok"
    case openCode = "ProviderOpenCode"
    case antigravity = "ProviderAntigravity"

    static func resolve(
        driver: String,
        providerID: String,
        providerName: String = ""
    ) -> ProviderBrand? {
        for value in [driver, providerID, providerName] {
            let normalized = value
                .lowercased()
                .filter(\.isLetter)
            switch normalized {
            case "codex", "codexcli", "openai", "openaicodex":
                return .openAI
            case "anthropic", "anthropicclaude", "claudeagent", "claude", "claudecode":
                return .claude
            case "cursor", "cursoragent":
                return .cursor
            case "grok", "xai", "xaigrok":
                return .grok
            case "opencode":
                return .openCode
            case "antigravity", "googleantigravity":
                return .antigravity
            default:
                continue
            }
        }
        return nil
    }

    var usesTemplateRendering: Bool {
        switch self {
        case .openAI, .cursor, .grok: true
        case .claude, .openCode, .antigravity: false
        }
    }
}

/// Displays the same provider artwork used by the web and marketing surfaces.
/// Unknown provider instances retain a compact initial so custom adapters remain legible.
struct ProviderIcon: View {
    let driver: String
    let providerID: String
    let fallbackName: String
    let size: CGFloat
    var accountBadge: ProviderAccountBadge? = nil

    var body: some View {
        Group {
            if let brand = ProviderBrand.resolve(
                driver: driver,
                providerID: providerID,
                providerName: fallbackName
            ) {
                Image(brand.rawValue)
                    .resizable()
                    .renderingMode(brand.usesTemplateRendering ? .template : .original)
                    .foregroundStyle(AokiColors.textSecondary)
                    .scaledToFit()
            } else {
                Text(fallbackInitial)
                    .font(.system(size: max(9, size * 0.44), weight: .bold))
                    .foregroundStyle(AokiColors.textPrimary)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(
                        AokiColors.surfaceRaised,
                        in: RoundedRectangle(cornerRadius: max(4, size * 0.22))
                    )
            }
        }
        .frame(width: size, height: size)
        .overlay(alignment: .bottomTrailing) {
            if let accountBadge {
                let colors = ProviderInstanceDisplay.badgeColors(accountBadge.accentColor)
                Text(accountBadge.initials)
                    .font(.system(size: max(8, size * 0.45), weight: .bold))
                    .foregroundStyle(colors.foreground)
                    .padding(.horizontal, 2)
                    .frame(minWidth: 12, minHeight: 12)
                    .background(colors.background, in: RoundedRectangle(cornerRadius: 3))
                    .overlay {
                        RoundedRectangle(cornerRadius: 3).stroke(AokiColors.background, lineWidth: 1)
                    }
                    .offset(x: 5, y: 5)
            }
        }
        .accessibilityHidden(true)
    }

    private var fallbackInitial: String {
        fallbackName.trimmingCharacters(in: .whitespacesAndNewlines)
            .first
            .map { String($0).uppercased() } ?? "?"
    }
}
