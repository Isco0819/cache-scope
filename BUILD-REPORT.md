# BUILD-REPORT

## What was built

`cache-scope` — CLI + MCP server that audits JS/TS/Python source files for Anthropic SDK prompt-cache misuse.

## Files created

```
cache-scope/
├── package.json                  bin entry + dependencies
├── README.md                     usage guide
├── BUILD-REPORT.md               this file
├── src/
│   ├── cli.js                    Commander CLI (bin: cache-scope)
│   ├── scanner.js                recursive file collector + orchestrator
│   ├── detectors/
│   │   ├── ts-detector.js        ts-morph AST analysis for JS/TS
│   │   └── py-detector.js        Python subprocess (stdlib ast, no extra pip deps)
│   ├── reporters/
│   │   ├── chalk-reporter.js     pretty-print to stdout
│   │   └── json-reporter.js      write structured JSON file
│   └── mcp-server.js             MCP server (scan_cache_health + explain_leak)
└── fixtures/
    ├── broken-anthropic.ts       triggers all 3 rules (TS)
    └── broken-anthropic.py       triggers rules 1 & 3 (Python)
```

## How to run

```bash
npm install
node src/cli.js fixtures/        # expect 5 findings (3 TS + 2 Python)
node src/cli.js fixtures/ --json out.json   # also write report.json
node src/mcp-server.js           # start MCP server on stdio
```

Expected exit code: `1` when findings exist, `0` when clean.

## Known limitations

1. **No cross-scope variable tracking** — if `messages` is assembled in a helper function and
   passed in as a variable, the detector sees only the call-site identifier, not the construction
   site. Only patterns visible at the `messages.create({...})` call itself are caught.

2. **`volatile-before-stable` is JS/TS only** — the Python detector omits this rule because
   tracking message-array construction across Python variable assignments would require
   a symbol table; out of scope for this MVP.

3. **Indirect loops not detected** — if a wrapper function (not a loop body itself) calls
   `messages.create()` and that wrapper is called from a loop, the loop-reconstruction rule
   will not fire.

4. **Syntactic detection only** — no type inference. A method named `.messages.create()` on
   a non-Anthropic class would produce a false positive; unlikely in practice.

5. **Python ≥ 3.8 required** for the `ast` module features used by the inline script.
