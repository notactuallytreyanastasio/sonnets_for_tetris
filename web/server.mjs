import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fork } from "node:child_process";
import { randomInt } from "node:crypto";

const page = readFileSync(new URL("./index.html", import.meta.url));
const card = readFileSync(new URL("./sonnets.png", import.meta.url));
const viewers = new Map();
let latest, updated = 0, game;
function broadcast() {
  game = fork(new URL("../sonnets-for-tetris.mjs", import.meta.url),
    ["--seed", String(randomInt(2 ** 32)), "--pieces", "500", "--delay", "3800"],
    { env: { ...process.env, SONNETS_BROADCAST: "1" }, stdio: ["ignore", "ignore", "inherit", "ipc"] });
  game.on("message", ({ frame, ...data }) => {
    updated = Date.now();
    latest = { terminal: "\x1b[2J\x1b[H" + frame, browser: "data: " + JSON.stringify(data) + "\n\n" };
    for (const [res, mode] of viewers) {
      if (!res.write(latest[mode])) res.destroy();
    }
  });
  game.on("exit", code => {
    if (code !== 0) process.exit(1);
    setTimeout(broadcast, 1000);
  });
}
const server = createServer((req, res) => {
  res.setHeader("Cache-Control", "no-store, no-transform");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET" && req.method !== "HEAD") return res.writeHead(405).end();
  if (req.url === "/sonnets.png") return res.writeHead(200, {
    "Content-Type": "image/png", "Content-Length": card.length, "Cache-Control": "public, max-age=3600"
  }).end(card);
  if (req.url === "/health") return res.writeHead(Date.now() - updated < 30000 ? 200 : 503).end();
  if (req.url === "/") return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'"
  }).end(page);
  if (req.url !== "/events" && req.url !== "/cli") return res.writeHead(404).end();
  const terminal = req.url === "/cli";
  const mode = terminal ? "terminal" : "browser";
  res.writeHead(200, { "Content-Type": (terminal ? "text/plain" : "text/event-stream") + "; charset=utf-8" });
  if (req.method === "HEAD") return res.end();
  res.flushHeaders();
  viewers.set(res, mode);
  res.on("close", () => viewers.delete(res));
  if (latest) res.write(latest[mode]);
});
server.listen(8080);
broadcast();
process.on("SIGTERM", () => { game.kill(); process.exit(0); });
