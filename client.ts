import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434/api/chat";
const MODEL = process.env.OLLAMA_MODEL || "qwen2.5:1.5b";

async function main() {
  const prompt =
    process.argv.slice(2).join(" ") ||
    "Open https://example.com, read its text, and list any links on the page.";

  // 1. Connect to our Puppeteer MCP server over stdio
  const transport = new StdioClientTransport({
    command: "npx",
    args: ["tsx", "server.ts"],
  });
  const client = new Client({ name: "ollama-mcp-client", version: "1.0.0" });
  await client.connect(transport);

  // 2. Discover tools dynamically from the MCP server
  const { tools } = await client.listTools();
  console.log("[MCP] Tools discovered:", tools.map((t) => t.name).join(", "));

  const ollamaTools = tools.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description ?? "",
      parameters: t.inputSchema,
    },
  }));

  const messages: Array<{ role: string; content: string; tool_calls?: any[] }> = [
    {
      role: "system",
      content: "You are a web agent. Use the provided browser tools to answer the user's request.",
    },
    { role: "user", content: prompt },
  ];

  // 3. Agent loop: Ollama picks tools -> MCP runs them -> feed results back
  for (let step = 1; step <= 6; step++) {
    const res = await fetch(OLLAMA_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        messages,
        tools: ollamaTools,
        stream: false,
      }),
    });

    if (!res.ok) throw new Error(`Ollama error: ${res.status} ${await res.text()}`);
    const data = await res.json();
    const msg = data.message;
    messages.push(msg);

    if (!msg.tool_calls?.length) {
      console.log("\n[Final Answer]\n" + msg.content);
      break;
    }

    for (const call of msg.tool_calls) {
      const { name, arguments: args } = call.function;
      console.log(`\n[Step ${step}] Ollama picked tool -> ${name}(${JSON.stringify(args)})`);

      const result = await client.callTool({ name, arguments: args });
      const text = (result.content as Array<{ type: string; text?: string }>)
        .map((c) => c.text ?? "")
        .join("\n");

      console.log(`[MCP Result] ${text.slice(0, 200)}${text.length > 200 ? "..." : ""}`);
      messages.push({ role: "tool", content: text });
    }
  }

  await transport.close();
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});