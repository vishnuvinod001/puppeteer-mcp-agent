import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import puppeteer, { Browser, Page } from "puppeteer";
import { z } from "zod";
import fs from "node:fs";
import path from "node:path";

const server = new McpServer({
  name: "puppeteer-mcp-server",
  version: "1.0.0",
});

let browser: Browser | null = null;
let page: Page | null = null;

async function getPage(): Promise<Page> {
  if (!browser) {
    browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });
  }
  if (!page) {
    page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
  }
  return page;
}

server.tool(
  "open_page",
  "Navigate the browser to a given URL and return the page title.",
  { url: z.string().url().describe("Full URL starting with http:// or https://") },
  async ({ url }) => {
    const p = await getPage();
    await p.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
    const title = await p.title();
    return {
      content: [{ type: "text", text: `Opened ${url} (Title: "${title}")` }],
    };
  }
);

server.tool(
  "get_page_text",
  "Extract the main readable article paragraphs from the currently open web page.",
  {},
  async () => {
    const p = await getPage();
    const text = await p.evaluate(() => {
      const paragraphs = Array.from(document.querySelectorAll("main p, article p, p"))
        .map((el) => (el.textContent || "").trim())
        .filter((t) => t.length > 20);
      if (paragraphs.length > 0) return paragraphs.join("\n\n");
      return (document.body?.innerText || "").trim();
    });
    const trimmed = text.slice(0, 1800);
    return {
      content: [{ type: "text", text: trimmed || "(Page has no visible text)" }],
    };
  }
);

server.tool(
  "get_links",
  "List clickable links (label and URL) from the currently open web page.",
  {},
  async () => {
    const p = await getPage();
    const links = await p.evaluate(() =>
      Array.from(document.querySelectorAll("a[href]"))
        .slice(0, 10)
        .map((a) => ({
          text: (a.textContent || "").trim().slice(0, 60),
          href: (a as HTMLAnchorElement).href,
        }))
        .filter((l) => l.text && l.href.startsWith("http"))
    );
    return {
      content: [{ type: "text", text: JSON.stringify(links, null, 2) }],
    };
  }
);

server.tool(
  "take_screenshot",
  "Take a PNG screenshot of the current viewport (or an optional CSS selector) and save it to screenshots/.",
  {
    filename: z.string().optional().describe("Optional filename like page.png"),
    selector: z.string().optional().describe("Optional CSS selector to capture one element"),
  },
  async ({ filename, selector }) => {
    const p = await getPage();
    fs.mkdirSync("screenshots", { recursive: true });
    const safeName = path.basename(filename || `shot-${Date.now()}.png`).replace(/[^\w.-]/g, "_");
    const finalName = safeName.endsWith(".png") ? safeName : `${safeName}.png`;
    const filePath = path.join("screenshots", finalName);

    if (selector) {
      const el = await p.$(selector);
      if (!el) {
        return {
          content: [
            { type: "text", text: `Selector "${selector}" not found. Call take_screenshot without selector instead.` },
          ],
        };
      }
      await el.screenshot({ path: filePath });
    } else {
      await p.screenshot({ path: filePath, fullPage: false });
    }

    return {
      content: [{ type: "text", text: `Saved screenshot to ${filePath}` }],
    };
  }
);

async function shutdown() {
  if (browser) await browser.close();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.stdin.on("close", shutdown);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[MCP Server] Puppeteer MCP server ready on stdio.");
}

main().catch((err) => {
  console.error("[MCP Server] Fatal error:", err);
  process.exit(1);
});