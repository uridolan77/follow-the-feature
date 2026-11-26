# Where this fits

The question behind this project is “I can see what the app does. Which code makes that happen?” Several open-source projects already solve important pieces of it.

| Project | What it already does well | What Follow the Feature does with it |
| --- | --- | --- |
| Floorplan | Maps an application, screens, imports, endpoints and cross-file HTTP calls. It recognizes a broad set of frameworks. | Can import its v1 scan, then add control labels, local call paths, selected router conventions and observed HTTP statuses. [Floorplan](https://github.com/haydenschmitty/floorplan) |
| Understand Anything | Generates an interactive knowledge graph with domain concepts and guided tours using coding agents. | An alternative when you want the broader architectural explanation. Our CLI can rebuild its narrower source-linked tour offline. [Understand Anything](https://github.com/Egonex-AI/Understand-Anything) |
| CodeTour | Gives a maintainer an editor-native way to record and play a curated sequence of source locations. | Writes ordinary CodeTour files so a developer can open or edit the discovered steps in VS Code. [CodeTour](https://github.com/microsoft/codetour) |
| Playwright | Records a browser session's HTTP requests and responses in a HAR. | Reads a HAR alongside the source walk. The included example records a real interaction. [Playwright recording](https://playwright.dev/docs/api/class-browser#browser-new-context-option-record-har) |

JavaScript and TypeScript analysis uses Babel's parser and scope-aware traversal. HTML source locations and control labels come from parse5. These are the project's direct parsing dependencies. The Floorplan index, HAR and CodeTour integrations use public file formats. [Babel parser](https://babeljs.io/docs/babel-parser) · [Babel traverse](https://babeljs.io/docs/babel-traverse) · [parse5](https://parse5.js.org/)

## A comparison you can reproduce

Pocket List deliberately uses a router made of arrays with an HTTP method, an anchored regular expression and a handler. On its seven input files, Floorplan's deterministic scanner found **three resolved file imports, zero route declarations and zero HTTP matches**. Follow the Feature found **both** route declarations. It linked the Archive button to both the write request and the list refresh. A browser capture contains a successful archive request and two list reads across the session. [Generated tour](../examples/TOUR.md) · [Router](../examples/pocket-list/server.mjs) · [Capture notes](../examples/evidence/README.md)

The comparison covers this router shape and the scanner at the pinned revision. Floorplan also provides an agent-guided map, and its scanner supports other route-table conventions. On a separate small Express control, the same Floorplan scanner returned three routes and one request link. Follow the Feature accepted all four records. [Floorplan revision](https://github.com/haydenschmitty/floorplan/tree/94f81b463b7617e06d873ac71323ce71644c8399)

Run the comparison from the Follow the Feature checkout with Floorplan in a sibling directory.

```sh
git clone https://github.com/haydenschmitty/floorplan.git ../floorplan
git -C ../floorplan checkout 94f81b463b7617e06d873ac71323ce71644c8399
node ../floorplan/skills/floorplan/scripts/scan.mjs examples/pocket-list --out ../floorplan-results/.cache/scan.json
node bin/follow-the-feature.mjs examples/pocket-list --floorplan ../floorplan-results/.cache/scan.json --har examples/evidence/pocket-list.har
```

## Reading an incomplete tour

- Starting at a React control requires a statically recoverable label or accessible name. Destructured callback props are followed when the visible bindings lead to one implementation. Runtime-generated component registries and arbitrary state-machine transitions require more context.
- Local relative ES module imports and ordinary function calls are supported. The native module resolver does not expand TypeScript path aliases, runtime plugin imports or separate deployment repositories.
- The native route match uses method and path. Middleware order, runtime mounting and a production deployment can all change which handler serves a request. Multiple candidates stay visible.
- A possible filesystem write can be inside a conditional branch. Database, queue and external-service operations currently need a developer to continue the trace. Browser storage is visible in source and outside the scope of a HAR.
- A captured response can belong to a different revision. Even HTTP 200 does not prove a particular UI caller, handler, state change or business outcome. The same session-wide count may appear next to several candidate paths.
- The source inventory includes JS, TS and HTML. The tool follows direct calls to a bounded depth and skips binary, generated, hidden and oversized source files. Files ignored by Git stay outside the scan unless already tracked.

[Public React example](real-world.md)
