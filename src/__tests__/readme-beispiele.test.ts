import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Live test 21.12.2026: five README examples did not match the exported API
// (`cache.getOrSet()` does not exist, `createSemanticLLMCache` is async and
// returns a middleware, sessions are objects, memory.search() needs the
// agentId, brainSearch() returns { results }). Every TypeScript block in the
// README is now compiled against src/ with the package's strict settings.
// Third-party packages (openai, langchain, ai) are typed `any` here: what is
// checked is the use of THIS package.

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const readme = readFileSync(join(root, "README.md"), "utf8");

function tsBlocks(md: string): string[] {
  const out: string[] = [];
  const re = /```(?:typescript|ts)\n([\s\S]*?)```/g;
  for (let m = re.exec(md); m; m = re.exec(md)) out.push(m[1]);
  return out;
}

const AMBIENT = `
declare module 'openai';
declare module '@langchain/openai';
declare module 'ai';
declare module '@ai-sdk/openai';
`;

function diagnose(blocks: string[]): string[] {
  const files = new Map<string, string>();
  blocks.forEach((code, i) => files.set(join(root, `__readme__/block-${i + 1}.ts`), `${code}\nexport {};\n`));
  files.set(join(root, "__readme__/ambient.d.ts"), AMBIENT);

  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    esModuleInterop: true,
    skipLibCheck: true,
    types: ["node"],
    baseUrl: root,
    paths: {
      "@cachly-dev/openclaw": ["src/index.ts"],
      "@cachly-dev/openclaw/*": ["src/*.ts"],
    },
  };
  const host = ts.createCompilerHost(options);
  const readFile = host.readFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  host.readFile = (f) => files.get(f) ?? readFile(f);
  host.fileExists = (f) => files.has(f) || fileExists(f);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (f, lang, ...rest) => {
    const text = files.get(f);
    return text !== undefined ? ts.createSourceFile(f, text, lang) : getSourceFile(f, lang, ...rest);
  };

  const program = ts.createProgram([...files.keys()], options, host);
  return ts.getPreEmitDiagnostics(program).map((d) => {
    const where = d.file ? `${d.file.fileName.replace(root + "/", "")}:${d.file.getLineAndCharacterOfPosition(d.start ?? 0).line + 1}` : "";
    return `${where} ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`;
  });
}

describe("README", () => {
  const blocks = tsBlocks(readme);

  it("has TypeScript examples to check", () => {
    expect(blocks.length).toBeGreaterThanOrEqual(10);
  });

  it("every TypeScript example compiles against the exported API", () => {
    expect(diagnose(blocks)).toEqual([]);
  }, 60_000);

  it("the check itself catches a call that does not exist", () => {
    const broken = `import { createSemanticLLMCache } from '@cachly-dev/openclaw'
const cache = createSemanticLLMCache({ url: 'redis://x' })
await cache.getOrSet('q', async () => ({ content: 'a', model: 'm' }))`;
    expect(diagnose([broken]).join("\n")).toMatch(/getOrSet/);
  }, 60_000);

  it("names no API this package does not have", () => {
    expect(readme).not.toMatch(/getOrSet|OpenClawApp/);
  });

  it("puts the remote MCP server first", () => {
    const cmd =
      'openclaw mcp add cachly --url https://mcp.cachly.dev/mcp --transport streamable-http \\\n  --header "Authorization=Bearer $CACHLY_KEY" --no-probe';
    expect(readme).toContain(cmd);
    expect(readme.indexOf(cmd)).toBeLessThan(readme.indexOf("## Setup"));
  });
});

describe("postinstall message", () => {
  it("shows no API this package does not have", () => {
    const text = readFileSync(join(root, "scripts/postinstall.js"), "utf8");
    expect(text).not.toMatch(/getOrSet/);
  });
});
