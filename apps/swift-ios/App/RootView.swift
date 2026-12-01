import SwiftUI

/// Owns app-wide presentation while the injected feature root owns product navigation.
struct RootView<Content: View>: View {
    private let content: Content
    @State private var showsDeprecationNotice = true

    init(@ViewBuilder content: () -> Content) {
        self.content = content()
    }

    var body: some View {
        content
            .background(AokiColors.background.ignoresSafeArea())
            .tint(AokiColors.accent)
            .fullScreenCover(isPresented: $showsDeprecationNotice) {
                DeprecationNotice { showsDeprecationNotice = false }
            }
    }
}
