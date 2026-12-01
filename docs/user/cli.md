# CLI reference (`aoki`)

The `aoki` command runs and manages Aoki servers, background services, remote access, threads, workflows, and diagnostics. Run `aoki --help` or `aoki <command> --help` for full flags.

See [Install Aoki](./install.md#command-line) for installation (`curl -fsSL https://raw.githubusercontent.com/rockhounds/aoki/main/scripts/install.sh | sh`, `irm https://raw.githubusercontent.com/rockhounds/aoki/main/scripts/install.ps1 | iex`, or `npx @rockhounds/aoki@latest`).

## Running and connecting

| Command                      | Description                                                                                                                      |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `aoki [path]` / `aoki start` | Start a foreground server and open the web app (optionally in a project directory).                                              |
| `aoki serve`                 | Start the server without opening a browser (`--lan`, `--tailscale-serve`, `--host`, `--port`, `--base-dir`).                     |
| `aoki app [path]`            | Open a directory as a project/thread in the running desktop app.                                                                 |
| `aoki up`                    | Interactive setup for remote access (T3 Connect and/or LAN) plus background service (`--connect`, `--lan`, `--no-lan`, `--yes`). |
| `aoki connect`               | Manage T3 Connect (`aoki connect`, `--for <email>`, `request`, `status`, `login`, `logout`, `link`, `unlink`).                   |
| `aoki status`                | Show how other devices can reach this host (`--json`).                                                                           |
| `aoki pair`                  | Generate a one-time pairing URL / QR code (`--tailscale`, `--scope <scope>`).                                                    |

## Background service and updates

| Command                 | Description                                                                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `aoki service`          | Manage the background service (`install`, `status`, `restart`, `uninstall`, `protect [--undo]`). See [Background service](./background-service.md). |
| `aoki update [version]` | Update `aoki` and the service (`--channel nightly`, `--allow-downgrade`, `--yes`).                                                                  |
| `aoki install`          | Install this version as the `aoki` command. To install the background service, run `aoki service install`.                                          |
| `aoki uninstall`        | Remove the launcher, background service, and downloaded versions (keeps `~/.aoki/userdata` and `service.env`).                                      |

## Threads, projects, and workflows

| Command         | Description                                                                                                                                                                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `aoki thread`   | Script threads on the host (`start`, `send`, `show`, `configure`, `settle`, `unsettle`, `list`; supports `--wait`, `--json`, `--worktree`, `--local`, `--provider`, `--model`, `--option`). See [Host scripts](./outside-agents.md#host-scripts-aoki-thread). |
| `aoki project`  | Manage projects on the host (e.g. `aoki project add <path> --track <folder>`).                                                                                                                                                                                |
| `aoki workflow` | Start and steer durable workflows (`start`, `list`, `show`, `resume`, `cancel`, `questions`, `signal`, `withdraw`, `hooks`, `store`). See [Workflows](./workflows.md).                                                                                        |

## Environments, auth, themes, and policy

| Command            | Description                                                                                                                                                                             |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `aoki environment` | Name this environment on every device (`aoki environment name "Big Box"`, `--reset`), or link peer environments (`link <addr> --pairing-code <code> --access <mode>`, `--from <file>`). |
| `aoki auth`        | Manage pairing codes, sessions, and T3 Connect device approvals (`pairing create`, `session list/revoke/issue`, `connect-device list/approve/revoke`).                                  |
| `aoki theme`       | Manage server-published themes (`set <id>`, `clear`, `show`). See [Appearance](./appearance.md#environment-themes).                                                                     |
| `aoki policy`      | Validate, inspect, sign, and generate MDM/GPO templates for [managed policies](./managed-policy.md) (`check`, `show`, `settings`, `templates`, `sign`).                                 |

## Diagnostics and maintenance

| Command              | Description                                                                                                                                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `aoki doctor`        | Inspect database size and reclaim disk space (`--dry-run`, `--fix`); names a settings file it cannot read.                                                                    |
| `aoki browser setup` | One-time Linux host setup (AppArmor sandbox profile, libraries, fonts) for the headless preview browser.                                                                      |
| `aoki browser open`  | Open a URL in the thread's built-in browser or the default browser; Linux terminals use it as `BROWSER`.                                                                      |
| `aoki trace summary` | Summarize local server trace latency and errors (`--since 30m`, `--limit 50`).                                                                                                |
| `aoki triage`        | Launch Claude Code, Codex, or Antigravity in your terminal with the Aoki triage playbook.                                                                                     |
| `aoki feedback`      | With [your own analytics endpoint](./telemetry.md#agent-feedback), send or inspect agent feedback reports (`list [--json]`, `--kind`, `--subject`, `--expected`, `--actual`). |
