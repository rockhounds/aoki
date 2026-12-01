#import <React/RCTUIManager.h>
#import <React/RCTViewManager.h>

@interface AokiSourceTextManager : RCTViewManager
@end

@implementation AokiSourceTextManager

RCT_EXPORT_MODULE(AokiSourceText)

- (UIView *)view {
  return [[UIView alloc] init];
}

@end

@interface AokiSourceTextRunManager : RCTViewManager
@end

@implementation AokiSourceTextRunManager

RCT_EXPORT_MODULE(AokiSourceTextRun)

- (UIView *)view {
  return nil;
}

@end
