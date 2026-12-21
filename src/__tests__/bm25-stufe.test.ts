import { describe, it, expect, vi, beforeEach } from "vitest";

// Regression for the live test on 21.12.2026 (openclaw:paket-test-2026-12-21):
// without embedFn the middleware promises "exact match + local BM25+ search",
// but the BM25 tier never answered. A miss was stored only under
// `<ns>:exact:<hash>`, while the BM25 search scans `<ns>:val:*`, so the
// index it searched was always empty. On top of that it scored the stored
// ANSWERS, not the questions that were asked.
//
// This in-memory Redis is just big enough for the code paths under test:
// get/set, scanStream with a glob, pipeline().get().exec().

const store = new Map<string, string>();

function globToRegex(glob: string): RegExp {
  const esc = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${esc}$`);
}

vi.mock("ioredis", () => {
  function Redis() {
    return {
      get: (k: string) => Promise.resolve(store.get(k) ?? null),
      set: (k: string, v: string) => {
        store.set(k, v);
        return Promise.resolve("OK");
      },
      incr: () => Promise.resolve(1),
      incrby: () => Promise.resolve(1),
      incrbyfloat: () => Promise.resolve("1"),
      scanStream: ({ match }: { match: string }) => {
        const re = globToRegex(match);
        const keys = [...store.keys()].filter((k) => re.test(k));
        const handlers: Record<string, (arg?: unknown) => void> = {};
        const stream = {
          on(ev: string, fn: (arg?: unknown) => void) {
            handlers[ev] = fn;
            if (ev === "end") {
              queueMicrotask(() => {
                if (keys.length) handlers.data?.(keys);
                handlers.end?.();
              });
            }
            return stream;
          },
        };
        return stream;
      },
      pipeline: () => {
        const ops: string[] = [];
        const p = {
          get(k: string) {
            ops.push(k);
            return p;
          },
          exec: () => Promise.resolve(ops.map((k) => [null, store.get(k) ?? null])),
        };
        return p;
      },
    };
  }
  return { Redis, default: Redis };
});

const { createSemanticLLMCache } = await import("../llm-cache.js");

type Next = Parameters<Awaited<ReturnType<typeof createSemanticLLMCache>>>[1];

function llm(answer: (prompt: string) => string) {
  return vi.fn<Next>(async (req) => ({ content: answer(req.prompt), model: req.model }));
}

describe("BM25 tier without embedFn", () => {
  beforeEach(() => store.clear());

  it("answers a reworded question from the cache instead of calling the model", async () => {
    const cache = await createSemanticLLMCache({ url: "redis://test", tokenMilestone: 0 });
    const next = llm((p) => `answer to: ${p}`);

    // A few unrelated questions first, so the IDF has a real corpus.
    for (const p of [
      "How do I reset my password?",
      "What are your opening hours on weekends?",
      "Where can I download my invoice as PDF?",
      "How do I change the email address of my account?",
    ]) {
      await cache({ prompt: p, model: "m" }, next);
    }
    expect(next).toHaveBeenCalledTimes(4);

    const reply = await cache({ prompt: "password reset", model: "m" }, next);

    expect(next).toHaveBeenCalledTimes(4); // no fifth model call
    expect(reply.cached).toBe(true);
    expect(reply.confidence).toBe("medium");
    expect(reply.content).toBe("answer to: How do I reset my password?");
  });

  it("matches on the question that was asked, not on words in the stored answer", async () => {
    const cache = await createSemanticLLMCache({ url: "redis://test", tokenMilestone: 0 });
    const next = llm((p) =>
      p.includes("password") ? "Open settings and choose invoice download." : `answer to: ${p}`,
    );

    for (const p of [
      "How do I reset my password?",
      "What are your opening hours on weekends?",
      "How do I change the email address of my account?",
      "Which payment methods do you accept?",
    ]) {
      await cache({ prompt: p, model: "m" }, next);
    }

    // "invoice download" only appears in an ANSWER. That must not be a hit.
    const reply = await cache({ prompt: "invoice download", model: "m" }, next);
    expect(reply.cached).toBeFalsy();
    expect(next).toHaveBeenCalledTimes(5);
  });

  it("does not serve an answer when only one of several query words matches", async () => {
    const cache = await createSemanticLLMCache({ url: "redis://test", tokenMilestone: 0 });
    const next = llm((p) => `answer to: ${p}`);

    for (const p of [
      "How do I reset my password?",
      "What are your opening hours on weekends?",
      "Where can I download my invoice as PDF?",
      "Which payment methods do you accept?",
    ]) {
      await cache({ prompt: p, model: "m" }, next);
    }

    // Shares only "reset" with the password question: a different question.
    const reply = await cache({ prompt: "reset the wifi router firmware", model: "m" }, next);
    expect(reply.cached).toBeFalsy();
    expect(next).toHaveBeenCalledTimes(5);
  });

  it("answers a question that adds a word to a cached one", async () => {
    const cache = await createSemanticLLMCache({ url: "redis://test", tokenMilestone: 0 });
    const next = llm((p) => `answer to: ${p}`);

    for (const p of [
      "How do I reset my password?",
      "What are your opening hours on weekends?",
      "Where can I download my invoice as PDF?",
      "How do I change the email address of my account?",
    ]) {
      await cache({ prompt: p, model: "m" }, next);
    }

    const reply = await cache({ prompt: "password reset help", model: "m" }, next);
    expect(reply.content).toBe("answer to: How do I reset my password?");
    expect(next).toHaveBeenCalledTimes(4);
  });

  it("does not mix up two questions that share a long preamble (BM25 tier)", async () => {
    const cache = await createSemanticLLMCache({ url: "redis://test", tokenMilestone: 0 });
    const next = llm((p) => `answer to: ${p}`);
    const head = "Please explain to me in detail the following topic: ";

    await cache({ prompt: `${head}Kubernetes pod scheduling`, model: "m" }, next);
    await cache({ prompt: `${head}Postgres index tuning`, model: "m" }, next);
    const reply = await cache({ prompt: `${head}Sourdough bread baking`, model: "m" }, next);

    expect(reply.cached).toBeFalsy();
    expect(reply.content).toBe(`answer to: ${head}Sourdough bread baking`);
  });

  it("keeps two long prompts with the same beginning apart (exact tier)", async () => {
    // BM25 switched off: this checks the exact key alone. Until 0.5.3 it was
    // the first 32 base64 characters of the prompt, i.e. its first 24 bytes.
    const cache = await createSemanticLLMCache({
      url: "redis://test",
      tokenMilestone: 0,
      bm25Threshold: Number.POSITIVE_INFINITY,
    });
    const next = llm((p) => `answer to: ${p}`);
    const head = "Please explain to me in detail the following topic: ";

    await cache({ prompt: `${head}Kubernetes pod scheduling`, model: "m" }, next);
    const reply = await cache({ prompt: `${head}Sourdough bread baking`, model: "m" }, next);

    expect(reply.content).toBe(`answer to: ${head}Sourdough bread baking`);
    expect(next).toHaveBeenCalledTimes(2);
  });
});
