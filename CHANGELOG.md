# Changelog

## 0.3.1 — 2026-12-23

- Keep the switcher exclusive to Windows Desktop when DSH 0.4 shares the title bar marker with Linux. Retain DSH 0.3 support.

## 0.3.0 — 2026-12-14

- Promote the tested `0.3.0-rc.2` plugin to stable.
- Publish as `@habaneraa/dsh-desktop-host-switcher`, preserving existing settings and RPC paths.

## 0.3.0-rc.2 — 2026-12-13

- Accept DSH `>=0.3.0-rc.1` with no upper bound, including later prereleases under DSH's version rules.
- Return to the local view when another client stops or replaces the WSL instance. Detach failed guests before reconnecting.
- Require a successful installation check for the current target before saving WSL as the default.

## 0.3.0-rc.1 — 2026-12-08

Release candidate. DSH `^0.2.3-alpha.3` is required on both Windows and WSL. Target-version Windows Desktop acceptance remains on the release checklist.

### Fixed

- Verify the launched WSL instance with a per-run nonce/HMAC challenge before exposing its login URL to the guest.
- Reject launch URLs containing duplicate authentication token parameters in both parsers.
- Restore hidden guest focus isolation with the React 19 boolean `inert` attribute.
- Match the current Windows sidebar toggle marker when switching to WSL.

### Maintenance

- Declare DSH `^0.2.3-alpha.3` compatibility and use React `19.3.1` in client tests.
- Update the transitive test dependency `ws` to `8.23.1` and use official npm tarball URLs.
- Verify newly built release packages instead of reusing an existing archive.
- Add Node.js 24 / 26 CI and document contribution, security and release checks.
- Add an opt-in real DSH CLI integration test using an isolated temporary profile.

## 0.2.1

- Document installation from GitHub and prepare the npm distribution.
- Add a reduced-motion-aware blur transition when switching hosts.

Earlier implementation and release history is available in Git.
