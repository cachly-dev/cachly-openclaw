/**
 * The cache never costs a call.
 *
 * Found by failure injection (2026-12-24): if the store failed AFTER the model had
 * answered, the paid answer was thrown away; if it failed before, or one stored
 * entry was damaged, the conversation ended with an error instead of a model call.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
let failing: "none" | "read" | "write" = "none";

vi.mock("ioredis", () => {
  const cut = (): Promise<never> => Promise.reject(new Error("Connection is closed."));
  function Redis() {
    return {
      get: (k: string) => (failing === "read" ? cut() : Promise.resolve(store.get(k) ?? null)),
      set: (k: string, v: string) => (failing === "write" ? cut() : (store.set(k, v), Promise.resolve("OK"))),
      hgetall: () => (failing === "read" ? cut() : Promise.resolve({})),
      hset: () => (failing === "write" ? cut() : Promise.resolve(1)),
      expire: () => Promise.resolve(1),
      incr: () => Promise.resolve(1),
      incrby: () => Promise.resolve(1),
      scanStream: () => {
        const s = { on: (ev: string, fn: () => void) => { if (ev === "end") queueMicrotask(fn); return s; }, destroy: () => undefined };
        return s;
      },
    };
  }
  return { Redis, default: Redis };
});

const { createSemanticLLMCache } = await import("../llm-cache.js");
const req = { prompt: "why does the deploy fail?", model: "m" };
const answer = { content: "because of the port", model: "m" };
const embeddings = { exact: undefined, semantic: () => Promise.resolve([1, 0, 0]) };

beforeEach(() => { store.clear(); failing = "none"; });

describe.each(Object.entries(embeddings))("%s", (_name, embedFn) => {
  it.each(["read", "write"] as const)("store fails on %s: the answer arrives, the model runs once", async (kind) => {
    const mw = await createSemanticLLMCache({ url: "redis://x", embedFn, tokenMilestone: 0 });
    failing = kind;
    const model = vi.fn(async () => answer);
    expect((await mw(req, model)).content).toBe(answer.content);
    expect(model).toHaveBeenCalledTimes(1);
  });

  it("an error of the model reaches the caller, and is not retried", async () => {
    const mw = await createSemanticLLMCache({ url: "redis://x", embedFn, tokenMilestone: 0 });
    const model = vi.fn(async () => { throw new Error("model overloaded"); });
    await expect(mw(req, model)).rejects.toThrow("model overloaded");
    expect(model).toHaveBeenCalledTimes(1);
  });
});

it("a rate limited embedding service does not stop the conversation", async () => {
  const mw = await createSemanticLLMCache({ url: "redis://x", embedFn: () => Promise.reject(new Error("429")), tokenMilestone: 0 });
  expect((await mw(req, async () => answer)).content).toBe(answer.content);
});

it("a damaged entry counts as a miss and is replaced", async () => {
  const mw = await createSemanticLLMCache({ url: "redis://x", tokenMilestone: 0 });
  await mw(req, async () => answer);
  const key = [...store.keys()].find((k) => k.includes(":exact:"))!;
  store.set(key, '{"content":"because of the po');
  expect((await mw(req, async () => answer)).content).toBe(answer.content);
  expect(JSON.parse(store.get(key)!)).toEqual(answer);
});
