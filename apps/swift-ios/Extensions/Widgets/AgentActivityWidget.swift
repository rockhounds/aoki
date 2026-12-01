import ActivityKit
import SwiftUI
import WidgetKit

struct AokiTaskLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: LiveActivityAttributes.self) { context in
            AokiLiveActivityLockScreenView(context: context)
                .activityBackgroundTint(Color(uiColor: .systemBackground))
                .activitySystemActionForegroundColor(Color(uiColor: .label))
                .widgetURL(AokiActivityPresentation(state: context.state, isStale: context.isStale).deepLinkURL)
        } dynamicIsland: { context in
            let presentation = AokiActivityPresentation(state: context.state, isStale: context.isStale)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Text("Aoki")
                        .font(.system(size: 14, weight: .black, design: .rounded))
                        .foregroundStyle(presentation.tint)
                        .padding(.leading, 4)
                }

                DynamicIslandExpandedRegion(.trailing) {
                    Label(presentation.shortStatus, systemImage: presentation.phase.systemImage)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(presentation.tint)
                        .lineLimit(1)
                        .padding(.trailing, 4)
                }

                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 5) {
                        ForEach(presentation.rows.prefix(3)) { row in
                            AokiLiveActivityRow(row: row)
                        }
                        if presentation.rows.isEmpty {
                            Text(presentation.subtitle)
                                .font(.system(size: 12, weight: .medium))
                                .foregroundStyle(.secondary)
                                .lineLimit(2)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 8)
                    .padding(.bottom, 2)
                }
            } compactLeading: {
                Text("Aoki")
                    .font(.system(size: 11, weight: .black, design: .rounded))
                    .foregroundStyle(presentation.tint)
            } compactTrailing: {
                Image(systemName: presentation.phase.systemImage)
                    .foregroundStyle(presentation.tint)
            } minimal: {
                Image(systemName: presentation.phase.systemImage)
                    .foregroundStyle(presentation.tint)
            }
            .widgetURL(presentation.deepLinkURL)
            .keylineTint(presentation.tint)
        }
    }
}

private struct AokiLiveActivityLockScreenView: View {
    let context: ActivityViewContext<LiveActivityAttributes>

    private var presentation: AokiActivityPresentation {
        AokiActivityPresentation(state: context.state, isStale: context.isStale)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack(spacing: 8) {
                Text("Aoki")
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(.primary)
                Spacer(minLength: 8)
                Label(presentation.shortStatus, systemImage: presentation.phase.systemImage)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(presentation.tint)
                    .lineLimit(1)
            }

            if presentation.rows.isEmpty {
                Text(presentation.subtitle)
                    .font(.system(size: 15, weight: .medium))
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            } else {
                ForEach(presentation.rows.prefix(4)) { row in
                    AokiLiveActivityRow(row: row)
                }
            }
        }
        .padding(15)
    }
}

private struct AokiLiveActivityRow: View {
    let row: AokiRelayAgentActivityAggregateRow

    var body: some View {
        HStack(spacing: 7) {
            Image(systemName: row.phase.systemImage)
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(row.phase.tint)
                .frame(width: 14)
            Text(row.threadTitle)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(.primary)
                .lineLimit(1)
            Text(row.projectTitle)
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(.secondary)
                .lineLimit(1)
            Spacer(minLength: 6)
            Text(row.status)
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(row.phase.tint)
                .lineLimit(1)
        }
    }
}

private struct AokiActivityPresentation {
    let aggregate: AokiRelayAgentActivityAggregateState?
    let isStale: Bool

    init(state: LiveActivityAttributes.ContentState, isStale: Bool) {
        self.isStale = isStale
        aggregate = state.aggregate?.presented(isStale: isStale)
    }

    var rows: [AokiRelayAgentActivityAggregateRow] {
        aggregate?.attentionFirstActivities ?? []
    }

    var phase: AokiAgentActivityPhase {
        rows.first?.phase ?? .stale
    }

    var tint: Color { phase.tint }

    var shortStatus: String {
        if let row = rows.first(where: {
            $0.phase == .waitingForApproval || $0.phase == .waitingForInput
        }) {
            return row.phase == .waitingForApproval ? "Approval" : "Input"
        }
        guard let aggregate else { return "Updating" }
        if rows.contains(where: { $0.phase == .stale }) || (isStale && rows.isEmpty) { return "Out of date" }
        if aggregate.activeCount > 0 {
            return "\(aggregate.activeCount) active"
        }
        return rows.contains(where: { $0.phase == .failed }) ? "Failed" : "Done"
    }

    var subtitle: String {
        aggregate?.subtitle ?? "Waiting for the latest task status."
    }

    var deepLinkURL: URL? {
        rows.first?.nativeDeepLinkURL
    }
}

extension AokiAgentActivityPhase {
    var tint: Color {
        switch self {
        case .starting, .running:
            Color(uiColor: .systemBlue)
        case .waitingForApproval:
            Color(uiColor: .systemOrange)
        case .waitingForInput:
            Color(uiColor: .systemIndigo)
        case .completed:
            Color(uiColor: .systemGreen)
        case .failed:
            Color(uiColor: .systemRed)
        case .stale:
            Color.secondary
        }
    }
}
