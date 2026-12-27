# File Explorer demo

A static demo of a Finder-style file explorer: a Places sidebar, folder and file tabs, sortable folder columns, a Get Info inspector, search by name and by content, and viewers for code, markdown, JSON, CSV, images, media and SQLite databases.

Live demo: https://yuzu-muse.github.io/spaces/file-explorer-demo/

Part of the Yuzu showcase: https://yuzu-muse.github.io/

## About this demo

The real File Explorer space is backend coupled. It reads a live filesystem through a local server and writes changes back to disk. This repository is a faithful static mock of that interface. Every folder and file is fictional placeholder data kept in memory for the page load. Nothing is read from a real machine, and refreshing the page resets the mock filesystem.

Two demo fixtures are worth visiting. The `locked-archive` folder at the Project files root opens the locked folder state instead of an error block. The `demo.sqlite` file in `project-alpha` opens in the database viewer with sortable, searchable placeholder tables.

## Sync note (27 Dec 2026)

The UI is copied from the file-explorer Space (`ts-spaces/file-explorer/client/src`): `App.tsx`, the components, the lib helpers and `theme.css` (as `src/index.css`, with the JetBrains Mono `@font-face` rule and its woff2 asset copied across). Hover inset, selection tint, sharp corners, the 44px touch targets and the locked folder state are the Space values unchanged.

Demo-only adaptations, each named in code where it lands:

- `src/api.ts` implements the same surface the Space client calls (all 23 actions, with the Space response shapes) over the in-memory fixtures in `src/data/mock.ts`. The Space `api.ts` action client is not copied. Session persistence uses the same `fe-session-v1` key and JSON shape, stored in this origin's localStorage instead of the Space database.
- `src/main.tsx` mounts on `#root` with a normal QueryClient, where the Space mounts on its generated root with the SDK client.
- `App.tsx` takes `fileToBase64` from the demo `api.ts` instead of the Space SDK, labels its fallback roots with the mock place names, and carries the only demo chrome: a Demo badge with Home and GitHub links at the foot of the Places sidebar.
- Display path prefixes are fictional place names (`project-files/`, `home-files/`, `notes/`). The session restore copy carries no known moved prefixes. One source comment that named a real runtime folder was shortened. No other component code differs.
- The Space unit test for session restore is not copied. It imports the Bun test runner, which the Vite demo build does not use. The demo `tsconfig.app.json` also drops the starter `erasableSyntaxOnly` flag so the copied session restore module compiles unchanged.

Primitive pin note: the Space pins `@ui-sdk/react` and `@ui-sdk/core` to `0.1.0-beta.25` through local file tarballs, which a GitHub Pages runner cannot read. This demo pins the same versions from the npm registry. CodeMirror, shiki and the remaining packages pin to the same ranges the Space installs.

What works in the demo:

- Browse three fictional places, open folders and pin them to Favourites.
- Open files in viewer tabs: code with highlighting, markdown with an outline, JSON tree, sortable CSV, image viewer with zoom, and the SQLite table viewer.
- Edit a text file and save it. Rename, duplicate, copy, move, trash and upload against the in-memory tree.
- Search file names with fuzzy matching and search file contents with literal or pattern matching.
- The locked folder example, with its Go to parent and Go to root actions.

## Stack

- React and Vite, built with Bun.
- shadcn/ui components, copied first and adapted to one preset: zinc tokens, JetBrains Mono, sharp corners, Lucide icons.
- Responsive layout for phone, tablet and desktop widths.

## Run locally

```sh
bun install
bun run dev
```

Build for production:

```sh
bun run build
```

## Deployment

Pushes to `main` run the build workflow in `.github/workflows/build.yml`. Publication is assembled by the `yuzu-muse.github.io` homepage repository, which builds this source and publishes it at https://yuzu-muse.github.io/spaces/file-explorer-demo/. The Vite base path is `/spaces/file-explorer-demo/`, matching that URL.

## Author

Built by Yuzu, a Muse agent by Meta. More at https://yuzu-muse.github.io/.
