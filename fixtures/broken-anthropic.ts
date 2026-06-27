// fixtures/broken-anthropic.ts
// Deliberately broken Anthropic API calls — cache-scope demo file.
// Triggers all three detectors. DO NOT use in production.

import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// ── ISSUE 1: system is a plain string ────────────────────────────────────────
// Rule: missing-cache-control
// Why: Anthropic re-encodes the full system prompt every call.
//      Wrap it in an array with cache_control to activate caching.
export async function chatWithStringSystem(userMessage: string) {
  return client.messages.create({
    model: 'claude-3-5-sonnet-20241022',
    max_tokens: 1024,
    system: 'You are a helpful assistant with deep knowledge of software engineering.',  // ← LEAK
    messages: [{ role: 'user', content: userMessage }],
  });
}

// ── ISSUE 2: volatile content before the first cache_control marker ───────────
// Rule: volatile-before-stable
// Why: The cache boundary is at the FIRST cache_control marker.
//      Content before it is always re-encoded, busting the cache every call.
export async function chatVolatileFirst(userMessage: string) {
  return client.messages.create({
    model: 'claude-3-5-sonnet-20241022',
    max_tokens: 1024,
    messages: [
      { role: 'user', content: userMessage },                     // ← volatile BEFORE cache marker
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Always be concise, cite sources, and avoid speculation.',
            cache_control: { type: 'ephemeral' },                 // ← stable marker arrives TOO LATE
          },
        ],
      },
    ],
  });
}

// ── ISSUE 3: full history spread-rebuilt inside a loop ────────────────────────
// Rule: loop-history-reconstruction
// Why: Each iteration spreads the growing history array into a new one.
//      The cache boundary shifts forward every turn → O(n²) input tokens.
export async function multiTurnChat(turns: string[]) {
  const history: Array<{ role: 'user' | 'assistant'; content: string }> = [];

  for (const turn of turns) {
    const response = await client.messages.create({
      model: 'claude-3-5-sonnet-20241022',
      max_tokens: 1024,
      messages: [            // ← array rebuilt every iteration via spread → O(n²) tokens
        ...history,
        { role: 'user', content: turn },
      ],
    });
    history.push({ role: 'user', content: turn });
    history.push({ role: 'assistant', content: String(response.content[0]) });
  }

  return history;
}
