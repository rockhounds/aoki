import { SocketZstdDecoder } from "@aoki/client-runtime/rpc";
import type { AokiZstdDecoder } from "@aoki/mobile-zstd-native";
import type { OpenSocketFrameDecoder } from "@aoki/shared/socketFrameCodec";
import * as Layer from "effect/Layer";
import { NitroModules } from "react-native-nitro-modules";

// Missing from binaries built before modules/aoki-zstd shipped; those keep permessage-deflate.
const open: OpenSocketFrameDecoder | undefined = NitroModules.hasHybridObject("AokiZstdDecoder")
  ? () => {
      const decoder = NitroModules.createHybridObject<AokiZstdDecoder>("AokiZstdDecoder");
      return {
        decode: (frame) =>
          decoder.decode(
            frame.byteLength === frame.buffer.byteLength
              ? (frame.buffer as ArrayBuffer)
              : (frame.slice().buffer as ArrayBuffer),
          ),
        close: () => decoder.dispose(),
      };
    }
  : undefined;

export const layer = Layer.succeed(SocketZstdDecoder, open);
