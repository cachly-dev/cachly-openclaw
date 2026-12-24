# Changelog – cachly SDK (openclaw)

**Language:** OpenClaw Agent SDK  
**Package:** `@cachly-dev/openclaw` on **npm**

> Full cross-SDK release notes: [../CHANGELOG.md](../CHANGELOG.md)

---

## [Unreleased]

### Fixed

- **The cache never costs you an answer.** If the store or the embedding service
  fails, the model is called as if there were no cache. An answer the model has
  already given is returned even if it could not be stored, and a damaged entry
  counts as a miss.

---

## [0.5.4] – 2026-12-21

### Fixed

- **The BM25 tier answers again.** Without an `embedFn` the middleware
  promised exact match plus local BM25+ search, but the BM25 search never hit:
  a miss was stored only under `<ns>:exact:<hash>`, while the search scanned
  `<ns>:val:*`. It also scored the stored answers, not the questions. Each
  miss now stores its question under `<ns>:q:<id>` and its answer under
  `<ns>:val:<id>`, and the search ranks the questions.
- **A BM25 hit needs most words of both questions.** At least 60 % of the new
  question's words must be in the cached question and 75 % of the cached
  question's words in the new one. One shared word ("reset") or a shared
  preamble with another topic is no longer served the other answer.
- **No more exact-match collisions.** The exact key was the first 32 base64
  characters of the prompt, so two prompts with the same first 24 bytes shared
  one answer. It is now the full SHA-256 of the prompt. Existing exact entries
  are read as misses once and then stored again.
- **`npm pack` ships only the package.** `package.json` has a `files` field:
  `dist/` (JavaScript and type declarations), `scripts/postinstall.js`,
  `README.md`, `CHANGELOG.md`. Tests, TypeScript sources, sourcemaps and
  tsconfig are no longer in the tarball. `prepack` builds `dist/` fresh.
- **README examples match the API.** `cache.getOrSet()` never existed:
  `createSemanticLLMCache()` is async and returns a middleware
  `(req, next) => Promise<LLMResponse>`. The session store, memory adapter,
  `brainSearch()` and OpenClaw examples are corrected as well. Every TypeScript
  block in the README is compiled against the exports in the test suite.
- **The README starts with the remote MCP server for OpenClaw**
  (`openclaw mcp add cachly --url https://mcp.cachly.dev/mcp/<instance_id> --transport streamable-http --no-probe`),
  which runs the full server side cachly ranking.
- **A broken Brain connection is no longer silent.** The Brain adapter prints one
  line that says what is wrong (rejected password, unknown host, no answer) and
  where to copy the current connection string. Requests still run without a
  briefing. The line never contains the connection string.

---

## [0.5.0] – 2026-10-16

The Brain adapter now reads and writes lessons the way the cachly MCP server
does. Both share the record `cachly:lesson:best:<topic>`; the contract is
`docs/spec/lesson-record.json` in the monorepo.

### Fixed

- **`learn()` no longer drops fields it does not manage.** Reinforcing a lesson
  the MCP server had created wrote back only the adapter's own fields, so
  `context`, `author`, `source`, `visibility`, `audit_trail` and `version` were
  gone. The stored record is now kept, and an existing `audit_trail` gets an
  entry `{ ts, action: 'updated', via: '@cachly-dev/openclaw' }`.
- **`recall()` no longer shows private or group-scoped lessons.** A lesson with
  `visibility: 'private'` or a `group` is skipped, as in the MCP server's
  `smart_recall` (the adapter knows no requester).
- **Replaced lessons give way.** A lesson with `ersetzt_durch` drops out when its
  successor is among the hits. Without the successor it stays, and
  `formatBriefing()` marks it `(outdated since <date>, replaced by <topic>)`.

---

## [0.4.0] – 2026-07-08

### Added

- **Ambient Recall middleware** (`createAmbientRecall`) — push-based memory,
  Phase-4 parity with Claude Code: runs before every model call, recalls
  relevant memories through the cachly relevance gate (trivial-skip,
  similarity + importance floor, top-K, hard per-turn token budget) and
  prepends the gated hits to the system prompt. No more "the agent forgot to
  search its memory". Fail-safe: any backend error falls through to the
  unmodified request. Exposes `stats()` (turns, trivial skips, injections,
  injected tokens) for honest cost accounting.

## [0.3.1] – 2026-06-09

### Fixed

- **`recall()` confidence-aware ranking** — lessons are now ranked by
  `relevance × confidence + recall_count_boost + severity_boost`.
  Previously a discredited lesson (confidence 0.05 after a flipped outcome)
  ranked identically to a proven one (0.99) on keyword overlap alone, so
  `briefingMiddleware` could instruct the assistant to "apply, do not relearn"
  a fix that had already been reversed.
- **Failure framing in `formatBriefing`** — failure lessons are now prefixed
  `AVOID —` in the briefing block so the assistant treats them as anti-patterns
  rather than instructions to follow.

## [0.3.0] – 2026-06-06

### Added

- **Brain Bridge** (`@cachly-dev/openclaw/brain`) — OpenClaw agents share the
  same compounding lesson Brain as Claude Code, Cursor, Copilot, and the IDE
  plugins. `createCachlyBrain()` provides `recall()`, `learn()`,
  `formatBriefing()`, and `briefingMiddleware()`.

## [0.2.0] – 2026-04-07

### Added

- **Distributed lock** (`lock(key, options)`) – shared cache locking for multi-agent coordination
  - `LockOptions`: configurable `ttlMs`, `retries`, `retryDelayMs`
  - `LockHandle.release()` for early, token-fenced unlock
  - Auto-expires after TTL to prevent deadlocks
- **`mset(items)` / `mget(keys)`** – bulk cache operations for agent state sharing with per-key TTL
- **Streaming cache** (`streamSet(key, stream)` / `streamGet(key)`) – cache and replay LLM token streams

### Fixed

- `Known limitations` section updated – multi-agent shared cache locks now implemented

---

## [0.1.0] – 2026-04-07

Initial release.

### Added

- `CachlyOpenClaw` agent integration for AI-native caching
- Automatic semantic deduplication of LLM prompts/responses
- `set(key, value, ttl?)` / `get(key)` / `delete(key)`
- Namespace isolation for multi-tenant agent deployments
- API-key-based authentication
- EU data residency (German servers, DSGVO compliant)

### Known limitations

- ~~Multi-agent coordination (shared cache locks) planned for v0.2~~ ✅ resolved in v0.2.0
- ~~Streaming cache not yet supported~~ ✅ resolved in v0.2.0

---

## [Unreleased]

See [../CHANGELOG.md](../CHANGELOG.md) for upcoming features.

