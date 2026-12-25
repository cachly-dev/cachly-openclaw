# @cachly-dev/openclaw

[![npm](https://img.shields.io/npm/v/@cachly-dev/openclaw?color=red&logo=npm)](https://www.npmjs.com/package/@cachly-dev/openclaw)
[![npm downloads](https://img.shields.io/npm/dm/@cachly-dev/openclaw?color=blue)](https://www.npmjs.com/package/@cachly-dev/openclaw)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Hosted in the EU](https://img.shields.io/badge/hosted_in-the_EU-003399)](https://cachly.dev/docs/eu-hosted-mcp-memory-server)

## Using OpenClaw? Connect the cachly MCP server first

For OpenClaw the recommended way is the remote MCP server. It runs the full
cachly algorithm on the server (semantic search, reranking, the team Brain with
its lessons), with nothing to install:

```bash
export CACHLY_KEY=cky_live_...   # your API key, from https://cachly.dev/setup-ai
openclaw mcp add cachly --url https://mcp.cachly.dev/mcp --transport streamable-http \
  --header "Authorization=Bearer $CACHLY_KEY" --no-probe
```

This opens your own Brain. With several Brains, append the id of the one you want
to the URL: `https://mcp.cachly.dev/mcp/YOUR_INSTANCE_ID`. Every request needs an
API key or a sign-in: without one the server answers `401`. Sign-in, keys and the other clients are described in
[Remote MCP: one URL for every agent](https://cachly.dev/docs/remote-mcp).

This package is the other half: a semantic cache, a session store and a memory
adapter that run **inside your own Node process**, backed by your cachly Redis
instance. Use it when you want to cache model answers in your code. It does not
contain the server side ranking of the MCP server.

> **Shared memory across your AI tools and your team?** That is the MCP server too. It works with Claude Code, Cursor, GitHub Copilot, Windsurf, Cline, Continue.dev, Zed, Codex CLI, Gemini CLI, Google Antigravity, Grok Build and OpenCode, and with JetBrains IDEs:
> [`@cachly-dev/mcp-server`](https://www.npmjs.com/package/@cachly-dev/mcp-server), set up with `npx -y @cachly-dev/mcp-server@latest autopilot`. Explain it once. Every AI knows it.

---

## Setup

```bash
npm install @cachly-dev/openclaw
```

```bash
# Connection string of your cache instance, from the cachly.dev dashboard:
CACHLY_URL=redis://:password@your-instance.cachly.dev:6379
```

Every TypeScript example below is type-checked against the package's exports
in the test suite (`src/__tests__/readme-beispiele.test.ts`).

---

## ⚡ Semantic LLM Cache

`createSemanticLLMCache()` returns a **middleware**: a function that takes a
request and the model call (`next`). On a hit it returns the stored answer and
`next` is not called. On a miss it calls `next`, stores the answer and returns it.

```typescript
import { createSemanticLLMCache } from '@cachly-dev/openclaw'
import OpenAI from 'openai'

const openai = new OpenAI()
const cached = await createSemanticLLMCache({ url: process.env.CACHLY_URL! })

const userMessage = 'How do I reset my password?'

const reply = await cached({ prompt: userMessage, model: 'gpt-4o' }, async (req) => {
  const r = await openai.chat.completions.create({
    model: req.model,
    messages: [{ role: 'user', content: req.prompt }],
  })
  return {
    content: r.choices[0].message.content ?? '',
    model: req.model,
    inputTokens: r.usage?.prompt_tokens,
    outputTokens: r.usage?.completion_tokens,
  }
})

console.log(reply.content, reply.cached ? '(from cache)' : '(from the model)')
```

**Without an embed function:** exact-match caching plus **local BM25+ keyword
search** over the questions asked before, purely in-process, no API calls.
"How do I reset my password?" is answered again for "password reset help". A
hit needs most of the words of both questions to match, so a question that only
shares a word or a long preamble with a cached one goes to the model. BM25 needs
a few cached questions in the namespace before it can rank; with only one or two
entries, expect exact matches only.

**Add semantic matching** by meaning with an embed function. Rewordings without
shared words ("How can I reset my pw?") need this:

```typescript
import { createSemanticLLMCache } from '@cachly-dev/openclaw'
import OpenAI from 'openai'

const openai = new OpenAI()

const cached = await createSemanticLLMCache({
  url:       process.env.CACHLY_URL!,
  vectorUrl: process.env.CACHLY_VECTOR_URL,   // optional, from the cachly.dev dashboard
  embedFn:   (text) =>
    openai.embeddings.create({ model: 'text-embedding-3-small', input: text })
      .then((r: { data: Array<{ embedding: number[] }> }) => r.data[0].embedding),
  threshold: 0.92,   // cosine similarity (default)
  ttl:       3600,   // seconds
})
```

Without `vectorUrl` the vectors are kept in your Redis instance; with it they
go to the hosted pgvector index.

**Pre-fill and stats** are on the class:

```typescript
import { SemanticLLMCache } from '@cachly-dev/openclaw'

const embedFn = async (text: string): Promise<number[]> => [text.length, 1, 0] // your embedding call

const cache = new SemanticLLMCache({ url: process.env.CACHLY_URL!, embedFn })
const { warmed, skipped } = await cache.warmup([
  { prompt: 'What are your business hours?', value: 'Mon to Fri, 9:00 to 18:00 CET.' },
])
export const llmMiddleware = await cache.middleware()   // same middleware as above
const { hits, misses, hitRate } = await cache.stats()
console.log({ warmed, skipped, hits, misses, hitRate })
```

`warmup()` needs an `embedFn`; without one every entry is counted as skipped.

---

## 📊 What you see

After 10 cache hits, the console logs a line like this (your numbers will differ):
```
🎯 cachly: 12,340 tokens saved this session (10 hits)
   Full stats → cachly.dev/dashboard
```

---

## 🗄️ Session Store

Persist conversation history in Redis: no cold starts, no lost context.
A session is an object with its messages, not a bare array:

```typescript
import { createCachlySessionStore, type SessionData } from '@cachly-dev/openclaw'

const sessions = createCachlySessionStore({
  url: process.env.CACHLY_URL!,
  ttl: 604800,  // 7 days
})

const userId = 'user-42'
const session: SessionData = (await sessions.get(userId)) ?? {
  id: userId,
  messages: [],
  metadata: {},
  createdAt: Date.now(),
  updatedAt: Date.now(),
}

session.messages.push({ role: 'user', content: 'Hello!', timestamp: Date.now() })
await sessions.set(userId, session)
```

Works with any LLM framework: OpenAI, LangChain, Vercel AI SDK, etc.

---

## 🧠 Memory Adapter

Long-term semantic memory per agent: store facts, recall by meaning.

```typescript
import { createCachlyMemoryAdapter } from '@cachly-dev/openclaw'
import OpenAI from 'openai'

const openai = new OpenAI()

const memory = createCachlyMemoryAdapter({
  url:       process.env.CACHLY_URL!,
  vectorUrl: process.env.CACHLY_VECTOR_URL,
  embedFn:   (text) =>
    openai.embeddings.create({ model: 'text-embedding-3-small', input: text })
      .then((r: { data: Array<{ embedding: number[] }> }) => r.data[0].embedding),
  ttl:       7776000,  // 90 days
})

await memory.store({
  agentId:    'assistant',
  content:    'User prefers TypeScript over Python',
  type:       'preference',
  importance: 0.8,
})

const results = await memory.search('programming language preference', 'assistant', { topK: 5 })
for (const { entry, similarity } of results) console.log(entry.content, similarity)
// → User prefers TypeScript over Python 0.9 (your score will differ)
```

---

## 🔍 Brain Search (BM25+)

Keyword search over the data of a cache instance, no embeddings needed. The
first argument is the instance's batch URL, `https://api.cachly.dev/v1/cache/<token>`:

```typescript
import { brainSearch } from '@cachly-dev/openclaw'

const { results, total_docs } = await brainSearch(
  process.env.CACHLY_BATCH_URL!,
  'deploy authentication error',
  5,
)
for (const r of results) console.log(r.key, r.score, r.matched_words, r.preview)
console.log(`searched ${total_docs} entries`)
```

---

## 🧩 Standalone: works with any LLM stack

No OpenClaw needed. The middleware wraps any call that returns text.

### LangChain
```typescript
import { createSemanticLLMCache } from '@cachly-dev/openclaw'
import { ChatOpenAI } from '@langchain/openai'

const cached = await createSemanticLLMCache({ url: process.env.CACHLY_URL! })
const llm = new ChatOpenAI({ model: 'gpt-4o' })

export async function cachedInvoke(prompt: string): Promise<string> {
  const reply = await cached({ prompt, model: 'gpt-4o' }, async (req) => {
    const r = await llm.invoke(req.prompt)
    return { content: String(r.content), model: req.model }
  })
  return reply.content
}
```

### Vercel AI SDK
```typescript
import { createSemanticLLMCache } from '@cachly-dev/openclaw'
import { generateText } from 'ai'
import { openai } from '@ai-sdk/openai'

const cached = await createSemanticLLMCache({ url: process.env.CACHLY_URL! })

export async function POST(req: Request) {
  const { prompt } = (await req.json()) as { prompt: string }
  const result = await cached({ prompt, model: 'gpt-4o' }, async (r) => {
    const out = await generateText({ model: openai(r.model), prompt: r.prompt })
    return { content: out.text, model: r.model }
  })
  return Response.json(result)
}
```

### Plain fetch / any provider
```typescript
import { createSemanticLLMCache } from '@cachly-dev/openclaw'

const cached = await createSemanticLLMCache({ url: process.env.CACHLY_URL! })

const userMessage = 'Summarize the GDPR in three sentences.'

const answer = await cached({ prompt: userMessage, model: 'claude-opus-5-5' }, async (req) => {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': process.env.ANTHROPIC_KEY!,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: req.model,
      max_tokens: 1024,
      messages: [{ role: 'user', content: req.prompt }],
    }),
  })
  const json = (await res.json()) as {
    content: Array<{ text: string }>
    usage: { input_tokens: number; output_tokens: number }
  }
  return {
    content: json.content[0].text,
    model: req.model,
    inputTokens: json.usage.input_tokens,
    outputTokens: json.usage.output_tokens,
  }
})
console.log(answer.content)
```

---

## 🦾 OpenClaw adapter (in-process)

For the Brain and its lessons in OpenClaw, use the [remote MCP server](#using-openclaw-connect-the-cachly-mcp-server-first)
above. For caching inside your OpenClaw workspace, one function creates the
session store, the LLM middleware and (with an `embedFn`) the memory engine:

```typescript
// openclaw.config.ts
import { createCachlyOpenClawConfig } from '@cachly-dev/openclaw'
import OpenAI from 'openai'

const openai = new OpenAI()

const cachlyConfig = await createCachlyOpenClawConfig({
  url:       process.env.CACHLY_URL!,
  vectorUrl: process.env.CACHLY_VECTOR_URL,
  embedFn:   (t) =>
    openai.embeddings.create({ model: 'text-embedding-3-small', input: t })
      .then((r: { data: Array<{ embedding: number[] }> }) => r.data[0].embedding),
  skipPatterns: ['weather', 'time now'],
})

// { sessionStore, llmMiddleware, memoryEngine }
export default {
  ...cachlyConfig,
  // ... rest of your config
}
```

---

## 👥 Team Brain

Shared team memory for AI coding tools (lessons, decisions, fixed bugs) runs through the MCP server, not this package: [`@cachly-dev/mcp-server`](https://www.npmjs.com/package/@cachly-dev/mcp-server). A fix one person records is there for the whole team, in every connected AI tool, with the name of whoever learned it.

By default, no generative AI model reads or rewrites your lessons. A small ranking model in the EU only scores them.

Teams: [cachly.dev/teams](https://cachly.dev/teams). Plans and prices: [cachly.dev/pricing](https://cachly.dev/pricing).

---

## 🚀 Upgrade path

| Level | What you get | Setup |
|-------|-------------|-------|
| **Free: Exact + BM25** | In-process BM25+ fuzzy matching, zero config | `CACHLY_URL` only |
| **Free: Semantic cache** | Semantic matching by meaning | + `embedFn` |
| **Solo, Team, Business** | More semantic-cache entries and requests per plan | [cachly.dev/pricing](https://cachly.dev/pricing) |
| **Team Brain** | Shared knowledge, team lessons, analytics | cachly.dev/teams |

---

## 🤖 Use with Python AI Agents

OpenClaw has a TypeScript SDK, but Python AI agents can use Cachly's REST API directly for persistent memory and semantic caching. Here are patterns for the most popular frameworks.

### LangChain: Persistent Agent Memory

```python
import os, requests
from langchain.memory import ConversationBufferMemory
from langchain.schema import BaseMemory
from typing import Any

CACHLY_URL = os.environ["CACHLY_URL"]
CACHLY_JWT = os.environ["CACHLY_JWT"]
INSTANCE_ID = os.environ["CACHLY_BRAIN_INSTANCE_ID"]
HEADERS = {"Authorization": f"Bearer {CACHLY_JWT}", "Content-Type": "application/json"}

class CachlyBrainMemory(BaseMemory):
    """LangChain memory backed by Cachly Brain, survives restarts."""

    @property
    def memory_variables(self):
        return ["brain_context"]

    def load_memory_variables(self, inputs: dict) -> dict:
        query = inputs.get("input", "")
        r = requests.post(
            f"{CACHLY_URL}/api/v1/instances/{INSTANCE_ID}/recall",
            headers=HEADERS,
            json={"focus": query, "source": "langchain"},
        )
        lessons = r.json().get("top_lessons", [])
        context = "\n".join(f"- {l['what_worked']}" for l in lessons if l.get("what_worked"))
        return {"brain_context": context or "No relevant memory found."}

    def save_context(self, inputs: dict, outputs: dict) -> None:
        # Learn from what the agent discovered
        output = outputs.get("output", "")
        if output:
            requests.post(
                f"{CACHLY_URL}/api/v1/instances/{INSTANCE_ID}/learn",
                headers=HEADERS,
                json={"topic": "agent:langchain", "outcome": "success", "what_worked": output[:500]},
            )

    def clear(self):
        pass  # Brain is persistent: clear not supported by design


# Usage:
from langchain.agents import initialize_agent, AgentType
from langchain.chat_models import ChatOpenAI

memory = CachlyBrainMemory()
agent = initialize_agent(
    tools=[...],
    llm=ChatOpenAI(model="gpt-4o"),
    agent=AgentType.CONVERSATIONAL_REACT_DESCRIPTION,
    memory=memory,
    system_message="You have access to a persistent Brain. brain_context = {brain_context}",
)
```

### CrewAI: Shared Team Brain Tool

```python
import os, requests
from crewai_tools import BaseTool
from pydantic import BaseModel, Field

CACHLY_URL = os.environ["CACHLY_URL"]
CACHLY_JWT = os.environ["CACHLY_JWT"]
INSTANCE_ID = os.environ["CACHLY_BRAIN_INSTANCE_ID"]
HEADERS = {"Authorization": f"Bearer {CACHLY_JWT}"}

class RecallInput(BaseModel):
    query: str = Field(description="What to search for in the Brain")

class CachlyRecallTool(BaseTool):
    name: str = "cachly_brain_recall"
    description: str = "Search persistent memory for lessons, solutions, and context from past work"
    args_schema: type[BaseModel] = RecallInput

    def _run(self, query: str) -> str:
        r = requests.post(
            f"{CACHLY_URL}/api/v1/instances/{INSTANCE_ID}/recall",
            headers={**HEADERS, "Content-Type": "application/json"},
            json={"focus": query, "source": "crewai"},
        )
        results = r.json().get("top_lessons", [])
        if not results:
            return "No relevant memory found."
        return "\n".join(f"[{l['topic']}] {l['what_worked']}" for l in results)

class LearnInput(BaseModel):
    topic: str = Field(description="Category slug like 'deploy:api' or 'fix:auth'")
    what_worked: str = Field(description="What solution worked")
    outcome: str = Field(default="success", description="success | failure | partial")

class CachlyLearnTool(BaseTool):
    name: str = "cachly_brain_learn"
    description: str = "Store a lesson in persistent memory so future agents can benefit from it"
    args_schema: type[BaseModel] = LearnInput

    def _run(self, topic: str, what_worked: str, outcome: str = "success") -> str:
        requests.post(
            f"{CACHLY_URL}/api/v1/instances/{INSTANCE_ID}/learn",
            headers={**HEADERS, "Content-Type": "application/json"},
            json={"topic": topic, "outcome": outcome, "what_worked": what_worked},
        )
        return f"✅ Stored lesson: {topic}"


# Usage with CrewAI:
from crewai import Agent, Task, Crew

researcher = Agent(
    role="Research Analyst",
    goal="Research topics and store findings for the team",
    tools=[CachlyRecallTool(), CachlyLearnTool()],
    backstory="You have a persistent memory that survives across sessions.",
)
```

### AutoGen / Microsoft AutoGen

```python
import os, requests
from autogen import AssistantAgent, UserProxyAgent

CACHLY_URL = os.environ["CACHLY_URL"]
CACHLY_JWT = os.environ["CACHLY_JWT"]
INSTANCE_ID = os.environ["CACHLY_BRAIN_INSTANCE_ID"]
HEADERS = {"Authorization": f"Bearer {CACHLY_JWT}", "Content-Type": "application/json"}

def recall_brain(query: str) -> str:
    """Search Cachly Brain for relevant memory."""
    r = requests.post(
        f"{CACHLY_URL}/api/v1/instances/{INSTANCE_ID}/recall",
        headers=HEADERS, json={"focus": query, "source": "autogen"},
    )
    results = r.json().get("top_lessons", [])
    return "\n".join(f"• [{l['topic']}] {l['what_worked']}" for l in results) or "No memory found."

def store_lesson(topic: str, what_worked: str, outcome: str = "success") -> str:
    """Store a lesson in Cachly Brain."""
    requests.post(
        f"{CACHLY_URL}/api/v1/instances/{INSTANCE_ID}/learn",
        headers=HEADERS, json={"topic": topic, "outcome": outcome, "what_worked": what_worked},
    )
    return f"Stored: {topic}"

assistant = AssistantAgent(
    name="CachlyAssistant",
    system_message="""You are a helpful AI with persistent memory via Cachly Brain.
ALWAYS start by calling recall_brain() with the user's query.
ALWAYS end by calling store_lesson() with what you discovered.""",
    llm_config={
        "functions": [
            {"name": "recall_brain", "description": "Search persistent memory", "parameters": {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]}},
            {"name": "store_lesson", "description": "Store a lesson", "parameters": {"type": "object", "properties": {"topic": {"type": "string"}, "what_worked": {"type": "string"}, "outcome": {"type": "string"}}, "required": ["topic", "what_worked"]}},
        ],
    },
)
```

### LlamaIndex: QueryEngine with Cachly Memory

```python
import os, requests
from llama_index.core.memory import BaseMemory
from llama_index.core.schema import TextNode

CACHLY_URL = os.environ["CACHLY_URL"]
CACHLY_JWT = os.environ["CACHLY_JWT"]
INSTANCE_ID = os.environ["CACHLY_BRAIN_INSTANCE_ID"]
HEADERS = {"Authorization": f"Bearer {CACHLY_JWT}", "Content-Type": "application/json"}

class CachlyMemory(BaseMemory):
    """LlamaIndex memory backed by Cachly Brain."""

    def get(self, input: str, **kwargs) -> list[TextNode]:
        r = requests.post(
            f"{CACHLY_URL}/api/v1/instances/{INSTANCE_ID}/recall",
            headers=HEADERS, json={"focus": input, "source": "llamaindex"},
        )
        return [
            TextNode(text=f"[{l['topic']}] {l.get('what_worked', '')}")
            for l in r.json().get("top_lessons", [])
        ]

    def put(self, messages) -> None:
        for msg in messages:
            if hasattr(msg, "content") and msg.content:
                requests.post(
                    f"{CACHLY_URL}/api/v1/instances/{INSTANCE_ID}/learn",
                    headers=HEADERS,
                    json={"topic": "agent:llamaindex", "outcome": "success", "what_worked": str(msg.content)[:500]},
                )

    def reset(self) -> None:
        pass  # Persistent by design


# Usage:
from llama_index.core.chat_engine import CondensePlusContextChatEngine

chat_engine = CondensePlusContextChatEngine.from_defaults(
    index.as_retriever(),
    memory=CachlyMemory(),
    verbose=True,
)
response = chat_engine.chat("How did we fix the last deployment issue?")
```

### Semantic Cache for LLM API Calls (Python)

Skip expensive LLM calls for semantically similar prompts, no embeddings needed on your side:

```python
import os, uuid, requests

CACHLY_URL = os.environ["CACHLY_URL"]
CACHLY_JWT = os.environ["CACHLY_JWT"]
INSTANCE_ID = os.environ["CACHLY_BRAIN_INSTANCE_ID"]
CACHLY_VECTOR_URL = os.environ["CACHLY_VECTOR_URL"].rstrip("/")
HEADERS = {"Authorization": f"Bearer {CACHLY_JWT}", "Content-Type": "application/json"}

def cached_llm_call(prompt: str, llm_fn, namespace: str = "cachly:sem:qa") -> str:
    """Call LLM with semantic caching via Cachly."""
    # 1. Check semantic cache
    r = requests.post(
        f"{CACHLY_VECTOR_URL}/search",
        headers={"Content-Type": "application/json"},
        json={"prompt": prompt, "hybrid": True, "namespace": namespace, "threshold": 0.85},
    )
    hit = r.json()
    if hit.get("found"):
        entries = requests.get(
            f"{CACHLY_VECTOR_URL}/entries",
            params={"namespace": namespace, "limit": 1000},
        ).json().get("data", [])
        cached = next((entry for entry in entries if entry.get("id") == hit.get("id")), None)
        if cached:
            return cached["prompt"]  # Cache hit: no LLM call needed

    # 2. Cache miss: call LLM
    response = llm_fn(prompt)

    # 3. Store in semantic cache
    key = str(uuid.uuid5(uuid.NAMESPACE_URL, f"{namespace}:{prompt}"))
    requests.post(
        f"{CACHLY_VECTOR_URL}/entries",
        headers={"Content-Type": "application/json"},
        json={"id": key, "prompt": response, "namespace": namespace},
    )
    return response


# Usage with any LLM:
import openai
client = openai.OpenAI()

def call_gpt(prompt: str) -> str:
    return client.chat.completions.create(
        model="gpt-4o", messages=[{"role": "user", "content": prompt}]
    ).choices[0].message.content

answer = cached_llm_call("What is the capital of France?", call_gpt)
```

### Environment Setup for Python Agents

```bash
pip install requests python-dotenv

# .env
CACHLY_URL=https://api.cachly.dev
CACHLY_JWT=cky_live_...          # from cachly.dev → Dashboard → API Keys
CACHLY_BRAIN_INSTANCE_ID=...     # from cachly.dev → Dashboard → Brain
```

Get your instance and API key at **[cachly.dev/setup-ai](https://cachly.dev/setup-ai)**. There is a free plan.

---

## Links

- 📖 [cachly.dev docs](https://cachly.dev/docs)
- 🧠 [AI Memory / MCP Server](https://cachly.dev/docs/ai-memory)
- 📦 [`@cachly-dev/mcp-server`](https://www.npmjs.com/package/@cachly-dev/mcp-server): give your AI editor persistent memory
- 🤖 [OpenClaw](https://openclaw.ai)
- 📦 [npm](https://www.npmjs.com/package/@cachly-dev/openclaw)
- 🐛 [Issues](https://github.com/cachly-dev/cachly-openclaw/issues)

---

Apache-2.0 © [cachly.dev](https://cachly.dev)
