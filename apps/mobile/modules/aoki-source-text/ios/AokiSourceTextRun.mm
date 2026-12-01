#import "AokiSourceTextRun.h"
#import <React/RCTFabricComponentsPlugins.h>
#import "AokiSourceTextRunComponentDescriptor.h"
#import <react/renderer/components/AokiSourceTextSpec/Props.h>
#import <react/renderer/components/AokiSourceTextSpec/RCTComponentViewHelpers.h>

using namespace facebook::react;

@interface AokiSourceTextRun () <RCTAokiSourceTextRunViewProtocol>

@end

@implementation AokiSourceTextRun {
  NSString *_text;
}

+ (ComponentDescriptorProvider)componentDescriptorProvider {
  return concreteComponentDescriptorProvider<
      AokiSourceTextRunComponentDescriptor>();
}

- (instancetype)initWithFrame:(CGRect)frame {
  if (self = [super initWithFrame:frame]) {
    static const auto defaultProps =
        std::make_shared<const AokiSourceTextRunProps>();
    _props = defaultProps;
  }
  return self;
}

- (void)updateProps:(Props::Shared const &)props
           oldProps:(Props::Shared const &)oldProps {
  const auto &oldViewProps =
      *std::static_pointer_cast<AokiSourceTextRunProps const>(_props);
  const auto &newViewProps =
      *std::static_pointer_cast<AokiSourceTextRunProps const>(props);

  if (newViewProps.text != oldViewProps.text) {
    NSString *text = [NSString stringWithUTF8String:newViewProps.text.c_str()];
    _text = text;
  }

  [super updateProps:props oldProps:oldProps];
}

+ (BOOL)shouldBeRecycled {
  return NO;
}

Class<RCTComponentViewProtocol> AokiSourceTextRunCls(void) {
  return AokiSourceTextRun.class;
}

@end
