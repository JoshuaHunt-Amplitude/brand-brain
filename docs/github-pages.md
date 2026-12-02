# Putting the hub on GitHub Pages

The hub is plain HTML, CSS and JavaScript with no build server, so GitHub
Pages can serve this folder as-is. (The MCP server can't run on Pages. It
stays local until the hosted version.)

> **Before you publish:** GitHub Pages sites are **public** unless your GitHub
> organization supports private Pages. The hub serves
> `brand/messaging/messaging.json`, which will hold **internal-only**
> messaging once it's real. Check with IT which kind of Pages site you'll get.
> Until then, only publish sample messaging.

## Steps

1. Make sure generated files are current:
   ```bash
   npm run build
   ```
   ```bash
   npm test
   ```
2. Push this folder to a GitHub repository (the repo root should be the
   `brand-brain` folder).
3. On GitHub: **Settings → Pages → Build and deployment → Deploy from a branch**,
   choose `main` and `/ (root)`, then Save.
4. After a minute the hub is at `https://<org>.github.io/<repo>/`. The root
   page redirects to `/hub/`.

`.nojekyll` is included so GitHub serves every file untouched.

## What works on Pages

Everything in the hub: generators, live brand check, review gates, inline
editing, image upload, Download HTML, Export PDF (via the browser's print
dialog, "Save as PDF"), Present, and the guidelines.

What doesn't: logo lookup from a company's website (browsers block that
request; upload the logo instead), and anything the MCP server does.
