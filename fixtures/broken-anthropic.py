# fixtures/broken-anthropic.py
# Deliberately broken Anthropic API calls — cache-scope demo file.
# Triggers detectors 1 and 3. DO NOT use in production.

import os
import anthropic

client = anthropic.Anthropic(api_key=os.environ.get("ANTHROPIC_API_KEY"))


# ── ISSUE 1: system is a plain string ────────────────────────────────────────
# Rule: missing-cache-control
# Why: Anthropic re-encodes the full system prompt every call.
def chat_string_system(user_message: str):
    return client.messages.create(
        model="claude-3-5-sonnet-20241022",
        max_tokens=1024,
        system="You are a helpful assistant with deep knowledge of software engineering.",  # ← LEAK
        messages=[{"role": "user", "content": user_message}],
    )


# ── ISSUE 3: full history rebuilt inside a loop ───────────────────────────────
# Rule: loop-history-reconstruction
# Why: history + [...] creates a new list every iteration — O(n²) input tokens.
def multi_turn_chat(turns: list):
    history = []
    for turn in turns:
        messages = history + [{"role": "user", "content": turn}]  # ← LEAK: rebuilt each iteration
        response = client.messages.create(
            model="claude-3-5-sonnet-20241022",
            max_tokens=1024,
            messages=messages,
        )
        history.append({"role": "user", "content": turn})
        history.append({"role": "assistant", "content": str(response.content[0])})
    return history
