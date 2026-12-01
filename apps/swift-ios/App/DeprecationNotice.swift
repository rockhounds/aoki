// SPDX-FileCopyrightText: 2026 Aoki contributors
// SPDX-License-Identifier: MIT

import SwiftUI

struct DeprecationNotice: View {
    let onDismiss: () -> Void

    private static let mobileGuide = URL(
        string: "https://github.com/rockhounds/aoki/tree/main/apps/mobile#readme"
    )!

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("This app is no longer supported")
                    .font(.largeTitle.weight(.bold))
                    .foregroundStyle(AokiColors.textPrimary)
                    .accessibilityAddTraits(.isHeader)
                Text("Aoki’s mobile app for iPhone and iPad will receive new features and fixes.")
                    .font(AokiTypography.threadBody)
                    .foregroundStyle(AokiColors.textSecondary)
                Text("Pair your computer again in the new app. Your threads stay on your computer.")
                    .font(AokiTypography.threadBody)
                    .foregroundStyle(AokiColors.textSecondary)
                Link(destination: Self.mobileGuide) {
                    Text("Open the Aoki mobile guide")
                        .font(.body.weight(.semibold))
                        .frame(maxWidth: .infinity, minHeight: 50)
                }
                .buttonStyle(.borderedProminent)
                .tint(AokiColors.primaryAction)
                .foregroundStyle(AokiColors.primaryActionForeground)
                .accessibilityIdentifier("deprecation-open-mobile-guide")
                Button("Not now", action: onDismiss)
                    .font(.body)
                    .foregroundStyle(AokiColors.textSecondary)
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .accessibilityIdentifier("deprecation-dismiss")
            }
            .padding(24)
            .frame(maxWidth: 520)
            .frame(maxWidth: .infinity)
        }
        .background(AokiColors.background.ignoresSafeArea())
        .interactiveDismissDisabled()
    }
}
