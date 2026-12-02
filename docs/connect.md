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

## Claude Code

Run the `claude mcp add …` line that `npm run connect` printed, then start a
new Claude Code session. `/mcp` lists it.

## Cursor

Cursor → **Settings → MCP → Add new global MCP server**, paste the same
`brand-brain` block into `~/.cursor/mcp.json`, and save.

## ChatGPT

ChatGPT only connects to MCP servers hosted on the internet (HTTPS). This
local prototype can't do that yet. Hosting is a later step. For now:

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

The chat shows a preview image, a link to the editable file, and the PDF path.
For links that open in your browser (rather than as files), keep
`npm run dev` running.

## If it doesn't work

| Symptom | Fix |
|---|---|
| Tools don't appear | Fully quit and reopen the app. Check the paths in the config match `npm run connect`. |
| "PDF export needs Google Chrome" | Install Chrome. The HTML file is still made; use its Export PDF button. |
| Fonts look different in the PDF | Fonts load from Google Fonts, so you need internet access while generating. |
| You edited a template and nothing changed | Brand files are re-read on every call. Only a *new* template folder needs an app restart. |

## A 5-minute all-hands demo

1. "Here's the problem: every tool makes a different-looking deck."
2. In Claude: ask for the Northwind one-pager. Show the preview, open the link, click **Edit**, change a word, drop in a screenshot, **Export PDF**.
3. Ask it to break a rule ("make the headline say we're best-in-class"). Show the brand check catching it.
4. Ask for a conference booth handout. Show the DRAFT watermark and blocked export ("events go through the brand team").
5. Ask for an Instagram post. Show the polite redirect to the brand help channel.
6. "Change one token, and every asset changes." Edit `color.core.amp-blue` in `tokens.json` live and regenerate.
