# Stitch Update

Branch `feat/2026.100.0.1199` updates Stitch for GameMaker IDE 2026.100.0.1199 (runtime 2026.100.0.1133), moves publishing into CI, and overhauls the tooling, dependencies, and Stitch Launcher. What's left is getting it released, then follow-ups.

This is a Windows-first project, but anything we do should ideally also work on Linux and macOS (or fail gracefully there).

## Follow-ups

- [ ] Stitch for VSCode is temporarily published to the Pre-Release channel. Once verified, remove `--pre-release` from its `package` and `vscode:publish` scripts and bump again (the stable version must be higher than the pre-release).
- [ ] Verify the Stitch Launcher and test suites macOS (implemented but untested).
- [ ] Evaluate switching the Stitch for VSCode extension from building .cjs to using actual modules (supported since [1.100](https://code.visualstudio.com/updates/v1_100)).
- [ ] Replace the deprecated `on:` event directives in `packages/vscode/webviews/src/lib/Search.svelte` (Svelte warns on every build).
- [ ] Regenerate `gcdata`'s `cl2.types.auto.ts` (its shape changes under `json-schema-to-typescript` 16 and it will pull in unrelated Crashlands2 data changes).
- [ ] Upgrade to TypeScript 7 once typescript-eslint, svelte-check, and SvelteKit support it.
- [ ] Resolve other low-hanging fixes and features from [the Issues](https://github.com/bscotch/stitch/issues).
