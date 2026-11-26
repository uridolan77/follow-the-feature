# Follow the Feature

Pick something you can do in an app. Find the code you would change.

[Read the generated **Archive item** walkthrough](examples/TOUR.md#archive-item) · [See a real React app](docs/real-world.md) · [Compare the tools](docs/comparison.md)

For an interactive version, download the [offline example](examples/DEMO.html?raw=1) and open it in your browser. The example also includes an [editor tour](examples/pocket-list/.tours/archive.tour) for the Pocket List workspace.

Suppose you inherit a little reading-list app. Where do archived books go? The walkthrough starts at the button, opens the click handler, follows its imported request function, finds the matching server route, and lands on the file write. Pick **Compact view** and you end up at a browser-storage key instead. Every step links to source.

## Try it

Use Node.js 22 or newer. From this checkout, run the demo.

```sh
npm ci --ignore-scripts
npm run demo
```

The demo uses the included Pocket List app and a browser recording. The scanner runs locally. It needs no model, account, or running application. It reads the other project's files without installing its dependencies or running its scripts.

## Use it on your app

Give it a checkout of a JavaScript or TypeScript web app. The default output is Markdown. The overview collects the project's own description, entry files, package scripts and source folders.

```sh
node bin/follow-the-feature.mjs ../my-app
node bin/follow-the-feature.mjs ../my-app --pick "archive"
node bin/follow-the-feature.mjs ../my-app --out ../my-app/FEATURES.md
node bin/follow-the-feature.mjs ../my-app --format html --out ../feature-tour.html
```

Commit `FEATURES.md` to give readers links that open the code on GitHub. Open the standalone HTML in any browser to search actions and expand source excerpts offline. Use `--no-snippets` for an HTML or JSON export containing paths and line numbers only.

| If you already have | How to use it |
| --- | --- |
| A Floorplan v1 index | Add `--floorplan /path/to/scan.json`. Both source files for a request link must match Floorplan's recorded hashes. |
| A browser HAR | Add `--har session.har`. For multiple origins, include `--origin http://localhost:3000`. The tour counts HTTP method, path and status matches. |
| CodeTour in VS Code | Add `--pick "archive" --format tour --out ../my-app/.tours/archive.tour` and open **my-app** as your workspace. |
| Another tool that reads JSON | Add `--format json` for the inventory, ordered steps, file anchors, coverage and recording summaries. |

## What it follows today

- HTML controls with explicit event bindings and statically labelled JSX controls. Locally imported callbacks and simple React callback props can be followed across files.
- Same-origin `fetch`, straightforward Express-style registrations, same-file Express router mounts, Next.js App Router API handlers, and arrays of method, path and handler. Named helpers such as `put('/api/…')` get an explicit inference label.
- Browser storage writes and a limited set of Node filesystem writes. A test that mentions a route appears as a link to read.

A registered handler is a candidate. If several handlers match, the tour lists the alternatives. Where a named control has an identifiable binding but no recognized effect, the tour shows where the trace stops. A browser recording confirms only that a matching request received the recorded status. Each detected test link points to its source.

Runtime-generated controls, dynamic dispatch, queues, database clients and other languages can leave gaps. The scan details include skipped source files and unsupported fetch calls. [Scope, examples and comparisons](docs/comparison.md)

## Help someone understand their repo

Try one action you already know well. Can a second developer find the correct edit location from the tour alone? If the path breaks, open an issue with the smallest shareable example, the step where the trace stops and the file you expected. A contribution can be one small fixture and the change that makes that path work.

```sh
npm test
node --test examples/pocket-list/app.test.mjs
```

[MIT license](LICENSE)
