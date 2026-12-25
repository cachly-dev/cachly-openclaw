#!/usr/bin/env node
// Shown once after: npm install @cachly-dev/openclaw

const c = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  cyan: "\x1b[36m",
  yellow: "\x1b[33m",
  dim: "\x1b[2m",
};

const line = `${c.dim}─────────────────────────────────────────────────────${c.reset}`;

console.log(`
${line}
  ${c.bold}${c.red}🦅 @cachly-dev/openclaw${c.reset} ${c.dim}v${process.env.npm_package_version ?? ""}${c.reset}

  ${c.bold}You paid for that LLM answer. Stop paying for it again.${c.reset}

  ${c.cyan}const cached = await createSemanticLLMCache({ url: process.env.CACHLY_URL })${c.reset}
  ${c.cyan}const reply  = await cached({ prompt, model }, (req) => callYourModel(req))${c.reset}

  ${c.green}A question the cache knows is answered without a model call.${c.reset}
  ${c.yellow}OpenClaw:${c.reset} ${c.dim}(key: https://cachly.dev/setup-ai, as CACHLY_KEY)${c.reset}
  ${c.cyan}openclaw mcp add cachly --url https://mcp.cachly.dev/mcp --transport streamable-http --header "Authorization=Bearer $CACHLY_KEY" --no-probe${c.reset}

  ${c.dim}───────────────────────────────────────────────────────${c.reset}
  ${c.yellow}🧠 Also give your AI editor permanent memory:${c.reset}
  ${c.cyan}npx -y @cachly-dev/mcp-server autopilot${c.reset}   ${c.dim}Claude Code · Cursor · Copilot · Windsurf${c.reset}

${line}`);
