# Aoki

The `aoki` command for [Aoki](https://github.com/rockhounds/aoki), an open-source GUI for
coding agents based on [T3 Code](https://github.com/pingdotgg/t3code). It runs the Aoki server
that the web, desktop, and mobile apps connect to.

This package is a small launcher. On first run it downloads the self-contained `aoki`
executable for your platform from the matching
[GitHub release](https://github.com/rockhounds/aoki/releases) and verifies its checksum.

```sh
npx @rockhounds/aoki@latest
```

Run `aoki --help` for the commands, or `aoki install` to keep `aoki` on your PATH with a
background service.
