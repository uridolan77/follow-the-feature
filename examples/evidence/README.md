# The Pocket List recording

A Chromium browser opened the included app with a fresh temporary data file, enabled **Compact view**, and pressed **Archive item**. The page then showed “All caught up”. Playwright recorded the browser requests. The sample HAR includes only the three API entries, with headers, cookies, query data and bodies removed.

| Request | Recorded result |
| --- | --- |
| Initial list load, GET `/api/items` | 200 |
| Archive, POST `/api/items/1/archive` | 200 |
| List refresh, GET `/api/items` | 200 |

The scanner groups requests across the capture, so both reads count towards GET `/api/items`. The capture has no independent observation of a file write or browser storage.

To make your own recording, run `npm start` inside `examples/pocket-list`, open its printed address and use the Network panel in browser developer tools to record the interaction and export a HAR. The sample server chooses a free local port and writes its demo state to the system temporary directory. Stop it with Ctrl+C. Set `POCKET_LIST_FILE` to a fresh file path to start a new list.

From the project root, use `node bin/follow-the-feature.mjs examples/pocket-list --har /path/to/session.har`. Keep raw captures local. A generated report contains normalized source paths and response counts. HTML and JSON also include short source excerpts unless you use `--no-snippets`.
