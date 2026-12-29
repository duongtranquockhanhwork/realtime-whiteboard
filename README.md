# Phấn, a real-time whiteboard

Several people draw on one board from different computers. When somebody loses their connection they keep drawing, and their work is merged when they come back. *Phấn* is Vietnamese for chalk: the light theme is a whiteboard with markers, the dark one a school blackboard.

<!-- Screenshot: run the app, save one as docs/screenshot.jpg, then remove this comment's first and last line.
![Two browser windows on one board. The left one goes offline, both keep drawing, and the drawings merge on reconnect](docs/screenshot.jpg)
-->

## What it does

- **Draw together.** Pen, shapes, arrows, sticky notes and text. Strokes appear on the other screens while they are being drawn, with everybody's cursor, name and selection.
- **Work offline.** Changes are kept in the browser, survive closing the tab, and merge on reconnect.
- **Undo your own work.** Ctrl+Z never takes back somebody else's change.
- **Type in the same note at once**, including with input methods that compose letters, such as Vietnamese Telex.
- **Share by link.** No accounts. The link is the key to the board.
- **Save as PNG**, copy and paste, multi-select, resize, zoom, pinch, keyboard shortcuts (press `?`).

## Run it

Needs Node 22.12 or newer.

```bash
npm install
npm run build
npm start          # http://localhost:8787
```

Open the sample board, then open its link in a second window. To try offline mode, set the network to "Offline" in the browser's developer tools.

For development, `npm run dev` starts the server and Vite with hot reload on http://localhost:5173.

| Variable | Default | |
|---|---|---|
| `PORT` | `8787` | |
| `HOST` | all interfaces | |
| `DATA_DIR` | `data` | where boards are stored |
| `ALLOWED_ORIGINS` | none | other websites that may connect, separated by commas |

## How it works

```mermaid
flowchart LR
  subgraph Browser
    UI[React UI] --> Board
    Canvas[Canvas stage] --> Board
    Board[Board API] <--> Doc[(Y.Doc)]
    Doc <--> IDB[(IndexedDB)]
    Doc <--> Sync[SyncClient]
  end
  subgraph Server
    Conn[Connection: limits, checks] <--> Room[Room: merged Y.Doc]
    Room --> Log[(Append-only log)]
  end
  Sync <-->|binary WebSocket| Conn
```

| Folder | Contents |
|---|---|
| `src/board` | The whiteboard itself: schema, edits, undo, geometry, text merging. No DOM, no network. |
| `src/sync` | Connection, handshake, reconnecting, "saved" tracking. Runs in the browser and in Node. |
| `src/server` | Rooms, storage, limits. |
| `src/client` | Canvas stage, gestures and React UI. |
| `src/shared` | Wire protocol and room ids. |

**Conflicts.** The board is a CRDT, using [Yjs](https://github.com/yjs/yjs). Each element is a map whose fields merge separately, so one person can move a note while another recolours it. Two people changing the same field get one of the two values, the same one everywhere. I use Yjs for the merge algorithm; the wire protocol, sync client, server and storage are written for this project.

**Reconnecting.** On every connection both sides send a state vector, a short summary of what they have, and reply with exactly what the other is missing. There is no queue of offline edits to replay, so a blip and a day offline take the same path.

**"Saved" means saved.** The client sends numbered checkpoints. The server answers only after everything before the checkpoint has been synced to disk. The same message works as a heartbeat, which finds connections that are dead but still look open.

**Storage.** Each board is one append-only file of updates with a length and CRC-32 per record. A crash can damage only the last batch, which is detected and dropped on the next start. The file is rewritten as a single snapshot once it has doubled in size.

**Drawing.** The canvas reads plain objects that are refreshed only for elements that changed, not the CRDT. Pointer input is applied once per frame, and stroke outlines are cached across moves.

## Design decisions

| Decision | Why | Cost |
|---|---|---|
| CRDT, not operational transformation | Offline edits merge without a server deciding the order | Deleted items leave small tombstones in the document |
| Strokes stored in the document while being drawn | Only new points are sent, and a crash keeps what was drawn | More, smaller updates in the log until it is compacted |
| Undo steps split at gestures, not by time | One slow stroke is one step, two quick clicks are two | Every tool has to mark where a gesture starts |
| Fractional index strings for stacking order | Bringing something to the front changes one element | Equal keys are possible, so ties are broken by id |
| Colours stored by name | "Ink" is dark on the whiteboard and light on the blackboard | No free colour picker |
| Canvas, not one DOM node per element | One paint path for the screen and for PNG export | Hit testing is done by hand, and the drawing is not readable by screen readers |
| Log files, not a database | No service to install, and appending costs the size of the change | One server process per data folder |

## Security

The server treats clients as untrusted. It checks the `Origin` header, message format and size, and room ids; limits the message rate, board size and send buffer; and lets a connection publish only its own cursor. Clients also check every element they read, because anyone with the link can write to the board: a broken element is skipped.

## Tests

```bash
npm test           # unit and integration
npx playwright install chromium
npm run test:e2e   # two or more real browsers
```

- **Unit**: merging, undo, text diffing, geometry, log recovery after truncation and corruption, protocol.
- **Integration**: real server, sockets and files. Offline merging, server restarts, dead connections, hostile clients, and a run of 800 random actions by four clients that keep dropping out, which must end with four identical boards.
- **Browser**: two separate browser profiles drawing together, going offline and merging, closing the tab while offline, undoing, and typing in the same note.

## Measurements

From `npm run bench` with Node 22.24 on a 4-core cloud VM (Intel Xeon, 2.1 GHz). Server and clients ran on the same machine, so **these numbers contain no network delay**.

One person drags a shape at 60 changes a second for 5 seconds. Time until the other clients have each change:

| People on the board | Changes delivered | Median | p95 | p99 |
|---:|---:|---:|---:|---:|
| 2 | 300 of 300 | 1.0 ms | 1.3 ms | 4.4 ms |
| 10 | 2,700 of 2,700 | 1.1 ms | 1.7 ms | 2.4 ms |
| 50 | 14,700 of 14,700 | 1.4 ms | 2.1 ms | 2.7 ms |

A board with 1,000 sticky notes is 164 KB on disk, and a new client had all of it 22 ms after starting to connect. Sending a 1,000-point stroke as it is drawn, 4 points per frame, takes 11 KB; resending the whole stroke as JSON on every frame would take 1.2 MB.

## Limits

- One server process. Running several would need each board pinned to one of them, or a message bus between them.
- Anyone with the link can edit. There are no read-only links or accounts.
- The page itself is not cached for offline use: a board that is open keeps working, but loading the site needs a connection.
- Undo history is lost on reload.

## Credits

[Yjs](https://github.com/yjs/yjs) (CRDT, awareness, IndexedDB storage), [perfect-freehand](https://github.com/steveruizok/perfect-freehand) (stroke outlines), [fractional-indexing](https://github.com/rocicorp/fractional-indexing), [ws](https://github.com/websockets/ws), [sirv](https://github.com/lukeed/sirv), React, [Lucide](https://lucide.dev) icons, and the fonts Patrick Hand and Be Vietnam Pro.
