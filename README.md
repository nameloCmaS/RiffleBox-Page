# RiffleBox Page

RiffleBox Page is a browser extension for building reusable page extraction profiles. It injects a draggable in-page panel, helps generate robust selectors, previews extracted data, and checks whether configured extractors behave consistently against the live DOM and static page source.

## Inspiration

RiffleBox Page is inspired by [ScrapeHero's Web Scraper Chrome Extension](https://chromewebstore.google.com/detail/selectorlib/llgknofgmghejanicfcjdibnhpofaefd).

## Repository Layout

- `manifest.json` - browser extension manifest.
- `src/background.js` - extension action handler, script injection, and extension-local storage bridge.
- `src/panel.js` - vanilla JavaScript in-page panel UI and extraction logic.
- `assets/icon.png` - extension icon.
- `docs/` - single page documentation site.
- `tests/unit/` - Node-based project checks and unit tests.
- `tests/e2e/` - Playwright end-to-end tests.

## Development

Install development dependencies:

```sh
npm install
```

Run linting:

```sh
npm run lint
```

Run unit tests:

```sh
npm test
```

Run end-to-end tests:

```sh
npm run test:e2e
```

## Contributing

Use the commands below before opening a change.

Commit messages must follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/). Use the form `type(scope): description`, for example `fix(selector): preserve multiple preview results` or `docs: update loading notes`.

Install requirements:

```sh
npm install
npx playwright install chromium
```

Run linting:

```sh
npm run lint
```

Run unit tests:

```sh
npm test
```

Run end-to-end tests:

```sh
npm run test:e2e
```

Run the standard non-browser check set:

```sh
npm run check
```

`npm run check` runs linting and unit tests. Run `npm run test:e2e` separately when browser behavior changes.

## Loading The Extension

Load the repository root as an unpacked extension in a Chromium browser, or use the browser's extension tooling for Safari and Firefox.
