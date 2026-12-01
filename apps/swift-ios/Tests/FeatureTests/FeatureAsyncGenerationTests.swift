import Testing
@testable import Aoki

struct FeatureAsyncGenerationTests {
    @Test
    func asyncGenerationRejectsAnOlderCompletionAfterANewerOperationBegins() {
        var generation = FeatureAsyncGeneration()
        let staleLoad = generation.begin()
        let mutation = generation.begin()

        #expect(!generation.accepts(staleLoad))
        #expect(generation.accepts(mutation))
    }

}
