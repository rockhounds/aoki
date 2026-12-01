import type { HybridObject } from "react-native-nitro-modules";

/** Stream decoder for the zstd socket frames of @aoki/shared/socketFrameCodec, one per socket. */
export interface AokiZstdDecoder extends HybridObject<{ ios: "c++"; android: "c++" }> {
  /** The text of the message `frame` holds. Throws once the stream is corrupt, and from then on. */
  decode(frame: ArrayBuffer): string;
}
