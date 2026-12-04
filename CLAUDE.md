# Brand Brain: notes for AI coding agents

Brand designers maintain this repo by prompting agents. Keep changes small,
readable and commented, and explain what you changed in plain language.

## The rules that matter

1. **Layout is brand-owned code. The AI only fills slots.** Never let
   generated copy add markup: slot values go through `{{escaped}}` tags only.
   `{{{raw}}}` is allowed only for `brand.*` and `graphic.*` (trusted files).
2. **Tokens only.** Every color, font, size, space, radius and motion value in
   `templates/**/styles.css` must be `var(--token)` from `brand/tokens.json`.
   `npm test` enforces this. Need a new value? Add a token, run `npm run build`.
3. **Changing a slot limit means re-tuning.** After editing a `schema.json`
   limit, update `examples/long.json` to sit at the new limit and run
   `npm run test:visual`. `long` must fit; `short` must look intentional. If a
   layout change is intended, accept it with `npm run test:visual:update`.
4. **New output type = new folder** in `templates/` (see
   `docs/adding-a-template.md`). Don't add template-specific code to `core/` or
   `server/`; use the template's `handler.js` hook.
5. **`core/` runs in Node AND the browser.** No Node imports there (`fs`,
   `path`, …). File access belongs in `server/load.js` or `hub/loader.js`.
6. **`core/runtime/*.js` are inlined into every output** as plain scripts: no
   imports, no `</script>` in the source, keep them dependency-free.
7. **Never invent claims.** Proof points come from `brand/messaging/messaging.json`.
   Sample data stays marked `sample: true`.

## Where things are

- Slots and limits: `templates/<id>/schema.json`
- Per-slot copy instructions: `templates/<id>/prompts/*.md`
- Writing rules the checker uses: `brand/guidelines/writing-rules.json`
- Review gates, help channel, connectors: `config/brand-brain.config.json`
- MCP tools: `server/index.js` (generate tools are created from each schema)
- In-chat card (an MCP App, shown by Claude and ChatGPT for generate results):
  `server/card.js` (the card resource and its three card-only tools),
  `server/card/card.css` + `card.js` (its look and behaviour, plain browser
  code: no imports, no `</script>`), `server/assets.js` (view, save edits as a
  new version, export). The card frame uses the chat app's styles; only the
  asset inside it is on-brand. Preview it with `npm run card`
  (`scripts/card-host.js`, port 4401).
- Pipeline: `server/generate.js` (validate → check → gates → render → Chrome)
- Hub: `hub/app.js` (shell, routing, themes), `hub/create.js` (Create: the
  prompt box, thread, drafts pane, Send to), `hub/composer.js` (the rule-based
  stand-in for a model: reads a brief, fills slots from approved messaging and
  the user's own words, asks instead of inventing), `hub/anywhere.js` (concept
  page: Brand Brain inside Claude and ChatGPT), `hub/guidelines.js` (living
  guidelines, Ask, Check my copy), `hub/gallery.js` (showcase, collections,
  library, My assets), `hub/generator.js` (the visual editor: canvas, inspector, slide
  strip), `hub/engine.js` (pipeline shared by all of them), `hub/form.js`
  (fields from schema), `hub/ui.js` (menus, toasts, ⌘K palette), `hub/icons.js`
- Hub styles: `hub/hub.css` (shell, editor, shared parts), `hub/views.css`
  (Create, concept page, gallery, guidelines), `hub/themes.css` (the Paper and
  Grid interface themes; `?theme=paper` or `?theme=grid` in the URL)
- The composer never invents claims either: numbers that aren't approved proof
  points are held back and raised as a question. Keep it that way if you swap
  it for a model call.
- Template status in `schema.json`: `"preview"` = hub only; `"available"` =
  approved and offered to chat apps by the MCP server.
- Gallery sample data: `gallery/sample-gallery.json` (fictional people,
  collections, brand team picks).
- Interface colors for the hub and the editor toolbar: `color.ui.*` in
  `brand/tokens.json`. Never use them inside a template.

## Before you finish

```bash
npm run build
```

```bash
npm test
```

```bash
npm run test:visual
```

`npm run demo` regenerates the samples into `output/` if you want to look at them.
