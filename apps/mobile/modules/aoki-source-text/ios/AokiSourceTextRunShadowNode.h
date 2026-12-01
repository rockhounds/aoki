#pragma once

#include <react/renderer/components/AokiSourceTextSpec/EventEmitters.h>
#include <react/renderer/components/AokiSourceTextSpec/Props.h>
#include <react/renderer/components/AokiSourceTextSpec/States.h>
#include <react/renderer/components/view/ConcreteViewShadowNode.h>

namespace facebook::react {
extern const char AokiSourceTextRunComponentName[];

using AokiSourceTextRunShadowNode =
    ConcreteViewShadowNode<AokiSourceTextRunComponentName, AokiSourceTextRunProps,
                           AokiSourceTextRunEventEmitter, AokiSourceTextRunState>;
} // namespace facebook::react
