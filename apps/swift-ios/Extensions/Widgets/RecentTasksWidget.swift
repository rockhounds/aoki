import SwiftUI
import WidgetKit

private struct AokiTaskWidgetEntry: TimelineEntry {
    var date: Date
    var snapshot: AokiTaskWidgetSnapshot
}

private struct AokiTaskWidgetProvider: TimelineProvider {
    func placeholder(in _: Context) -> AokiTaskWidgetEntry {
        AokiTaskWidgetEntry(date: Date(), snapshot: .preview)
    }

    func getSnapshot(in context: Context, completion: @escaping (AokiTaskWidgetEntry) -> Void) {
        let snapshot = context.isPreview ? AokiTaskWidgetSnapshot.preview : AokiTaskWidgetSnapshotStore.load()
        completion(AokiTaskWidgetEntry(date: Date(), snapshot: snapshot))
    }

    func getTimeline(in _: Context, completion: @escaping (Timeline<AokiTaskWidgetEntry>) -> Void) {
        let now = Date()
        let entry = AokiTaskWidgetEntry(date: now, snapshot: AokiTaskWidgetSnapshotStore.load())
        completion(Timeline(entries: [entry], policy: .after(now.addingTimeInterval(15 * 60))))
    }
}

struct AokiRecentTasksWidget: Widget {
    private let kind = "T3RecentTasksWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: AokiTaskWidgetProvider()) { entry in
            AokiTaskWidgetView(entry: entry)
                .containerBackground(Color(uiColor: .systemBackground), for: .widget)
        }
        .configurationDisplayName("Aoki Tasks")
        .description("See active and recent Aoki tasks at a glance.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    }
}

private struct AokiTaskWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: AokiTaskWidgetEntry

    var body: some View {
        switch family {
        case .systemMedium:
            mediumView
        case .accessoryRectangular:
            accessoryView
        default:
            smallView
        }
    }

    private var orderedTasks: [AokiRelayAgentActivityAggregateRow] {
        entry.snapshot.tasks.sorted { left, right in
            let leftPriority = left.phase.widgetPriority
            let rightPriority = right.phase.widgetPriority
            return leftPriority == rightPriority
                ? left.updatedAt > right.updatedAt
                : leftPriority < rightPriority
        }
    }

    private var smallView: some View {
        VStack(alignment: .leading, spacing: 8) {
            header
            Spacer(minLength: 0)
            if let task = orderedTasks.first {
                Link(destination: task.nativeDeepLinkURL ?? AokiWidgetURLs.newTask) {
                    VStack(alignment: .leading, spacing: 5) {
                        Label(task.status, systemImage: task.phase.systemImage)
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(task.phase.tint)
                            .lineLimit(1)
                        Text(task.threadTitle)
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(.primary)
                            .lineLimit(2)
                        Text(task.projectTitle)
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                }
            } else {
                emptyState
            }
        }
        .widgetURL(orderedTasks.first?.nativeDeepLinkURL ?? AokiWidgetURLs.newTask)
    }

    private var mediumView: some View {
        VStack(alignment: .leading, spacing: 8) {
            header
            if orderedTasks.isEmpty {
                Spacer(minLength: 0)
                emptyState
                Spacer(minLength: 0)
            } else {
                ForEach(Array(orderedTasks.prefix(3).enumerated()), id: \.element.id) { index, task in
                    Link(destination: task.nativeDeepLinkURL ?? AokiWidgetURLs.newTask) {
                        HStack(spacing: 8) {
                            Image(systemName: task.phase.systemImage)
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(task.phase.tint)
                                .frame(width: 15)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(task.threadTitle)
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundStyle(.primary)
                                    .lineLimit(1)
                                Text(task.projectTitle)
                                    .font(.system(size: 10, weight: .medium))
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                            }
                            Spacer(minLength: 6)
                            Text(task.status)
                                .font(.system(size: 10, weight: .semibold))
                                .foregroundStyle(task.phase.tint)
                                .lineLimit(1)
                        }
                    }
                    if index < min(orderedTasks.count, 3) - 1 {
                        Divider()
                    }
                }
            }
        }
    }

    private var accessoryView: some View {
        Group {
            if let task = orderedTasks.first {
                VStack(alignment: .leading, spacing: 2) {
                    Label(task.status, systemImage: task.phase.systemImage)
                        .font(.caption.weight(.semibold))
                    Text(task.threadTitle)
                        .font(.caption2.weight(.medium))
                        .lineLimit(1)
                }
            } else {
                Label("New task", systemImage: "square.and.pencil")
                    .font(.caption.weight(.semibold))
            }
        }
        .widgetURL(orderedTasks.first?.nativeDeepLinkURL ?? AokiWidgetURLs.newTask)
    }

    private var header: some View {
        HStack(spacing: 6) {
            Text("Aoki")
                .font(.system(size: 14, weight: .black, design: .rounded))
                .foregroundStyle(.primary)
            Text("Code")
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(.secondary)
            Spacer(minLength: 6)
            Link(destination: AokiWidgetURLs.newTask) {
                Image(systemName: "square.and.pencil")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(.primary)
            }
            .accessibilityLabel("New task")
        }
    }

    private var emptyState: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Ready for a task")
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(.primary)
            Text("Tap to start in Aoki")
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(.secondary)
        }
    }
}

private enum AokiWidgetURLs {
    static let newTask = URL(string: "\(AokiSharedContainer.urlScheme)://new-task")!
}

private extension AokiAgentActivityPhase {
    var widgetPriority: Int {
        switch self {
        case .waitingForApproval, .waitingForInput: 0
        case .failed: 1
        case .starting, .running: 2
        case .completed, .stale: 3
        }
    }
}

private extension AokiTaskWidgetSnapshot {
    static let preview = AokiTaskWidgetSnapshot(
        updatedAt: "2026-08-01T12:00:00.000Z",
        tasks: [
            AokiRelayAgentActivityAggregateRow(
                environmentId: "preview",
                threadId: "one",
                projectTitle: "aoki",
                threadTitle: "Polish native task list",
                modelTitle: "GPT-5.6 Sol",
                phase: .running,
                status: "Working",
                updatedAt: "2026-08-01T12:00:00.000Z",
                deepLink: "/preview/one"
            ),
            AokiRelayAgentActivityAggregateRow(
                environmentId: "preview",
                threadId: "two",
                projectTitle: "uploadthing",
                threadTitle: "Review multipart recovery",
                modelTitle: "Claude Opus 5",
                phase: .waitingForApproval,
                status: "Approval",
                updatedAt: "2026-08-01T11:59:00.000Z",
                deepLink: "/preview/two"
            ),
        ]
    )
}
