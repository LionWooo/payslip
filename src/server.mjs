#!/usr/bin/env node
// Payslip server: static UI + JSON API, no framework, no build step.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createApi } from "./api.mjs";
import { AnomaPayAdapter } from "./lib/anomapay.mjs";

const WEB_ROOT = fileURLToPath(new URL("../web/", import.meta.url));
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

export async function startServer({ port = Number(process.env.PORT ?? 4173), host = "127.0.0.1", chainId = 56 } = {}) {
  const adapter = await AnomaPayAdapter.create({ chainId });
  const handleApi = createApi({ adapter });

  const server = createServer(async (request, response) => {
    if (request.url?.startsWith("/api/") || request.url?.startsWith("/verify/")) {
      const result = await handleApi(request);
      response.writeHead(result.status, result.headers);
      response.end(result.body);
      return;
    }

    // static
    const url = new URL(request.url ?? "/", "http://localhost");
    const relative = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
    const safe = normalize(relative).replace(/^(\.\.[/\\])+/, "");
    const file = join(WEB_ROOT, safe);
    try {
      const body = await readFile(file);
      response.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
      response.end(body);
    } catch {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("not found");
    }
  });

  await new Promise((resolve) => server.listen(port, host, resolve));
  const address = server.address();
  return {
    server,
    adapter,
    url: `http://${host}:${address.port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1]);
if (isMain) {
  const started = await startServer();
  console.log(`Payslip listening on ${started.url} (AnomaPay mode: ${started.adapter.mode})`);
}
