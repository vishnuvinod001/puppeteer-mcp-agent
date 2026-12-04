import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import puppeteer, { Browser, ElementHandle, Page } from "puppeteer";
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
  "Extract visible text from the current page. Pass an optional query to jump directly to a matching section.",
  { query: z.string().optional().describe("Optional keyword or name to search for on the page, e.g. 'India'") },
  async ({ query }) => {
    const p = await getPage();
    const fullText = await p.evaluate(() => {
      const root = document.querySelector("main, article, #mw-content-text, body") as HTMLElement | null;
      return (root?.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
    });

    let output: string;
    if (query) {
      const idx = fullText.toLowerCase().indexOf(query.toLowerCase());
      if (idx === -1) {
        output = `Text "${query}" not found on page. Top of page:\n\n${fullText.slice(0, 800)}`;
      } else {
        const start = Math.max(0, idx - 200);
        output = fullText.slice(start, start + 1800);
      }
    } else {
      output = fullText.slice(0, 1800);
    }

    return {
      content: [{ type: "text", text: output || "(Page has no visible text)" }],
    };
  }
);

server.tool(
  "get_links",
  "List clickable links (label and URL) from the current page. Pass an optional query to filter links.",
  { query: z.string().optional().describe("Optional keyword to filter link text or URL") },
  async ({ query }) => {
    const p = await getPage();
    const links = await p.evaluate((q) => {
      const needle = (q || "").toLowerCase();
      return Array.from(document.querySelectorAll("a[href]"))
        .map((a) => ({
          text: (a.textContent || "").trim().slice(0, 60),
          href: (a as HTMLAnchorElement).href,
        }))
        .filter((l) => l.text && l.href.startsWith("http"))
        .filter((l) => !needle || l.text.toLowerCase().includes(needle) || l.href.toLowerCase().includes(needle))
        .slice(0, 10);
    }, query);

    return {
      content: [{ type: "text", text: JSON.stringify(links, null, 2) }],
    };
  }
);

server.tool(
  "take_screenshot",
  "Take a PNG screenshot of the viewport, or target a specific element with selector and optional text match.",
  {
    filename: z.string().optional().describe("Optional filename like india.png"),
    selector: z.string().optional().describe("Optional CSS selector, e.g. '.country'"),
    text: z.string().optional().describe("Optional text inside the matched selector, e.g. 'India'"),
  },
  async ({ filename, selector, text }) => {
    const p = await getPage();
    fs.mkdirSync("screenshots", { recursive: true });
    const safeName = path.basename(filename || `shot-${Date.now()}.png`).replace(/[^\w.-]/g, "_");
    const finalName = safeName.endsWith(".png") ? safeName : `${safeName}.png`;
    const filePath = path.join("screenshots", finalName);

    if (selector) {
      const candidates = await p.$$(selector);
      if (candidates.length === 0) {
        return {
          content: [{ type: "text", text: `Selector "${selector}" not found.` }],
        };
      }

      let target: ElementHandle<Element> | null = candidates[0];
      if (text) {
        target = null;
        const needle = text.toLowerCase();
        for (const el of candidates) {
          const content = await el.evaluate((n) => (n as HTMLElement).innerText || n.textContent || "");
          if (content.toLowerCase().includes(needle)) {
            target = el;
            break;
          }
        }
        if (!target) {
          return {
            content: [{ type: "text", text: `No "${selector}" element containing "${text}" found.` }],
          };
        }
      }

      await target.screenshot({ path: filePath });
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