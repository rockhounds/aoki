#pragma once

#include "HybridAokiHighlightsSpec.hpp"

namespace margelo::nitro::aokihighlights {

class HybridAokiHighlights : public HybridAokiHighlightsSpec {
public:
  HybridAokiHighlights() : HybridObject(TAG) {}

  std::optional<std::shared_ptr<ArrayBuffer>> tokenize(SourceText source,
                                                       double language) override;
};

} // namespace margelo::nitro::aokihighlights
