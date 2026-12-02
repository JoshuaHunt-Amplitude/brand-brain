# Adding a template (a new output type)

One folder = one output type = one `generate_*` tool. You don't touch the
server, the hub or the engine.

## The folder

```
templates/social-card/
  schema.json      slots, limits, tool name and description   (required)
  template.html    the locked layout, with {{slots}}           (required; decks use layouts/)
  styles.css       styles, tokens only                         (required)
  prompts/         one .md per slot: that slot's copy job       (recommended)
    _overview.md   how to approach the whole asset
    headline.md
  examples/        sample inputs, used by the hub and tests     (recommended)
    typical.json   { "description", "expect", "input" }
    long.json      every slot at its limit: must still fit
    short.json     only required slots: must still look intentional
  handler.js       optional hook, e.g. fetch data before rendering
```

## Steps

1. **Copy** `templates/one-pager` to `templates/<new-id>` as a starting point.
2. **schema.json**: set `id`, `name`, `summary`, `useWhen`, `notFor`, and
   `tool.name` (e.g. `generate_social_card`). Define every slot:
   - `text`: `maxChars`, `minChars`, `maxWords`, `required`, `case: "sentence"`,
     `onTooLong: "truncate"` (default is reject, so the AI rewrites)
   - `list`: `minItems`, `maxItems`, `item: { field: {…} }`
   - `group`: `fields: {…}` (e.g. a quote with name and role)
   - `image`: `options: "approved-images"`, `fallback`
   - `choice`: `options: […]`, `default`
   - `locked`: `value`, which is always this exact copy
3. **template.html**: build the layout. Put `data-slot="name"` on editable
   text, `data-slot-image="name"` on image slots, `data-region="name"` on boxes
   that must not overflow, and `data-fit-lines` + `data-fit-steps` on text that
   should shrink to fit.
4. **styles.css**: `var(--token)` only. `npm test` fails on hex colors or font names.
5. **prompts/**: one short file per slot: its job, its limit, a good and a bad example.
6. **examples/**: at least `typical`, `long` and `short`.
7. Run:
   ```bash
   npm run build
   ```
   ```bash
   npm test
   ```
   ```bash
   npm run test:visual
   ```
   Tune limits until `long` fits and `short` looks right.
8. Set `"status"` in `schema.json`:
   - `"preview"`: shows in the hub with a Preview badge, so people can try it. Chat apps can't use it yet.
   - `"available"`: approved. The MCP server offers it as a `generate_*` tool.
   When it's available, remove it from `comingSoon` in `config/brand-brain.config.json`.
   Add an entry in `hub/app.js` (`TABS`, with an icon from `hub/icons.js`) if it should appear in the hub.
   For a page size other than US Letter, set `"page": { "width": "1080px", "height": "1080px" }`
   in `schema.json` and the matching `@page` size in `styles.css`.
9. Restart your chat app so it picks up the new tool.

## Or ask an AI coding agent

> "Add a social-card template: 1080×1080, an eyebrow, a headline up to 8 words,
> one approved image, and the logo bottom-left. Follow docs/adding-a-template.md
> and CLAUDE.md, add typical/long/short examples, and make sure npm test and
> npm run test:visual pass."
