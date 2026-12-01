import SwiftUI
import WidgetKit

@main
struct AokiWidgetBundle: WidgetBundle {
    var body: some Widget {
        AokiTaskLiveActivity()
        AokiRecentTasksWidget()
        AokiSubscriptionUsageWidget()
    }
}
