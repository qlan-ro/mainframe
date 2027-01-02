# Rust build constraints

Use this reference when changing Cargo configuration, launch/packaging paths, or reclaiming build artifacts.

The daemon (`packages/core-rs`) and Tauri shell (`packages/app-tauri/src-tauri`) are separate Cargo workspaces. Keep them separate: merging would change profile scope and feature unification, including the shell's release LTO and panic settings.

The shell takes one crate of the daemon by path: `mainframe-config`, the rule for the data folder and auth secret. Keep its dependencies to ones the shell already has, its `rust-version` no newer than the shell's, and its `version` fixed, because a release stamps the daemon workspace but not the shell's lock file. After a change to its manifest, update both `Cargo.lock` files.

Keep the development debug-information caps in both manifests:

```toml
[profile.dev]
debug = "line-tables-only"

[profile.dev.package."*"]
debug = false
```

The daemon workspace compiles only `mainframe-server` incrementally. After an edit, its unit tests then build in about 25 seconds instead of 140, for 1.7 GB in each worktree, or 2.9 GB once the integration tests and Clippy ran too. The other crates compile in 11 seconds or less, and incremental files for all crates take twice the space. `CARGO_INCREMENTAL` overrules this, so leave it unset.

Do not set `CARGO_TARGET_DIR`. Daemon discovery and packaging use workspace-local `target/debug` and `target/release` paths, including `packages/core-rs/target`. Supporting a relocated target directory requires updating and validating those consumers first.

For disk cleanup, measure both workspace target directories. `cargo clean --profile dev` in the affected workspace removes development artifacts while retaining release artifacts. Run cleanup only when needed; builds in separate worktrees each create their own artifacts.
