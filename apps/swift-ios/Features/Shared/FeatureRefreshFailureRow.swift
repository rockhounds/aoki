import SwiftUI

struct FeatureRefreshFailureRow: View {
    let message: String
    let retry: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "exclamationmark.circle")
                .foregroundStyle(AokiColors.warning)
            Text(message)
                .font(AokiTypography.supporting)
                .foregroundStyle(AokiColors.textSecondary)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button("Retry", action: retry)
                .font(AokiTypography.control.weight(.semibold))
        }
        .accessibilityElement(children: .contain)
    }
}
