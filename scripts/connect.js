#!/usr/bin/env node
/**
 * Prints copy-paste connection settings for each AI client, with the right
 * paths for THIS computer. Run: npm run connect
 * (It only prints. It doesn't change any app's settings.)
 */
import { p } from '../server/paths.js';

const node = process.execPath;
const server = p('server/index.js');
const json = JSON.stringify({ mcpServers: { 'brand-brain': { command: node, args: [server] } } }, null, 2);

console.log(`
Brand Brain: connection settings for this computer
==================================================

Claude Desktop
--------------
1. Claude menu → Settings → Developer → Edit Config
   (opens ~/Library/Application Support/Claude/claude_desktop_config.json)
2. Add "brand-brain" inside "mcpServers" (keep any servers already there):

${json}

3. Quit Claude Desktop completely (⌘Q) and reopen it.
4. Ask for a one-pager or a deck: the Brand Brain card shows in the chat.
   (npm run card previews the card without restarting Claude.)

Claude Code (terminal)
----------------------
claude mcp add brand-brain --scope user -- "${node}" "${server}"

Cursor
------
Cursor → Settings → MCP → Add new global MCP server, then paste the same
"brand-brain" block as Claude Desktop into ~/.cursor/mcp.json.

ChatGPT
-------
ChatGPT connects to MCP servers over the internet (HTTPS), not to programs on
your laptop, so it needs the hosted version (planned: AWS, GCP or Azure,
through IT). The card already follows the MCP Apps standard ChatGPT uses.
Until then, use the hub:
Copy AI brief → paste into ChatGPT → paste its JSON back with Import JSON.
`);
