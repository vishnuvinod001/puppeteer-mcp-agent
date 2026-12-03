import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const PORT = Number(process.env.PORT) || 3000;
const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434/api/chat";

function sendEvent(res: http.ServerResponse, data: unknown) {
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

async function runAgent(prompt: string, model: string, res: http.ServerResponse) {
  const transport = new StdioClientTransport({
    command: "npx",
    args: ["tsx", "server.ts"],
  });
  const client = new Client({ name: "ollama-mcp-web", version: "1.0.0" });

  try {
    sendEvent(res, { type: "status", text: "Connecting to MCP server..." });
    await client.connect(transport);
    const { tools } = await client.listTools();
    sendEvent(res, { type: "tools", tools: tools.map((t) => t.name) });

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
        content:
          "You are a web agent. Call ONE tool at a time and wait for its result before choosing the next step. Never print tool calls as JSON text—always invoke them directly.",
      },
      { role: "user", content: prompt },
    ];

    for (let step = 1; step <= 6; step++) {
      sendEvent(res, { type: "status", text: `Step ${step}: ${model} is thinking...` });

      const r = await fetch(OLLAMA_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, messages, tools: ollamaTools, stream: false }),
      });
      if (!r.ok) throw new Error(`Ollama error ${r.status}: ${await r.text()}`);

      const data = await r.json();
      const msg = data.message;
      messages.push(msg);

      if (!msg.tool_calls?.length) {
        sendEvent(res, { type: "answer", text: msg.content });
        break;
      }

      for (const call of msg.tool_calls) {
        const { name, arguments: args } = call.function;
        sendEvent(res, { type: "step", step, tool: name, args });
        sendEvent(res, { type: "status", text: `Running MCP tool: ${name}...` });

        const result = await client.callTool({ name, arguments: args });
        const text = (result.content as Array<{ type: string; text?: string }>)
          .map((c) => c.text ?? "")
          .join("\n");

        const match = text.match(/Saved screenshot to (screenshots[\\/][^\s]+)/);
        const screenshot = match ? "/" + match[1].replace(/\\/g, "/") : undefined;

        sendEvent(res, { type: "result", text, screenshot });
        messages.push({ role: "tool", content: text });
      }
    }
  } catch (err: any) {
    sendEvent(res, { type: "error", message: err?.message || String(err) });
  } finally {
    await transport.close();
    sendEvent(res, { type: "done" });
    res.end();
  }
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");

    if (url.pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return fs.createReadStream(path.join("public", "index.html")).pipe(res);
    }

    if (url.pathname.startsWith("/screenshots/")) {
      const file = path.join("screenshots", path.basename(url.pathname));
      if (!fs.existsSync(file)) {
        res.writeHead(404);
        return res.end("Not found");
      }
      res.writeHead(200, { "Content-Type": "image/png" });
      return fs.createReadStream(file).pipe(res);
    }

    if (url.pathname === "/api/run") {
      const prompt = url.searchParams.get("prompt") || "Open https://example.com and summarize it.";
      const model = url.searchParams.get("model") || "qwen2.5:3b";
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      return runAgent(prompt, model, res);
    }

    res.writeHead(404);
    res.end("Not found");
  })
  .listen(PORT, "0.0.0.0", () => {
    console.log(`MCP Agent UI running at http://localhost:${PORT}`);
  });