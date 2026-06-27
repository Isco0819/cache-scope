# CacheScope

Anthropic prompt cache leak detector for JS/TS/Python codebases.  
Scans call sites of `anthropic.messages.create()` and reports three patterns that silently bust the prompt cache, with file:line pointers and estimated token-cost multipliers.

## Detected rules

| Rule | Sev | What it catches |
|---|---|---|
| `missing-cache-control` | error | `system` is a plain string, or an array without a `cache_control: {type:"ephemeral"}` block — cache never activates |
| `volatile-before-stable` | warning | Dynamic content appears in the `messages` array **before** the first `cache_control` marker — cache boundary shifts every call |
| `loop-history-reconstruction` | error | `messages.create()` called inside a loop with the full history spread/concat-rebuilt each iteration — O(n²) input tokens across n turns |

## Quick start

```bash
cd cache-scope
npm install

# Scan current directory
node src/cli.js

# Scan a specific project
node src/cli.js /path/to/project

# Run the bundled demo (should report 5 findings)
node src/cli.js fixtures/

# Save JSON report alongside pretty-print
node src/cli.js fixtures/ --json report.json
```

After `npm install -g .` or publishing:

```bash
npx cache-scope [rootPath]
```

## MCP server

Exposes two tools to any MCP-compatible client (Claude Desktop, etc.):

```bash
node src/mcp-server.js
```

**`scan_cache_health(rootPath)`** — full scan, returns structured findings JSON.

**`explain_leak(file, line)`** — given a `file` path and `line` from findings, returns a before/after fix snippet.

Add to `~/.claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "cache-scope": {
      "command": "node",
      "args": ["/absolute/path/to/cache-scope/src/mcp-server.js"]
    }
  }
}
```

## Expected demo output

```
Scanning .../fixtures ...

⚡ CacheScope — Anthropic Prompt Cache Audit
   Root    : .../fixtures
   Scanned : 1 JS/TS  |  1 Python

Found 5 cache leaks:

🔴  [missing-cache-control]  broken-anthropic.ts:15
   system prompt is a plain string — Anthropic re-encodes it every call, cache never activates
   cost  ×N (full re-encode every call)
   fix   system: [{ type: "text", text: YOUR_PROMPT, cache_control: { type: "ephemeral" } }]

🟡  [volatile-before-stable]  broken-anthropic.ts:28
   ...

🔴  [loop-history-reconstruction]  broken-anthropic.ts:52
   ...

🔴  [missing-cache-control]  broken-anthropic.py:15
   ...

🔴  [loop-history-reconstruction]  broken-anthropic.py:26
   ...
```

## Python support

Python detection spawns `python3` via a subprocess using the stdlib `ast` module — no extra packages needed.  
If `python3` is not on `$PATH`, Python files are silently skipped.
