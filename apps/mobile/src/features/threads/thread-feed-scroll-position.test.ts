import { describe, expect, it } from "vite-plus/test";
import {
  resolveThreadFeedDisclosureOffset,
  resolveThreadFeedReflowAnchor,
  resolveThreadFeedSubmissionAnchor,
} from "./thread-feed-scroll-position";

describe("resolveThreadFeedSubmissionAnchor", () => {
  it("anchors the first user message in a thread", () => {
    expect(
      resolveThreadFeedSubmissionAnchor({
        currentAnchorMessageId: null,
        submittedMessageId: "first-message",
        hasStartedTurn: false,
        hasUserMessage: false,
        deliveryDeferred: false,
        queuedMessageCount: 0,
      }),
    ).toBe("first-message");
  });

  // regression: #7897 stop pushing follow-up messages to the top
  it("does not anchor a thread that has already started a turn", () => {
    expect(
      resolveThreadFeedSubmissionAnchor({
        currentAnchorMessageId: null,
        submittedMessageId: "second-message",
        hasStartedTurn: true,
        hasUserMessage: false,
        deliveryDeferred: false,
        queuedMessageCount: 0,
      }),
    ).toBeNull();
  });
});

describe("resolveThreadFeedDisclosureOffset", () => {
  const rowTops = [0, 240];

  // regression: a last row with only an estimated size left the content end NaN and crashed Core Animation
  it("holds rows against the laid-out content end when the last row is not measured", () => {
    expect(
      resolveThreadFeedDisclosureOffset({
        anchorIndex: 0,
        anchorToEnd: 560,
        index: 1,
        previous: 100,
        isAtEnd: true,
        isFollowingEnd: true,
        positionAtIndex: (index) => rowTops[index],
        rowContentEnd: 600,
      }),
    ).toBe(-100);
  });

  it("holds rows below the anchor and leaves rows above it alone", () => {
    const state = {
      anchorIndex: 0,
      anchorToEnd: 560,
      isAtEnd: false,
      isFollowingEnd: false,
      positionAtIndex: (index: number) => rowTops[index],
      rowContentEnd: 600,
    };
    expect(resolveThreadFeedDisclosureOffset({ ...state, index: 1, previous: 150 })).toBe(-90);
    expect(resolveThreadFeedDisclosureOffset({ ...state, index: 1, previous: -40 })).toBe(0);
  });
});

describe("resolveThreadFeedReflowAnchor", () => {
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const positions = [0, 100, 2100];
  const sizes = [100, 2000, 50];
  const state = {
    start: 0,
    end: 2,
    positionAtIndex: (index: number) => positions[index]!,
    sizeAtIndex: (index: number) => sizes[index]!,
  };

  // regression: #45206 width changes anchor the passage under the reading line, not a row's top
  it("anchors the reading line's place inside a long row whose top is off screen", () => {
    expect(resolveThreadFeedReflowAnchor(rows, state, 1600)).toEqual({
      key: "b",
      ratio: 0.75,
      size: 2000,
    });
  });

  it("finds no anchor when the reading line is past the visible rows", () => {
    expect(resolveThreadFeedReflowAnchor(rows, state, 2150)).toBeUndefined();
  });
});
