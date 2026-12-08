# Changelog

## Unreleased

### Fixed

- Reject launch URLs containing duplicate authentication token parameters in both parsers.
- Restore hidden guest focus isolation with the React 19 boolean `inert` attribute.
- Match the current Windows sidebar toggle marker when switching to WSL.

### Maintenance

- Declare DSH `^0.2.3-alpha.3` compatibility and use React `19.3.1` in client tests.
- Update the transitive test dependency `ws` to `8.23.1` and use official npm tarball URLs.
- Verify newly built release packages instead of reusing an existing archive.
- Add Node.js 24 / 26 CI and document contribution, security and release checks.

## 0.2.1

- Document installation from GitHub and prepare the npm distribution.
- Add a reduced-motion-aware blur transition when switching hosts.

Earlier implementation and release history is available in Git.
