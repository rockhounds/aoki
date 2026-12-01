---
name: sync-upstream
description: Bring Aoki up to date with upstream T3 Code. Runs `jj sync`, which uses omnifork to carry Aoki's changes, then resolves what is left, verifies, runs the mandatory retro that improves omnifork, and records the sync. Use when asked to sync, update, rebase onto, or catch up with upstream or T3 Code, to say how far behind Aoki is, or to work on omnifork.
---

<!-- SPDX-FileCopyrightText: 2026 Aoki contributors -->
<!-- SPDX-License-Identifier: MIT -->

# Sync Aoki with upstream T3 Code

`jj sync` is the only way to sync. It runs `scripts/aoki/sync-upstream.sh`. [AOKI.md](../../../AOKI.md)
describes the history model it keeps.

| Tool      | Owns                                                                                                                                                                                                                                         |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| jj        | The history: one rebase of every Aoki change, conflicts recorded in the change that has them, undo through the operation log.                                                                                                                |
| omnifork  | What jj won't do: making a tracking fork easy to keep. It learns each change's intent from the change itself (the rename, the rebrand, any sweeping edit) and applies it to upstream's new code, so it arrives done instead of as conflicts. |
| `jj sync` | Aoki policy around the two: the local-only guard, the lockfile, verification, the synced base, the sync log.                                                                                                                                 |

omnifork is ours. Its source is the jj repo at `~/omnifork` (`OMNIFORK_DIR`), and `jj sync` builds it on
every run, so a fix to omnifork applies to the next sync.

## Rules that are never optional

The maintainer has given these instructions repeatedly. Do not skip, defer, shorten, or ask
permission for any of them. Asking permission to do one is skipping it.

1. **Every sync goes through `jj sync`, and so through omnifork.** Never rebase by hand, call
   `omnifork sync` yourself (it skips Aoki's checks and records), or write a one-off script to
   merge conflicts.
2. **Every sync with hand edits must improve omnifork.** Aoki is the canary project for omnifork.
   The retro is a step of the sync, not a follow-up, and a sync that needed hand edits without it is
   unfinished. Skip the retro and `omnifork replay` runs when a sync lands cleanly with 0 conflicts,
   0 review places, and 0 hand edits (such as chasing the last few upstream commits), or when the
   maintainer tells you to skip retro.
   The retro never blocks testing, publishing, or other work. When the maintainer is waiting for the
   synced code, deliver the verified stack first and run the retro afterwards.
3. **Every edit a person makes after omnifork ran is a gap until shown otherwise.** That covers
   conflict resolutions, review places, `check:changed` fixes, test fixes, and version stamping.
   Each one ends in an omnifork change with a test, or in one of the other three retro outcomes,
   written down in the report. "It was only a few old names in tests" is not an outcome.
4. **Editing by hand is only how you get the stack green.** Do it in the change that owns the name.
   It is never the end of the task.
5. **Do not report done, summarize, or hand back before the done gate below is met.** If you cannot
   finish (rate limit, disk, tool failure), say the sync is incomplete and list the gate items still
   open. Never present a sync as finished with the retro "to follow".
6. **Never push anything to GitHub or any remote unless explicitly instructed.** Never bundle
   pushing into a multi-item question; an affirmative reply ("go ahead", "sure", "yes", etc.) to a
   message containing multiple items — even if one of them is a push — is **never** an explicit
   instruction to push. Keep synced changes on local `main` until the maintainer explicitly tells
   you to push.

## Start with a todo list

Before running anything, write a todo list with every numbered step below, including each retro step
and the report. Keep it current. A sync whose list still has open retro items is not done.
Record the requested Aoki version and delivery destination in the list. On a handoff, recover those
instructions from the conversation and check what has already landed before changing history.

## 1. Before

1. Run `jj sync --status` in the jj workspace that owns the stack. Resume a sync in progress there.
   If the sync log already records the base selected for this task, continue with verification,
   retro, versioning, or delivery at that base. Start a fresh sync only for a new upstream target.
2. Look at everything that will move with `jj log -r 'mutable() & main@upstream..'`, which also shows
   unbookmarked heads that `main@upstream..@` misses. Everything above upstream moves, landed on
   `main` or not, and so does uncommitted work in `@`. Say what is there before you start. Commits by
   someone else (a PR branch an agent fetched) are not Aoki's: if upstream has the work, the sync
   brings it; if not, Aoki does not carry it. `jj abandon` them instead of resolving their conflicts.
   Other workspaces go stale and recover with `jj workspace update-stale`.
3. To report how far behind Aoki is without syncing, run `jj git fetch --remote upstream` and count
   `jj log -r 'heads(::@ & ::main@upstream)..main@upstream'`. The fetch only moves `main@upstream`.
   That is a status question: no retro is owed when nothing was synced.

## 2. Run

Run `jj sync` and act on its exit code. Rerun it after each fix while it reports a sync in progress.
A `Broken pipe` or `No space left on device` from omnifork means the disk filled mid-sync and its conflicts
are not real: free space (a cold pnpm store makes the verify install need several GB), run
`jj sync --abort`, and run `jj sync` again.
When it exits 0, keep the upstream commit from the sync log fixed for the rest of the task.
The next `jj sync` fetches again. Run the relevant checks after verification fixes, and use the
logged commit for the retro.

**2, conflicts.** Only the lowest conflicted change is listed, because every change above it
inherits its conflicts and waits to be carried.

- `jj new <the commit id it prints>`, fix the files, `jj squash`, `jj sync`.
- The resolution is upstream's new content with the Aoki change's intent applied. Upstream deleted
  the file: delete it. Upstream moved the text: apply the change where it went. Upstream rewrote
  the line so the old name is gone: take upstream's line.
- Never resolve in a change above the lowest one, and never in a new change.
- Write down each file you resolved and why. The retro needs the list.
- jj's immutable-pinned originals make change ids **divergent**: `jj new <change>` then fails with
  `Change ID is divergent`. Never pipe jj output through `tail` alone — the error hides there and a
  failed `jj new` silently leaves every later edit in the wrong change. Target the copy in the
  sync's stack by the commit id `jj sync` prints. While a sync is parked, `main` still points at the
  old stack, so `change_id(<change>) & ::main` finds the wrong copy, and squashing into that one
  conflicts the change with itself.
- `jj squash` opens an editor to combine descriptions when the working-copy commit has one, and a
  non-tty editor failure rolls the whole squash back after it already rewrote the stack. Run jj
  with `EDITOR=true` whenever a shell does not have a terminal.
- Edits to lines that appear in many stacked changes (renames, formatting) conflict in every
  descendant that also touches them. Prefer `jj absorb`; for formatting and other generated output
  that absorb cannot place, a small cleanup change at the top of the stack beats a cascade.
- For translation catalogs, preserve translated values from both sides for keys still in use and
  regenerate from the resolved source using the app's `i18n:generate` script. For changes to the
  agent context budget, use the measured values from `AgentContextBudget.test.ts`.

**2, places to review.** `.jj/omnifork/reviews.txt` lists upstream lines that still use an old name
omnifork had no rule for. It left upstream's text. Decide each: where Aoki's name belongs, put it in
the change named there the same way. The list is reported once, so the next `jj sync` goes on. Copy
the list somewhere outside the worktree before you fix it; the retro needs it.

**2, stack stayed on its previous base.** Inspect `immutable_heads()` and release tags. A custom
rule must keep the tracked `main@origin` movable so the next sync can carry the published stack.
Use a specific historical revision to pin an old stack. A release tag on the published stack
freezes it ([AOKI.md](../../../AOKI.md) has the unlock). Unlocking moves every branch on those
commits, including branches other thread worktrees have checked out: note them first and set them
back with `jj bookmark set --allow-backwards`.

**3, verification.** The SwiftUI request check, typecheck, version check, or translation check
failed at the top of the stack. Fix it in the change responsible. A request upstream removed from
the contracts needs the SwiftUI client moved off it, in a `fix(swift-ios)` change of its own if no
Aoki change owns that code. Drifted translation catalogs are regenerated,
filled from every translation Aoki or upstream already has, and folded into their change by the sync
itself; only a string nobody translates stays in English. Formatting that Aoki's shorter names change is
folded in the same way.

## 3. Verify the result

1. Run `vp i` first, since a sync that moves the lockfile leaves `node_modules` stale and `knip` then
   fails loading `apps/mobile/metro.config.js`. Then run `vp run check:changed --base-tree "$(cat .jj/aoki-sync-base)"`
   at the top of the stack when the sync recorded that file, so only this sync's delta is checked; run plain
   `vp run check:changed` when it is missing. Use a timeout long enough for the test step
   (`CHECK_CHANGED_TIMEOUT=3000`). Put pnpm on `PATH` as `sync-upstream.sh` does
   (`~/.local/share/vite-plus/package_manager/pnpm/*/pnpm/bin`), or `unused patches` fails with "No usable
   pnpm" before it reads anything. After a sync its failures are mostly old names in upstream's new
   tests, fixtures, and environment variables. Fix each in the change that owns the name
   (`jj absorb`, then `jj squash --into <change>` for what is left) and record each one for the
   retro.
2. A failure that does not come from the sync (a missing Playwright browser, an environment
   variable such as `GIT_SSH_COMMAND` set by the agent harness) is not a gap. Say so in the report,
   with the evidence that it fails the same way without the sync.
3. A sync records its T3 Code base in `upstream.json`. If upstream moved a surface's version, run
   `node scripts/aoki/version.ts --stamp` at the current Aoki version and record the hand edit in the
   retro. If the maintainer also requested a new Aoki version, apply it after verification in the
   top Aoki change, which owns every version stamp; never as a separate change above it, which
   leaves a stale version below. Set the root `package.json` version, run the stamp script, then
   verify the result. See [Aoki versioning](../../../AOKI.md#versioning).
4. Note the commit at the top of the stack when `check:changed` is green. That is the **accepted
   result** the retro replays against. Use the sync tip after verification fixes and before any
   separately requested version bump.

## 4. Retro (mandatory when hand edits were needed)

Every sync that moved the stack and required any hand edit (conflict, review place, verification, or
`check:changed` fix) ends with this. It is how the next sync gets cheaper, and it is the reason Aoki
syncs through omnifork. If the sync landed with 0 conflicts, 0 review places, and 0 hand edits — or
if the maintainer asked to skip retro while chasing a few commits — skip this section and note
"Retro skipped: clean sync (0 hand edits)" (or "skipped per maintainer") in the report.

1. **Replay the sync.** From the checkout that ran it (the ids only resolve there):

   `omnifork replay --repo <Aoki checkout> --fork <fork_before> --onto <to> --expect <accepted result>`

   Omit `--repo` when already in Aoki. Exit code 2 means the replay stopped at an unresolved conflict.
   Pass `--catalog-resolver /absolute/path/to/scripts/aoki/resolve-i18n-catalogs.ts` (and
   `--config /absolute/path/to/.omnifork.toml` when replaying a commit before `.omnifork.toml`
   existed) to include the desktop, mobile, and Web catalog resolver used by `jj sync`. Use the same
   resolver and verification workspace in both replays when measuring changes outside catalog
   resolution. The resolver needs the workspace `jj sync` verified in: set
   `AOKI_VERIFY_WS=~/.cache/aoki/verify-<name of the checkout>`, or every catalog counts as a conflict.

   `fork_before` and `to` come from the sync's line in `scripts/aoki/sync-log.jsonl`. When several
   `jj sync` runs happened before the stack was accepted, use the first `fork_before` and the last
   `to`. `<accepted result>` is the commit from step 3.4, not the logged `fork_after`. Replay prints
   the conflicted files left to a person, the places listed for review, and the files where
   omnifork's result differs from the accepted one. Keep the output; it is the "before" number.
   Replay runs only the carry. The accepted result also contains what `verify()` wrote (formatting,
   catalog fills, version stamps, `upstream.json`); differences in those files are verification-owned,
   not carry gaps to sort as hand edits.

2. **Sort every hand edit** (each conflict resolved, review place fixed, and failure from
   verification or `check:changed`) into one of these, and do it. Start from the assumption that
   omnifork could have carried it, and only choose another outcome when you can say why.
   - **omnifork could have carried it.** For general language, AST, reflow, or structural-merge gaps,
     change `~/omnifork` in Rust: add a test in `tests/sync.rs` that fails first, then replay this
     sync and an earlier one from the log to show the number that improves and that **no metric
     (`runs`, `reviews`, `conflicted_files`) gets worse**, and commit in `~/omnifork` with jj (with
     user.name/user.email set so the commit is pushable). For strictly Aoki-specific literal prefixes
     or invariant strings (e.g. a new `keep` domain or `[[rules]]` prefix), pin the rule in
     `.omnifork.toml` inside L1—never use `.omnifork.toml` to paper over a general omnifork bug.
     Then run `omnifork apply --rule "<from>"` in L2, so Aoki's own files match what the next sync does.
   - **The Aoki change is shaped to conflict.** It edits upstream's file inline where a `*aoki*`
     module + 1-line spread/import seam would do, or mixes a behavioral edit/catalog/version change
     into L2 (the pure mechanical rename layer). Reshape the change into its owning layer.
   - **A check would have caught it before a person did.** Add it to `sync-upstream.sh`, as
     `check_swift_rpc` was added after a removed request broke the phone app.
   - **The steps here were wrong or missing.** Rewrite the part of this file that misled you. Do
     not append a history of what happened.
3. **Replay again** with the changed omnifork and the same arguments. Compare with the "before"
   output. If a number got worse, the change is not done.
4. **Compare the new sync-log line with earlier ones.** If conflicted files or review places went up
   for a similar number of upstream commits, say why in the report.

## 5. Done gate

The sync is done only when every line is true; delivery (step 6) needs only the first and third. Check them against the todo list, not from memory.

- [ ] `jj sync` exited 0 and `check:changed` is green, or each failure is shown not to come from
      the sync.
- [ ] Either the sync had 0 hand edits (or the maintainer skipped retro), or the replay ran before
      and after and every hand edit has an outcome from step 4.2 (with each omnifork outcome
      committed in `~/omnifork` with a test).
- [ ] Nothing was resolved by rebasing, scripting, or calling `omnifork sync` outside `jj sync`.
- [ ] Scratch files, replay repositories (`--keep`), extra workspaces, and build output you created
      are removed.

## 6. Deliver

Verify the commit at the requested destination. Do **not** push anything to GitHub or any remote
unless the maintainer explicitly instructed you to push (an affirmative reply to a multi-item
message that mentions pushing is **never** explicit authorization to push). When explicitly
instructed to publish `main`, point local `main` at the verified result, use
`jj git push --remote origin --bookmark main`, and verify the remote tip. If the lease fails,
inspect the remote tip and account for any new commits before retrying.

## 7. Report

Say all of this, in this order, in the message that ends the sync:

1. The new T3 Code base and this sync's line in `scripts/aoki/sync-log.jsonl`.
2. The final Aoki version, the verified commit, and where it landed.
3. A table with one row per hand edit: what it was, the retro outcome, and the omnifork commit,
   reshaped change, or added check that answers it.
4. The replay numbers before and after, and the omnifork commit ids.
5. Anything not improved, with the reason. If any gate line is open, say "incomplete" first.
