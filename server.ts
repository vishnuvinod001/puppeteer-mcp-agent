import { McpServer } from
"@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from 
"@modelcontextprotocol/sdk/server/stdio.js";
import puppeteer, { Browser, Page } from "puppeteer";
import { z } from "zod";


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
    }
    return page;
}

// Tool 1: Navigate to a URL
server.tool(
    "open_page",
    "Navigate the browser to a given URL and return the page title.",
    { url: z.string().url().describe("Full URL starting with http:// or https://")},
    async ({ url }) => {
        const p = await getPage();
        await p.goto(url, { waitUntil: "domcontentloaded", timeout: 20000});
        const title = await p.title();
        return {
            content: [{ type: "text", text: `Opened ${url} (Title: "${title}")`}],
        };
    }
);

//Tool 2: Read visible text from the current page
server.tool(
    "get_page_text",
    "Extract visible text from the currently opened web page.",
    {},
    async ()=> {
        const p = await getPage();
        const text = await p.evaluate(() => document.body?.innerText || "");
        const trimmed = text.slice(0, 4000);
        return {
            content: [{ type: "text", text: trimmed || "(Page has no visible text)" }],
        };
    }
);

// Tool 3: List links on the current page
server.tool(
    "get_links",
    "List clickable links (label and URL) from the currently open web page.",
    {},
    async () => {
        const p = await getPage();
        const links = await p.evaluate(() =>
        Array.from(document.querySelectorAll("a[href]"))
    .slice(0, 25)
    .map((a) => ({
        text: (a.textContent || "").trim().slice(0, 60),
        href: (a as HTMLAnchorElement).href,
    }))
    .filter((l) => l.text && l.href.startsWith("http"))
    );
    return {
        content: [{ type: "text", text: JSON.stringify(links, null,2) }],
    };
    }
);

async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    // Always use console.error — stdout is reserved for MCP JSON-RPC messages!
    console.error("[MCP Server] Puppeteer MCP server ready on stdio.");
}

process.on("SIGINT", async () => {
    if (browser) await browser.close();
    process.exit(0);
});

main().catch((err) => {
    console.error("[MCP Server] Fatal error:", err);
    process.exit(1);
});