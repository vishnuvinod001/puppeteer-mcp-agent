# Puppeteer MCP Agent

A local AI web agent built from scratch with the **Model Context Protocol (MCP)**, **Puppeteer**, and **Ollama**—no cloud LLM APIs required.

The agent discovers browser tools over an MCP `stdio` connection, lets a local Ollama model (default: `qwen2.5:3b`) decide which tool to run step-by-step, and streams the trace and screenshots to a web UI.

## Architecture

- **[`server.ts`](server.ts)** — Custom MCP server (`@modelcontextprotocol/sdk` + `StdioServerTransport`) controlling headless Chromium via Puppeteer.
- **[`client.ts`](client.ts)** — CLI MCP client that discovers tools, converts their schemas for Ollama tool calling (`/api/chat`), and runs up to a 6-step agent loop.
- **[`web.ts`](web.ts)** & **[`public/index.html`](public/index.html)** — Lightweight Node HTTP server using Server-Sent Events (`/api/run`) to stream live agent status, tool calls, results, and captured PNG screenshots in the browser.

## Available MCP Tools

| Tool | Description | Parameters |
| :--- | :--- | :--- |
| `open_page` | Navigate to a URL and return the page title | `url` (required) |
| `get_page_text` | Extract readable article paragraphs from the current page | — |
| `get_links` | List up to 10 clickable HTTP(S) links on the page | — |
| `take_screenshot` | Capture a PNG of the viewport or a CSS selector into `screenshots/` | `filename` (optional), `selector` (optional) |

## Prerequisites

- **Node.js** (v18+ recommended)
- **Ollama** running locally with a tool-calling model:

```bash
ollama pull qwen2.5:3b
```

## Setup & Usage

1. **Install dependencies:**

```bash
npm install
```

2. **Run the streaming Web UI:**

```bash
npm run web
```

Open `http://localhost:3000`, enter a prompt (e.g. `Open https://example.com, take a screenshot, and summarize it.`), and watch the MCP tool calls and screenshots stream live.

3. **Or run the CLI agent:**

```bash
npm start -- "Open https://example.com, read its text, and list any links on the page."
```

4. **Run the standalone MCP server (optional):**

```bash
npm run server
```

## Configuration

| Variable | Default | Used In |
| :--- | :--- | :--- |
| `OLLAMA_URL` | `http://localhost:11434/api/chat` | `client.ts`, `web.ts` |
| `OLLAMA_MODEL` | `qwen2.5:3b` | `client.ts` |
| `PORT` | `3000` | `web.ts` |

## Tech Stack

- [Model Context Protocol SDK](https://github.com/modelcontextprotocol/typescript-sdk) (`@modelcontextprotocol/sdk`)
- [Puppeteer](https://pptr.dev/)
- [Ollama](https://ollama.com/) (`qwen2.5:3b`)
- TypeScript + `tsx` + Zod
