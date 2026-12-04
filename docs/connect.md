# Connect Brand Brain to your AI tools

Brand Brain runs on your computer. Your chat app starts it in the background
when it needs it. You don't have to keep a terminal open for the chat apps.

First, once:

```bash
cd brand-brain
```

```bash
npm install
```

Then run this. It prints the exact settings for your computer:

```bash
npm run connect
```

## Claude Desktop

1. Claude menu → **Settings → Developer → Edit Config**.
2. Paste the `brand-brain` block that `npm run connect` printed inside `"mcpServers"`.
   Keep any servers that are already there.
3. Quit Claude Desktop completely (⌘Q) and reopen it.
4. In a new chat, click the tools icon: you should see **brand-brain**.

Ask for a one-pager or a deck and the answer includes the **Brand Brain card**:
the asset itself, its brand check and status, **Open** and **Export PDF**.
Open goes full screen: click any text to change it, point at a picture to
replace it, then **Save** (a new version; Claude is told what you changed) and
**Done**. Export PDF downloads the file.

### Try the card without restarting Claude

```bash
npm run card
```

Then open http://localhost:4401. It plays the part of the chat app: it runs
the same tools with the templates' example inputs and shows the card the way
Claude does, with a panel showing what the model sees. Use it while you work
on `server/card/`; Claude Desktop only picks up card changes after a restart.

## Claude Code

Run the `claude mcp add …` line that `npm run connect` printed, then start a
new Claude Code session. `/mcp` lists it.

## Cursor

Cursor → **Settings → MCP → Add new global MCP server**, paste the same
`brand-brain` block into `~/.cursor/mcp.json`, and save.

## ChatGPT

ChatGPT only connects to MCP servers hosted on the internet (HTTPS). This
local prototype can't do that yet. Hosting is a later step: the server needs
to run on AWS, GCP or Azure (through IT), with SSO in front of it, and a
ChatGPT workspace admin has to allow custom connectors. The card is built to
the MCP Apps standard, which ChatGPT also supports, so it should work there
unchanged once the server is hosted. For now:

1. In the hub (`npm run dev` → http://localhost:4400), click **Copy AI brief**.
2. Paste it into ChatGPT with your request.
3. Copy the JSON it returns, then click **Import** (the clipboard icon next to Export) in the hub.

## Try it

> Make a one-pager for Northwind Bank (northwind.com). They're a bank; the
> audience is their product managers; focus on Amplitude Analytics. It's a
> follow-up after our discovery call.

> Build a 7-slide deck for Northwind's product team about fixing onboarding
> drop-off. Put the detail in speaker notes.

> Make me an Instagram post about our launch.
> *(There's no approved template for that, so it should send you to #brand-help.)*

The chat shows the Brand Brain card. Chat apps without MCP Apps support (Claude
Code, Cursor) show a preview image, a link to the editable file, and the PDF path instead.
For links that open in your browser (rather than as files), keep
`npm run dev` running.

## If it doesn't work

| Symptom | Fix |
|---|---|
| Tools don't appear | Fully quit and reopen the app. Check the paths in the config match `npm run connect`. |
| "PDF export needs Google Chrome" | Install Chrome. The HTML file is still made; use its Export PDF button. |
| Fonts look different in the PDF | Fonts load from Google Fonts, so you need internet access while generating. |
| You edited a template and nothing changed | Brand files are re-read on every call. Only a *new* template folder needs an app restart. |
| No card, just text | The chat app doesn't support MCP Apps, or it still runs the old server: quit it completely and reopen it. |
| You changed the card and nothing changed | The card page is built when the server starts. Restart the chat app, or use `npm run card`. |

## A 5-minute all-hands demo

1. "Here's the problem: every tool makes a different-looking deck."
2. In Claude: ask for the Northwind one-pager. The card appears in the chat. Click **Open**, change a word, drop in a screenshot, **Save**, then **Export PDF**. Ask Claude to "make it shorter": it starts from your edited version.
3. Ask it to break a rule ("make the headline say we're best-in-class"). Show the brand check catching it.
4. Ask for a conference booth handout. Show the DRAFT watermark and blocked export ("events go through the brand team").
5. Ask for an Instagram post. Show the polite redirect to the brand help channel.
6. "Change one token, and every asset changes." Edit `color.core.amp-blue` in `tokens.json` live and regenerate.
