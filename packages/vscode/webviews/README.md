# Stitch VSCode: Custom Webviews

Stitch needs custom webviews to provide editing experiences for various non-code problems. This Vite + Svelte project builds each one as a separate page.

- `<view>.html` is a view's page, and `src/views/<view>` its source.
- `src/lib` and `src/styles` are shared between views. Colors and fonts come from VSCode's theme variables (`--vscode-*`).
- `../shared/index.d.ts` has the messages sent between each view and the extension.
- `../src/webviews.host.mts` (in the extension) loads the built pages.

Run `pnpm dev` to work on views in a regular browser, with sample data and a menu for switching themes.

## Adding a view

1. Add `<view>.html` and `src/views/<view>/main.ts` (see `igor`).
2. Add the view to the list in `vite.config.ts`, and to the links in `index.html`.
3. Add its messages to `WebviewMessages` in `../shared/index.d.ts`.
4. Create a `WebviewHost` for it in the extension.

Views must post `ready` once they're listening for messages, and the extension must respond with everything the view needs. VSCode destroys hidden views (and loses messages sent to them), so views have to be able to start over at any time.
