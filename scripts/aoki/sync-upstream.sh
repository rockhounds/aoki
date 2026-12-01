#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Aoki contributors
# SPDX-License-Identifier: MIT

# Sync Aoki onto the latest upstream T3 Code.
#
#   scripts/aoki/sync-upstream.sh            start a sync, or carry on with the one in progress
#   scripts/aoki/sync-upstream.sh --status   show sync state and what to resolve next
#   scripts/aoki/sync-upstream.sh --abort    restore the repo to the operation before the sync
#
# Options: --no-verify   skip `pnpm install --frozen-lockfile && pnpm check` (the SwiftUI contract
#                        check still runs)
#
# Exit codes: 0 synced / up to date, 2 conflicts or places to review remain, 3 verification failed,
# 1 other error. After 2 or 3, fix the change that is named and run this again.
#
# Who does what:
#   jj        the history: one rebase of every Aoki change onto upstream, conflicts recorded in the
#             change that has them, every earlier state in the operation log
#   omnifork  what jj won't: carries each change onto upstream's new code written in Aoki's names,
#             so a rename or rebrand arrives applied instead of as conflicts and missed names
#   this      Aoki policy: the local-only guard, the lockfile, verification, the synced base, and
#             one line per sync in sync-log.jsonl
#
# The steps around this script are in .agents/skills/sync-upstream/SKILL.md.
set -euo pipefail

# A sync rewrites the working copy, this file included. bash reads a script as it runs it, so
# everything lives in a function that is parsed before the first command.
main() {

export PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"
NODE_BIN="${AOKI_NODE_BIN:-$HOME/.local/node-v26.12.1/bin}"
[[ -d "$NODE_BIN" ]] && export PATH="$NODE_BIN:$PATH"
if ! command -v pnpm >/dev/null 2>&1; then
  for pnpm_bin in "$HOME/.local/share/vite-plus/package_manager/pnpm"/*/pnpm/bin; do
    [[ -d "$pnpm_bin" ]] && export PATH="$pnpm_bin:$PATH"
  done
fi

ROOT="$(jj root)"
OMNIFORK_DIR="${OMNIFORK_DIR:-$HOME/omnifork}"
STATE="$ROOT/.jj/aoki-sync"
REVIEWS="$ROOT/.jj/omnifork/reviews.txt"
VERIFY_WS="${AOKI_VERIFY_WS:-$HOME/.cache/aoki/verify-$(basename "$ROOT")}"
TRUNK='main@upstream'
AGENT_BUDGET=apps/server/src/provider/agentContextBudget.json
WRAPPED_PAGE=apps/mobile/src/features/wrapped/wrappedWebBundle.generated.json
# Every Aoki change, landed on main or not. Upstream's other branches are immutable.
STACK="(($TRUNK)..) & mutable()"
VERIFY=1
MODE=sync

while [[ $# -gt 0 ]]; do
  case "$1" in
    --continue) ;;
    --abort) MODE=abort ;;
    --status) MODE=status ;;
    --no-verify) VERIFY=0 ;;
    -h|--help) sed -n '5,25p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 1 ;;
  esac
  shift
done

log() { printf '\033[1;34m[aoki-sync]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[aoki-sync]\033[0m %s\n' "$1" >&2; exit "${2:-1}"; }

j() { jj -R "$ROOT" --no-pager --quiet "$@"; }
# Ops in the verify workspace can rewrite ancestors of the main workspace's @; catch it up.
refresh() { jj -R "$ROOT" --no-pager --quiet workspace update-stale >/dev/null 2>&1 || true; }
revs() { j log --no-graph -r "$1" -T 'change_id.short(12) ++ "\n"' "${@:2}"; }
commit_ids() { j log --no-graph -r "$1" -T 'commit_id ++ "\n"' "${@:2}"; }
commit() { j log --no-graph -r "$1" -T 'commit_id' --limit 1; }
count() { j log --no-graph -r "$1" -T '"x\n"' | wc -l | tr -d ' '; }

# The top of the stack this checkout works on: where verification runs and what the log records.
# Resolving conflicts moves @ down the stack, so a sync remembers its top by change id.
tip() {
  if [[ -f "$STATE/start" ]]; then
    local change main_tip
    change="$(cut -d' ' -f3 "$STATE/start")"
    main_tip="$(commit "change_id($change) & ::main" 2>/dev/null)"
    if [[ -n "$main_tip" ]]; then
      printf '%s\n' "$main_tip"
    elif [[ -n "$(commit "change_id($change) & mutable()" 2>/dev/null)" ]]; then
      # Immutable pinned originals share the change id; only the copy in the stack moves.
      commit "change_id($change) & mutable()"
    else
      # The top change was folded into the one below it (a version stamp squashed into L9).
      commit "heads(($TRUNK)..main ~ empty())"
    fi
  else
    commit "heads((($TRUNK)..@) ~ empty()) | (main ~ ::@)"
  fi
}

# Put an empty working copy on the top of the stack, where the sync's records are written.
settle() {
  [[ -n "$(revs "@ & ($1)::")" ]] && return 0
  [[ -z "$(revs '@ & empty()')" ]] \
    && die "the working copy has changes below the top of the stack; squash them into the change they belong to, then run this again"
  j new "$1"
}

# Built from its source on every run, so a fix to omnifork applies to the next sync.
omnifork() {
  [[ -f "$OMNIFORK_DIR/Cargo.toml" ]] \
    || die "omnifork is not at $OMNIFORK_DIR (set OMNIFORK_DIR). It carries the Aoki changes through a sync; see AOKI.md."
  cargo build --release --quiet --manifest-path "$OMNIFORK_DIR/Cargo.toml" || die "omnifork does not build"
  (cd "$ROOT" && OMNIFORK_RERUN="jj sync" "$OMNIFORK_DIR/target/release/omnifork" "$@")
}

# The lowest conflicted changes. Everything above one inherits its conflicts, so only these can
# be resolved.
conflicted() {
  j log --no-graph -r "roots(conflicts() & ($STACK))" -T 'commit_id ++ "\n"'
}
conflict_paths() { j resolve --list -r "$1" 2>/dev/null | sed -E 's/ +[0-9]+-sided conflict.*$//'; }

# Make sure the verify workspace exists and its working copy sits on top of $1.
ws_at() {
  if [[ ! -d "$VERIFY_WS/.jj" ]]; then
    [[ -z "$(ls -A "$VERIFY_WS" 2>/dev/null)" ]] \
      || die "$VERIFY_WS exists but is not a jj workspace; move it aside (or set AOKI_VERIFY_WS) and run this again"
    mkdir -p "$(dirname "$VERIFY_WS")"
    j workspace forget aoki-verify 2>/dev/null || true
    j workspace add --name aoki-verify -r "$1" "$VERIFY_WS"
  else
    (cd "$VERIFY_WS" && jj --quiet workspace update-stale 2>/dev/null || true
     # Edits of a run that failed would stay beside the stack as a commit of their own.
     cd "$VERIFY_WS" && jj --quiet restore && jj --quiet new "$1")
  fi
}

# Package-scope renames from .omnifork.toml (`from = "@..."` rules with `prefix = true`), as sed
# expressions, so a parent's lockfile can be read in this change's package names.
scope_renames() {
  awk -F'"' '
    /^\[\[rules\]\]/ { from = ""; to = ""; next }
    /^from = / { from = $2 }
    /^to = / { to = $2 }
    /^prefix = true/ && from ~ /^@/ { gsub(/[\/.]/, "\\\\&", from); gsub(/[\/.]/, "\\\\&", to); print "s/" from "/" to "/g" }
  ' "$ROOT/.omnifork.toml" 2>/dev/null
}

# Removes one patch (name@version): its file, its entry with the comment above it, and its pinned version.
drop_patch() {
  local file="$VERIFY_WS/pnpm-workspace.yaml" path
  path="$(sed -nE 's/^ +"?([^"]+)"?: (patches\/.*)$/\1 \2/p' "$file" | awk -v spec="$1" '$1 == spec { print $2 }')"
  [[ -n "$path" ]] || return 1
  awk -v spec="$1" -v name="${1%@*}" -v version="${1##*@}" '
    /^ +#/ { held = held $0 "\n"; next }
    { key = $0; sub(/^ +"?/, "", key); sub(/"?: .*$/, "", key) }
    key == spec { held = ""; next }
    key == name && $NF == version { next }
    { printf "%s%s\n", held, $0; held = "" }
    END { printf "%s", held }
  ' "$file" >"$file.new" && mv "$file.new" "$file" && rm -f "$VERIFY_WS/$path"
}

# Resolve pnpm-lock.yaml in a conflicted change whose manifests merged cleanly: take the parent's
# lockfile in this change's package names, regenerate it from the merged manifests (which keeps
# every pinned version), and fold only the lockfile into the change. Other conflicted files stay
# for a person. Regenerating from scratch instead would re-resolve every dependency.
resolve_lockfile() {
  local rev paths renames output unused patch
  renames="$(scope_renames)"
  for rev in $(conflicted); do
    paths="$(conflict_paths "$rev")"
    grep -qx 'pnpm-lock.yaml' <<<"$paths" || continue
    # The lockfile records the hash of every patch, so a patch has to be settled first as well.
    grep -qE '(^|/)package\.json$|^pnpm-workspace\.yaml$|^patches/' <<<"$paths" && continue
    log "regenerating pnpm-lock.yaml in $rev"
    ws_at "$rev" || return 1
    (cd "$VERIFY_WS" && jj --quiet restore --from "$rev-" pnpm-lock.yaml \
      && { [[ -z "$renames" ]] || sed -i.bak -e "$renames" pnpm-lock.yaml && rm -f pnpm-lock.yaml.bak; }) || return 1
    if ! output="$(cd "$VERIFY_WS" && pnpm install --lockfile-only 2>&1)"; then
      # Upstream patches a dependency this change removed.
      unused="$(sed -nE 's/.*patches were not used: (.*)$/\1/p' <<<"$output" | tr -d ' ' | tr ',' '\n')"
      [[ -n "$unused" ]] || { printf '%s\n' "$output" >&2; return 1; }
      log "dropping patches for packages Aoki does not install in $rev: $(paste -sd' ' <<<"$unused")"
      while IFS= read -r patch; do drop_patch "$patch" || return 1; done <<<"$unused"
      (cd "$VERIFY_WS" && pnpm install --lockfile-only --silent) || return 1
    fi
    (cd "$VERIFY_WS" && jj --quiet squash pnpm-lock.yaml pnpm-workspace.yaml patches) || return 1
    refresh
    return 0
  done
  return 1
}

# The HTML preview assets are bundled from source, so a conflict in them is settled by bundling
# again. Only when nothing else in the change conflicts, or the bundle would hold conflict markers.
resolve_html_assets() {
  local rev asset=packages/shared/src/htmlRender/assets.generated.ts
  for rev in $(conflicted); do
    [[ "$(conflict_paths "$rev")" == "$asset" ]] || continue
    log "regenerating $asset in $rev"
    ws_at "$rev" || return 1
    (cd "$VERIFY_WS" && pnpm install --frozen-lockfile --silent \
      && node scripts/generate-html-render.ts && jj --quiet squash "$asset") || return 1
    refresh
    return 0
  done
  return 1
}

# The phone's Wrapped page is bundled from the web app, with its names, logo and translations.
# `regenerate_wrapped_page` rebuilds it at the top, so a conflict in it is settled by upstream's.
resolve_wrapped_page() {
  local rev
  for rev in $(conflicted); do
    conflict_paths "$rev" | grep -qx "$WRAPPED_PAGE" || continue
    ws_at "$rev" || return 1
    (cd "$VERIFY_WS" && jj --quiet restore --from "$rev-" "$WRAPPED_PAGE" \
      && jj --quiet squash "$WRAPPED_PAGE") || return 1
    refresh
    return 0
  done
  return 1
}

# Folds the page into the change that stamps what Aoki generates.
regenerate_wrapped_page() {
  local owner
  ws_at "$1" || return 1
  (cd "$VERIFY_WS" && node scripts/generate-mobile-wrapped.ts) || return 1
  [[ -n "$(cd "$VERIFY_WS" && jj diff --name-only "$WRAPPED_PAGE")" ]] || return 0
  owner="$(j log --no-graph --limit 1 -r "files(\"scripts/aoki/upstream.json\") & ($TRUNK)..$1" -T 'commit_id')"
  [[ -n "$owner" ]] || { log "no Aoki change owns the generated files"; return 1; }
  (cd "$VERIFY_WS" && jj --quiet squash --into "$owner" "$WRAPPED_PAGE") || return 1
  refresh
  [[ -z "$(conflicted)" ]] || { log "$WRAPPED_PAGE is edited above the change that stamps it"; return 1; }
  log "regenerated $WRAPPED_PAGE"
}

# Checks the agent context sizes at the top of the stack, and records them in the change that owns
# them when only the numbers are out of date.
measure_agent_budget() {
  local test=apps/server/src/provider/AgentContextBudget.test.ts output owner key value
  output="$(cd "$VERIFY_WS" && NO_COLOR=1 node_modules/.bin/vp test run "$test" 2>&1)" && return 0
  owner="$(j log --no-graph --limit 1 -r "files(root:\"$AGENT_BUDGET\") & ($TRUNK)..$(tip)" -T 'commit_id')"
  [[ -n "$owner" ]] || { printf '%s\n' "$output" >&2; return 1; }
  while read -r key value; do
    sed -i.bak -E "s/(\"$key\": )[0-9]+/\1$value/" "$VERIFY_WS/$AGENT_BUDGET"
  done < <(sed -n '/^  actual: {$/,/^  },$/p' <<<"$output" | sed -nE 's/^ +([A-Za-z]+): ([0-9]+),?$/\1 \2/p')
  rm -f "$VERIFY_WS/$AGENT_BUDGET.bak"
  (cd "$VERIFY_WS" && node_modules/.bin/vp test run "$test") || return 1
  log "recorded the measured agent context sizes:"
  (cd "$VERIFY_WS" && jj diff --git "$AGENT_BUDGET" | grep -E '^[-+] ') || true
  (cd "$VERIFY_WS" && jj --quiet squash --into "$owner" "$AGENT_BUDGET") || return 1
  refresh
}

# Remember which files were left in conflict, for the sync log.
note_conflicts() {
  local rev
  for rev in $(conflicted); do
    conflict_paths "$rev" | sed "s|^|$rev\t|" >>"$STATE/conflicts"
  done
}

show_conflicts() {
  local rev
  for rev in $(conflicted); do
    j log --no-graph -r "$rev" -T '"  " ++ change_id.short(12) ++ " " ++ description.first_line() ++ "\n"'
    conflict_paths "$rev" | sed 's/^/      /'
  done
}

check_swift_rpc() {
  local git_dir
  git_dir="$(cd "$ROOT" && jj git root)"
  node "$ROOT/scripts/aoki/check-swift-contracts.ts" --git-dir "$git_dir" --git-rev "$1"
}

# A link to a file or folder that Aoki's names moved points nowhere.
check_links() {
  local path found=0
  while IFS= read -r path; do
    [[ -e "$VERIFY_WS/$path" ]] && continue
    log "broken link: $path -> $(readlink "$VERIFY_WS/$path")"
    found=1
  done < <(git -C "$ROOT" ls-tree -r "$1" | sed -n 's/^120000 [^\t]*\t//p')
  return "$found"
}

# vp stops a run at its first failing package, cuts that package's output short and kills the ones in
# flight (exit 137). Check each of them alone, and print what failed without the editor suggestions.
typecheck_failed() {
  local vp="$VERIFY_WS/node_modules/.bin/vp" pkg
  [[ -x "$vp" ]] || return 0
  for pkg in $(cd "$VERIFY_WS" && "$vp" run --last-details 2>/dev/null \
    | sed -n 's/.*\] \([^ ]*\)#typecheck: .*(exit code: [0-9]*).*/\1/p'); do
    log "type errors in $pkg:"
    (cd "$VERIFY_WS" && NO_COLOR=1 "$vp" run --filter "$pkg" --ignore-depends-on typecheck 2>&1) \
      | grep -E '(error|warning) +(TS|ts)' || true
  done
}

verify() {
  check_swift_rpc "$1" || return 1
  if git -C "$ROOT" grep -nE 'id6787819824|play\.google\.com/store/apps/details\?id=(com\.t3tools\.t3code|io\.github\.rockhounds\.aoki)|t3\.codes/(mobile|download)|\bt3 (command|pair)\b|npx t3 triage' "$1" -- \
      apps/web/src/branding.ts apps/web/src/components/{settings,onboarding} apps/web/src/lib/bootError.ts \
      apps/mobile-nitro/src/features/{settings,triage} apps/marketing/src apps/marketing/vercel.ts apps/docs/blume.config.ts docs/user/{install,faq}.md \
      ':!*.test.*' ':!*.json'; then
    log "Check the Aoki commands and download destinations above."
    return 1
  else
    [[ $? == 1 ]] || return 1
  fi
  [[ "$VERIFY" == 1 ]] || { log "skipping verification (--no-verify)"; return 0; }
  log "verifying the top of the stack in $VERIFY_WS: pnpm install --frozen-lockfile && pnpm check"
  ws_at "$1" || return 1
  check_links "$1" || return 1
  (cd "$VERIFY_WS" && pnpm install --frozen-lockfile --silent) || return 1
  # The SwiftUI project embeds the upstream version independently of Aoki's version.
  (cd "$VERIFY_WS" && node scripts/aoki/version.ts --stamp && node scripts/aoki/version.ts) || return 1
  if [[ -n "$(cd "$VERIFY_WS" && jj diff --name-only)" ]]; then
    # Each version goes back to the change that wrote it; what is left belongs to the top.
    (cd "$VERIFY_WS" && jj --quiet absorb --into "(($TRUNK)..@-) & mutable()" && jj --quiet squash) || return 1
    refresh
    set -- "$(tip)"
  fi
  format_stack "$1" || return 1
  set -- "$(tip)"
  ws_at "$1" || return 1
  measure_agent_budget || return 1
  set -- "$(tip)"
  ws_at "$1" || return 1
  (cd "$VERIFY_WS" && pnpm check) || { typecheck_failed; return 1; }
  # CI keeps this check clean, not the plain `knip` report.
  (cd "$VERIFY_WS" && node_modules/.bin/vp run knip:check) || return 1
  (cd "$VERIFY_WS" && node scripts/generate-html-render.ts --check) \
    || { log "HTML preview assets are stale; run vp run html-render:generate and fold it into a fix change"; return 1; }
  # Upstream moves a surface's version in its own commits; Aoki's version is not part of the sync.
  (cd "$VERIFY_WS" && node scripts/aoki/version.ts) \
    || { log "a surface's version drifted; node scripts/aoki/version.ts --stamp fixes it without changing Aoki's version"; return 1; }
  (cd "$VERIFY_WS" && node scripts/i18n-check.ts) \
    || { log "translation catalogs drifted; regenerating them"; regenerate_catalogs "$1" || return 1; }
  # Regenerating a catalog fills new keys with English; Aoki or upstream may already translate them.
  catalog_translations \
    || { log "translations were dropped; filling them in"; regenerate_catalogs "$1" || return 1; }
  regenerate_wrapped_page "$(tip)" || return 1
}

# Aoki's shorter names leave upstream's new code wrapped where the formatter would now join it.
# Format it in the lowest change that edits the file, usually the rename, or in the highest one when
# that conflicts with a change above.
format_stack() {
  local path owners owner before formatted=0
  ws_at "$1" || return 1
  # fd 3: the commands in the loop would otherwise read the list from stdin.
  (cd "$VERIFY_WS" && node_modules/.bin/vp fmt >/dev/null) || { log "could not format the stack"; return 1; }
  # Lines go back to the change that wrote them; the loop places what more than one change wrote.
  (cd "$VERIFY_WS" && jj --quiet status >/dev/null) || return 1
  before="$(j op log --no-graph --limit 1 -T 'id')"
  (cd "$VERIFY_WS" && jj --quiet absorb --into "(($TRUNK)..@-) & mutable()") || return 1
  refresh
  if [[ -n "$(conflicted)" ]]; then
    # A line that several changes wrote conflicts in those between them; the loop places it whole.
    j op restore "$before" || return 1
    (cd "$VERIFY_WS" && jj --quiet workspace update-stale 2>/dev/null || true)
  fi
  while IFS= read -r path <&3; do
    [[ -n "$path" ]] || continue
    # The last fold rewrote the stack under the main checkout.
    refresh
    owners="$(j log --no-graph -r "files(root:\"$path\") & ($TRUNK)..$(tip)" -T 'commit_id ++ "\n"')"
    # Upstream left its own file unformatted; that is not Aoki's to change.
    [[ -n "$owners" ]] || { (cd "$VERIFY_WS" && jj --quiet restore "root:\"$path\""); continue; }
    owner="$(tail -1 <<<"$owners")"
    before="$(j op log --no-graph --limit 1 -T 'id')"
    (cd "$VERIFY_WS" && jj --quiet squash --into "$owner" "root:\"$path\"") || return 1
    refresh
    if [[ -n "$(conflicted)" ]]; then
      # `refresh` recorded an operation of its own since the fold, so `jj undo` would not reach it.
      j op restore "$before" || return 1
      (cd "$VERIFY_WS" && jj --quiet workspace update-stale 2>/dev/null; jj --quiet squash --into "$(head -1 <<<"$owners")" "root:\"$path\"") || return 1
    fi
    formatted=$((formatted + 1))
  done 3< <(cd "$VERIFY_WS" && jj --quiet diff --name-only)
  refresh
  [[ "$formatted" == 0 ]] || log "formatted $formatted file(s) in the changes that own them"
}

catalog_translations() {
  (cd "$VERIFY_WS" && node scripts/aoki/check-catalog-translations.ts . "$(cd "$ROOT" && jj git root)" \
    "$(cut -d' ' -f2 "$STATE/start")" "$(commit "$TRUNK")" "$@")
}

# Bring the catalogs up to date with the source at the top of the stack and fold them into the
# change that owns them. Every key someone translates keeps its translation; one nobody does is
# left in English. Only the verify workspace has upstream's dependencies, so it runs there.
regenerate_catalogs() {
  local app owner
  ws_at "$1" || return 1
  for app in web mobile desktop; do
    (cd "$VERIFY_WS/apps/$app" && "$VERIFY_WS/node_modules/.bin/vp" run i18n:generate >/dev/null) \
      || { log "could not regenerate the $app catalogs"; return 1; }
  done
  catalog_translations --fill || return 1
  (cd "$VERIFY_WS" && node_modules/.bin/vp fmt apps/{web,mobile,desktop}/src/i18n/translations >/dev/null \
    && node scripts/i18n-check.ts) || return 1
  catalog_translations || return 1
  owner="$(j log --no-graph -r "files(glob:\"apps/*/src/i18n/translations/en.json\") & ($TRUNK)..$1" -T 'commit_id ++ "\n"' | head -1)"
  [[ -n "$owner" ]] || { log "no Aoki change owns the translation catalogs"; return 1; }
  (cd "$VERIFY_WS" && jj --quiet squash --into "$owner" 'glob:"apps/*/src/i18n/translations/*.json"') || return 1
  refresh
}

# Fold a file this script wrote into the Aoki change that owns it, never into @.
fold() {
  local owner
  owner="$(j log --no-graph -r "files(\"$1\") & ($TRUNK)..@" --reversed -T 'commit_id ++ "\n"' | head -1)"
  [[ -n "$owner" ]] || die "no Aoki change below @ owns $1; cannot record the sync"
  [[ "$(commit @)" == "$owner" ]] || j squash --from @ --into "$owner" "$1"
}

upstream_version() {
  j file show -r "$TRUNK" apps/server/package.json 2>/dev/null \
    | sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' | head -1
}

record_base() {
  local to version desired
  to="$(commit "$TRUNK")"
  version="$(upstream_version)"
  [[ -n "$to" && -n "$version" ]] || die "cannot read $TRUNK to record the synced T3 Code version"
  desired="$(printf '{\n  "commit": "%s",\n  "version": "%s"\n}' "$to" "$version")"
  if [[ "$(cat "$ROOT/scripts/aoki/upstream.json" 2>/dev/null || true)" != "$desired" ]]; then
    printf '%s\n' "$desired" >"$ROOT/scripts/aoki/upstream.json"
    fold scripts/aoki/upstream.json
    log "recorded synced base: T3 Code $version (${to:0:8})"
  fi
}

record() {
  local to version from before after reviews
  to="$(commit "$TRUNK")"
  version="$(upstream_version)"
  read -r from before _ <"$STATE/start"
  after="$1"
  reviews="$([[ -f "$REVIEWS" ]] && grep -c '^      (' "$REVIEWS" || true)"
  printf '{"date":"%s","from":"%s","to":"%s","t3":"%s","upstream_commits":%s,"changes":%s,"fork_before":"%s","fork_after":"%s","conflicted_changes":%s,"conflicted_files":%s,"reviews":%s,"runs":%s,"omnifork":"%s"}\n' \
    "$(date -u +%F)" "$from" "$to" "$version" "$(count "$from..$to")" "$(count "($TRUNK)..$after")" \
    "$before" "$after" \
    "$(sort -u "$STATE/conflicts" 2>/dev/null | cut -f1 | sort -u | wc -l | tr -d ' ')" \
    "$(sort -u "$STATE/conflicts" 2>/dev/null | wc -l | tr -d ' ')" \
    "${reviews:-0}" \
    "$(wc -l <"$STATE/runs" | tr -d ' ')" \
    "$(git -C "$OMNIFORK_DIR" describe --always --dirty 2>/dev/null)" >>"$ROOT/scripts/aoki/sync-log.jsonl"
  fold scripts/aoki/sync-log.jsonl
}

case "$MODE" in
  status)
    if [[ -d "$STATE" ]]; then
      log "sync in progress"
      if [[ -n "$(conflicted)" ]]; then log "resolve these, lowest first:"; show_conflicts; fi
      [[ -s "$REVIEWS" ]] && log "places to review: $REVIEWS"
    else
      log "no sync in progress"
    fi
    j log -r "($TRUNK)..$(tip) | $TRUNK"
    exit 0 ;;
  abort)
    [[ -d "$STATE" ]] || { log "no sync in progress"; exit 0; }
    omnifork undo || log "omnifork had no sync to undo"
    rm -rf "$STATE"
    exit 0 ;;
esac

if [[ ! -d "$STATE" ]]; then
  # The space goes where the verify workspace is, which AOKI_VERIFY_WS can put on another disk.
  verify_disk="$VERIFY_WS"
  while [[ ! -d "$verify_disk" ]]; do verify_disk="$(dirname "$verify_disk")"; done
  free_gb="$(df -Pk "$verify_disk" | awk 'NR==2 {print int($4 / 1048576)}')"
  # An existing verify workspace is reused, so only a first sync needs room to create one.
  need_gb=5
  [[ -d "$VERIFY_WS" ]] && need_gb=2
  [[ "$free_gb" -ge "$need_gb" ]] || die "only ${free_gb}G free; a sync needs about ${need_gb}G for the verify workspace"
  # A non-empty @ would be taken as the top of the stack and carried as an Aoki change.
  [[ -n "$(revs '@ & (empty() | ::main)')" ]] \
    || die "the working copy has changes; squash them into the change they belong to or discard them, then run this again"
  before="$(tip)"
  [[ -n "$before" ]] || die "no Aoki change found above $TRUNK"
  mkdir -p "$STATE"
  echo "$(commit "heads(::$before & ::($TRUNK))") $before $(revs "$before")" >"$STATE/start"
  if [[ -f "$ROOT/scripts/aoki/resolve-i18n-catalogs.ts" ]]; then
    cp "$ROOT/scripts/aoki/resolve-i18n-catalogs.ts" "$STATE/resolve-i18n-catalogs.ts"
  fi
  if [[ -f "$ROOT/.omnifork.toml" ]]; then
    cp "$ROOT/.omnifork.toml" "$STATE/.omnifork.toml"
  fi
  # The catalog resolver must run upstream's own gt: an older install fails on upstream's new source
  # and leaves every catalog conflicted.
  if [[ -f "$STATE/resolve-i18n-catalogs.ts" ]]; then
    log "installing upstream's dependencies in $VERIFY_WS for the catalog resolver"
    j git fetch --remote upstream
    { ws_at "$TRUNK" && (cd "$VERIFY_WS" && pnpm install --frozen-lockfile --silent); } \
      || { rm -rf "$STATE"; die "could not install upstream's dependencies in $VERIFY_WS"; }
  fi
fi
date -u +%FT%TZ >>"$STATE/runs"

while :; do
  rc=0
  sync_args=(sync --no-verify)
  [[ ! -f "$STATE/fetched" ]] || sync_args+=(--no-fetch)
  [[ ! -f "$STATE/resolve-i18n-catalogs.ts" ]] || sync_args+=(--catalog-resolver "$STATE/resolve-i18n-catalogs.ts")
  if [[ -f "$STATE/.omnifork.toml" ]]; then
    sync_args+=(--config "$STATE/.omnifork.toml")
  elif [[ -f "$ROOT/.omnifork.toml" ]]; then
    sync_args+=(--config "$ROOT/.omnifork.toml")
  fi
  AOKI_REPO_ROOT="$ROOT" AOKI_VERIFY_WS="$VERIFY_WS" omnifork "${sync_args[@]}" || rc=$?
  refresh
  if [[ "$rc" == 0 || "$rc" == 2 ]]; then
    touch "$STATE/fetched"
  fi
  [[ "$rc" == 0 ]] && break
  [[ "$rc" == 2 ]] || die "omnifork failed; the repo is as it left it (--abort restores it)"
  resolve_lockfile && continue
  resolve_html_assets && continue
  resolve_wrapped_page && continue
  note_conflicts
  if [[ -n "$(conflicted)" ]]; then
    die "resolve the changes above in place (jj new <the commit id above>; fix; jj squash), lowest first, then run this again (or --abort)" 2
  fi
  die "decide the places listed in $REVIEWS, fix the ones that need Aoki's name in the change named there, then run this again" 2
done

read -r from before _ <"$STATE/start"
top="$(tip)"
[[ -n "$top" ]] || die "the change that was the top of the stack is gone; put @ on the new top and run this again"
[[ -n "$(revs "($TRUNK) & ::$top")" ]] \
  || die "the Aoki stack is still on its previous base; check whether a release tag made the fork stack immutable" 2
if [[ "$from" == "$(commit "$TRUNK")" ]]; then
  rm -rf "$STATE"
  log "already on $TRUNK ($(j log --no-graph -r "$TRUNK" -T 'commit_id.short()')); nothing to do"
  exit 0
fi

settle "$top"
# Version checks use upstream.json to validate the SwiftUI build settings.
record_base
top="$(tip)"
verify "$top" || die "verification failed; fix it in the change responsible (jj new <its commit id>; fix; jj squash), then run this again (or --abort)" 3
top="$(tip)"
"$ROOT/scripts/aoki/check-local-only.sh"
record "$top"
# Keep the accepted tip before this sync so check:changed can verify only this sync's delta.
printf '%s\n' "$before" >"$ROOT/.jj/aoki-sync-base"
rm -rf "$STATE"
log "done: on $(j log --no-graph -r "$TRUNK" -T 'commit_id.short() ++ " " ++ description.first_line()'), Aoki stack:"
j log -r "($TRUNK)..$(tip)" --no-graph -T '"  " ++ change_id.short(8) ++ " " ++ description.first_line() ++ "\n"'
log "next: vp run check:changed --base-tree $before at the top of the stack, then the retro in .agents/skills/sync-upstream/SKILL.md"

}

main "$@"
