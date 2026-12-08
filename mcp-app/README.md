# BAE Studio for Claude (MCP App) · proof of concept

The BAE Studio photography studio as an interactive MCP App inside Claude. Each person uses their **own** Claude and their **own** Magnific account. This server never receives a Claude or Magnific credential and never calls Magnific.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/SamerNajadaUI/bae-image-studio-web/tree/main/mcp-app)

## How it works
1. The person adds this server in Claude as a custom connector (no sign-in) and connects Magnific (`https://mcp.magnific.com`) with their own Magnific account.
2. They ask Claude "Open BAE Studio". Claude calls `bae_studio_open`; the studio view opens in the chat (inline, full screen where the host allows).
3. In the view they pick a character and an outfit from the shared BAE library, write the brief, choose Seedream 5.5 or Nano Banana 2, and press **Create picture**.
4. The view sends one message to Claude (`ui/message`). Claude calls `bae_studio_brief_pack`, which returns the BAE house rules (the same locks as the artifact studio) and the exact steps.
5. Claude uses the person's own Magnific connector: uploads the two library sheets by public link (`creations_upload_image`), writes the prompt, runs `images_generate` with both references, waits, then calls `bae_studio_deliver`.
6. The view polls its own server (`bae_studio_poll`, app-only) and shows the picture.

Cost: Claude usage comes from the person's own Claude plan; image credits from their own Magnific account.

## Why it is built this way (from the MCP Apps spec 2026-01-26)
- A view may call tools only on its own server ("from the same server connection only"). It cannot call Magnific directly, so the image is made by Claude through the person's Magnific connector.
- A view only receives the result of the tool call that opened it, so later results come back through `bae_studio_deliver` + polling.
- `ui/update-model-context` keeps Claude informed of the studio's current choices.

## Tools
| Tool | Who sees it | What it does |
|---|---|---|
| `bae_studio_open` | Claude + view | Opens the studio view, creates a session (24 h) |
| `bae_studio_brief_pack` | Claude | BAE rules + reference links + steps for one picture |
| `bae_studio_deliver` | Claude | Puts the finished Magnific image (only `pikaso.cdnpk.net` links) on the session board |
| `bae_studio_poll` | view only | Reads the session board |

## Files
- `src/server.ts` tools and the view resource · `src/worker.ts` Cloudflare Worker (`/mcp`, `/lib/*`, landing page)
- `src/rules.json` the studio's own brand locks, copied from `app.js` by `npm run rules`
- `src/library.json` + `public/lib/` the shared library (proof: one character, one outfit)
- `view/` the studio view (bundled into `dist/studio.html` by `npm run build`)

## Local test
`npm install && npm run dev`, then the official `ext-apps/examples/basic-host` with `SERVERS='["http://127.0.0.1:8787/mcp"]'`.
