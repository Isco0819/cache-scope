import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import path from 'node:path';
import { scan, scanFile } from './scanner.js';

const server = new Server(
  { name: 'cache-scope', version: '0.1.0' },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'scan_cache_health',
      description:
        'Scan all JS/TS/Python files under rootPath for Anthropic SDK prompt-cache misuse. ' +
        'Returns structured findings with file, line, rule, severity, and token-cost estimate.',
      inputSchema: {
        type: 'object',
        properties: {
          rootPath: { type: 'string', description: 'Absolute or relative path to project root' },
        },
        required: ['rootPath'],
      },
    },
    {
      name: 'explain_leak',
      description:
        'Given a file path and line number from scan_cache_health findings, ' +
        'return a targeted fix snippet and before/after code example.',
      inputSchema: {
        type: 'object',
        properties: {
          file: { type: 'string', description: 'Absolute file path from a finding' },
          line: { type: 'number', description: 'Line number from the finding' },
        },
        required: ['file', 'line'],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async request => {
  const { name, arguments: args } = request.params;

  if (name === 'scan_cache_health') {
    const results = await scan(path.resolve(String(args.rootPath)));
    return { content: [{ type: 'text', text: JSON.stringify(results, null, 2) }] };
  }

  if (name === 'explain_leak') {
    const file = String(args.file);
    const line = Number(args.line);
    const findings = await scanFile(file);
    const hit = findings.find(f => f.line === line);

    if (!hit) {
      return { content: [{ type: 'text', text: `No finding recorded at ${file}:${line}` }] };
    }

    return { content: [{ type: 'text', text: buildSnippet(hit) }] };
  }

  return { content: [{ type: 'text', text: `Unknown tool: ${name}` }], isError: true };
});

function buildSnippet(finding) {
  const snippets = {
    'missing-cache-control': `\
## Fix — add \`cache_control\` to system prompt

**Problem:** \`system\` is sent as plain text; Anthropic re-encodes it every call (cache never activates).

### Before
\`\`\`js
system: "You are a helpful assistant..."
\`\`\`

### After
\`\`\`js
system: [
  {
    type: "text",
    text: "You are a helpful assistant...",
    cache_control: { type: "ephemeral" },
  },
]
\`\`\`

The system prompt is now cached for ~5 minutes. Subsequent calls within that window pay ~10 % of
the normal input-token cost for the system content.
`,

    'volatile-before-stable': `\
## Fix — move stable content before volatile content

**Problem:** Dynamic (volatile) content appears in \`messages\` before the first \`cache_control\`
marker. The cache boundary is at the *first* marker, so everything before it is always re-encoded.

### Before
\`\`\`js
messages: [
  { role: "user", content: userInput },          // volatile — BEFORE cache marker ← LEAK
  { role: "user", content: [{ type: "text", text: STATIC, cache_control: { type: "ephemeral" } }] },
]
\`\`\`

### After
\`\`\`js
messages: [
  { role: "user", content: [{ type: "text", text: STATIC, cache_control: { type: "ephemeral" } }] },
  { role: "user", content: userInput },          // volatile — AFTER cache marker ✓
]
\`\`\`
`,

    'loop-history-reconstruction': `\
## Fix — stop rebuilding history inside the loop

**Problem:** Spreading \`...history\` into a new array each iteration moves the cache boundary
forward every turn, busting the cache. Over n turns you pay O(n²) input tokens.

### Before
\`\`\`js
for (const turn of turns) {
  const messages = [...history, { role: "user", content: turn }];  // rebuilt every iteration ← LEAK
  await client.messages.create({ messages });
}
\`\`\`

### After
\`\`\`js
// Stable prefix — encoded once and cached
const systemBlock = [{ type: "text", text: INSTRUCTIONS, cache_control: { type: "ephemeral" } }];
const newMessages = [];

for (const turn of turns) {
  newMessages.push({ role: "user", content: turn });
  const res = await client.messages.create({
    system: systemBlock,   // hits cache every turn after the first
    messages: newMessages, // only new turns, no full-history spread
  });
  newMessages.push({ role: "assistant", content: res.content });
}
\`\`\`
`,
  };

  return (
    snippets[finding.rule] ??
    `## Finding at ${finding.file}:${finding.line}\n\n${finding.message}\n\n**Fix:** ${finding.fix}\n`
  );
}

const transport = new StdioServerTransport();
await server.connect(transport);
