---
name: test-aoki-mobile
description: Test Aoki's native iOS and Android apps, including simulator verification and explicitly requested physical-device installs. Use for mobile verification, native-client builds, Metro launch, and mobile pairing.
---

# Test Aoki Mobile

Test `apps/mobile`, the React Native app for iOS and Android. `apps/swift-ios` is the deprecated SwiftUI app ([README](../../../apps/swift-ios/README.md)), kept only for a change that must reach it, such as a contracts move; its build, identities, and pairing route are its own.

## Physical iPhone installation

An explicitly requested install on a user's physical iPhone is separate from
the isolated simulator verification below. It does not require the Device panel
or AgentDevice. Use the existing Mac and physical-device workflow when available;
if the checkout is on another machine, transfer the exact requested source over
an already authorized private route and verify it on the Mac before building.
Do not push or expose a port just to transfer it. If no route is available,
report the specific blocker rather than installing an older build.

For React Native, use the self-contained Release and Personal Team instructions
in [the mobile README](../../../apps/mobile/README.md). Preserve the installed
app's bundle identifier and signing team when updating it, and verify the
build's source, identity, version and successful installation on the phone.
Do not uninstall the app or inspect its data container. Do not manually close
or interact with it unless requested. An install does not by itself verify UI
behavior; report those separately.

## Open the device

For isolated mobile verification:

Call `device_list`, then `device_open` with the selected host and device IDs.
Aoki boots the device and shows its live stream in the Device panel. Follow its
returned `quickStart`, using the exact `agentDevice.command` and all `targetArgs`
on every operation. Use `device_screenshot` to inspect the screen.

If Aoki device tools or the selected simulator are unavailable, report the
blocker and stop this verification. Do not switch to another automation system.
This does not block a separately requested physical-device install.

## Use an isolated backend

Reuse this task's healthy backend. Otherwise run `vp run dev` from the
repository root, retain its terminal session, and read the actual backend port
from the dev-runner output. Use the worktree's ignored `.aoki` state. Never run
against `~/.aoki/userdata`. The Browser panel is not required for this workflow.

Test with meaningful project and thread data. Read the shared
[SQLite fixture reference](../test-aoki-app/references/sqlite-fixtures.md) only
when inspecting or seeding SQLite. Stop the test server before fixture writes.

## Launch the selected client

For the deprecated SwiftUI app, build `apps/swift-ios/Aoki.xcodeproj`, scheme `Aoki`, configuration `Debug`, for the selected iOS simulator. Install and launch `io.github.rockhounds.aoki.swiftui.dev` with the returned AgentDevice command and target arguments. Pair through its native connection screen with a credential from the isolated backend. Do not start Metro or run the Expo helper for SwiftUI.

### React Native Aoki Dev

From the checkout being tested on the selected device host, run:

```bash
vp run mobile:install <ios|android> <device-id>
```

This installs the dev client for the checkout's native fingerprint: from the
device, the local cache, or the shared cache in seconds, building once only
when no machine has that fingerprint yet: in the `Mobile Dev Client` workflow
on Blacksmith when HEAD is pushed and `gh` may dispatch it (the command waits),
otherwise here (5-15 minutes, logged to the file it names). The device id may be omitted when exactly one device is booted. It
prints one JSON line; on failure it names the next command. Mobile verification
includes that step unless the user prohibits it.

For a device you opened in an agent-device session elsewhere (a device pool,
cloud, or remote host), run `vp run mobile:install <ios|android> --session <s>
--config <file>` from the directory you opened the session in, passing the
`--config` file from `device_open`'s `targetArgs`. Without it, a device pool's
gateway refuses the install, wrongly saying agent-device is too old. It installs
the cached build into that session (`--abi arm64-v8a` for an ARM Android device;
pool Android emulators are x86_64, the default; `--metro <url>` also opens it
against Metro). Without a cached build for this checkout it builds first, which can
outlast the lease, so run `vp run mobile:install <ios|android> --prepare` (with
the same `--abi`) before you open the device.

For the Nitro UI trial port (`apps/mobile-nitro`), add `--app nitro` to the same
commands instead of building it with Xcode or Gradle. It installs
`com.t3tools.nitrotrial.dev` (Android: `com.t3tools.nitrotrial`); run
`vp run start` in `apps/mobile-nitro` and pass the dev server as launch
arguments: `-NitroUIDevServerURL <url>` on iOS, `--es NitroUIDevServerURL <url>`
on Android (`--metro <url>` does this for a session).

Start `vp run dev:client` from `apps/mobile`, or reuse a healthy Metro belonging
to this checkout. Open its printed development-client URL with AgentDevice
`open io.github.rockhounds.aoki.dev <url>` and all returned target arguments.
The device must be able to reach both Metro and the isolated backend.
Append `&disableAutoLaunch=1&disableFab=1` to the development-client URL query
when developer chrome would obscure screenshots or taps; the SDK 58 dev client
applies these preferences before the app loads.

## Pair and verify

For React Native, use the helper from the repository root, with the returned executable and target
arguments stored in `agent_device_command` and the Bash array
`agent_device_target_args`:

```bash
.agents/skills/test-aoki-mobile/scripts/pair-client.sh \
  <server-port> <base-dir> <device-reachable-backend-origin> \
  "$agent_device_command" "${agent_device_target_args[@]}"
```

It issues a fresh credential and opens Aoki Dev's existing pairing route
through AgentDevice. For a backend on the device host, use
`http://127.0.0.1:<server-port>` on iOS or `http://10.0.2.2:<server-port>`
on Android. For a remote backend, use its reachable origin.

Confirm the intended projects appear, exercise the affected flow, and capture
evidence. Actually inspect the screenshots (`device_screenshot`) as a user using
the feature—check layout, visual hierarchy, touch ergonomics, and flow—and
iterate on anything that feels off until you are satisfied before handing back.
Retain the app and environment while iterating. At teardown, remove
the disposable connection, close the AgentDevice session, call `device_close`,
and stop only your backend and Metro processes.

## Accessibility audit

For mobile UI changes, run the local `mobile:audit` CLI on the touched screens
with the session's AgentDevice launcher:

```bash
vp run mobile:audit capture --platform <ios|android> --screen <name> \
  --out /tmp/mobile-audit/after --agent-device "$agent_device_command" \
  -- "${agent_device_target_args[@]}"

# Compare against a base capture (exits non-zero on regressions):
vp run mobile:audit compare --before /tmp/mobile-audit/before \
  --after /tmp/mobile-audit/after --out /tmp/mobile-audit/diff \
  --fail-on-regression

# Or annotate a single capture when there is no baseline:
vp run mobile:audit report --dir /tmp/mobile-audit/after \
  --out /tmp/mobile-audit/report
```

Attach the generated `report.md` summary and annotated PNG(s) to your response
to the user (embedded by absolute file path) and to the PR description (uploaded
via `ghdrop` or forge assets; never commit generated audit artifacts).
