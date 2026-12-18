// SPDX-FileCopyrightText: 2026 Aoki contributors
// SPDX-License-Identifier: MIT

import { useAtomValue } from "@effect/atom-react";
import {
  createSentThreadReferencesAtom,
  createSentThreadWorkAtom,
  EMPTY_SENT_THREAD_REFERENCES,
  EMPTY_SENT_THREAD_WORK,
  type ActiveSentThreadWork,
  type SentThreadReference,
} from "@aoki/client-runtime/state/sent-thread-work";
import type { ScopedThreadRef } from "@aoki/contracts/environment";
import * as Atom from "effect/reactivity/Atom";

import { environmentPresentations } from "./presentation";
import { environmentThreadDetails, environmentThreadShells } from "./threads";

const EMPTY_SENT_THREAD_WORK_ATOM = Atom.make(EMPTY_SENT_THREAD_WORK).pipe(
  Atom.withLabel("mobile-sent-thread-work:empty"),
);
const EMPTY_SENT_THREAD_REFERENCES_ATOM = Atom.make(EMPTY_SENT_THREAD_REFERENCES).pipe(
  Atom.withLabel("mobile-sent-thread-references:empty"),
);

const sentThreadWorkAtom = createSentThreadWorkAtom({
  quietThreadAtom: environmentThreadDetails.quietThreadAtom,
  quietThreadShellAtom: environmentThreadShells.quietThreadShellAtom,
  presentationAtom: environmentPresentations.presentationAtom,
  labelPrefix: "mobile-sent-thread-work",
});

const sentThreadReferencesAtom = createSentThreadReferencesAtom({
  quietThreadAtom: environmentThreadDetails.quietThreadAtom,
  quietThreadShellAtom: environmentThreadShells.quietThreadShellAtom,
  presentationAtom: environmentPresentations.presentationAtom,
  labelPrefix: "mobile-sent-thread-references",
});

/** Active threads this thread sent work to via `t3_thread_send` that are not tracked as subagents. */
export function useSentThreadWork(
  ref: ScopedThreadRef | null,
): ReadonlyArray<ActiveSentThreadWork> {
  return useAtomValue(ref === null ? EMPTY_SENT_THREAD_WORK_ATOM : sentThreadWorkAtom(ref));
}

/** All threads this thread sent work to via `t3_thread_send` (active or finished), excluding subagents. */
export function useSentThreadReferences(
  ref: ScopedThreadRef | null,
): ReadonlyArray<SentThreadReference> {
  return useAtomValue(
    ref === null ? EMPTY_SENT_THREAD_REFERENCES_ATOM : sentThreadReferencesAtom(ref),
  );
}
