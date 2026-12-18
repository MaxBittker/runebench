// Tiny Gemini-API reverse proxy for agy in API-key mode.
//
// agy only lets --model pick ids from its built-in catalog, so an EAP model the
// catalog doesn't know (e.g. gemini-4-cobalt-eap) can't be selected directly.
// agy honors GOOGLE_GEMINI_BASE_URL, so we point it here, run it with a catalog
// model (e.g. gemini-4-carbon-medium), and rewrite the model id in the request
// path (and JSON body, if present) on the way upstream. Everything else —
// thinkingConfig, tools, streaming — passes through untouched.
//
// Env: PORT (8089), UPSTREAM, REWRITE_FROM (regex), REWRITE_TO, PROXY_LOG (file).
import { appendFileSync } from "node:fs";

const UPSTREAM = process.env.UPSTREAM || "https://generativelanguage.googleapis.com";
const FROM = new RegExp(process.env.REWRITE_FROM || "gemini-4-carbon(?:-[a-z]+)?", "g");
const TO = process.env.REWRITE_TO || "gemini-4-cobalt-eap";
const LOG = process.env.PROXY_LOG;
const port = Number(process.env.PORT || 8089);

function log(line: string) {
  if (!LOG) return;
  try { appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`); } catch {}
}

Bun.serve({
  port,
  hostname: "127.0.0.1",
  idleTimeout: 0, // long thinking turns stream nothing for minutes
  async fetch(req) {
    const u = new URL(req.url);
    const path = u.pathname.replace(FROM, TO);
    const headers = new Headers(req.headers);
    headers.delete("host");
    headers.delete("content-length");
    headers.delete("accept-encoding"); // let fetch negotiate; we strip encoding below
    let body: string | ArrayBuffer | undefined;
    if (req.method !== "GET" && req.method !== "HEAD") {
      const buf = await req.arrayBuffer();
      const ct = req.headers.get("content-type") || "";
      body = ct.includes("json") ? new TextDecoder().decode(buf).replace(FROM, TO) : buf;
    }
    const t0 = Date.now();
    let r: Response;
    try {
      r = await fetch(UPSTREAM + path + u.search, { method: req.method, headers, body });
    } catch (e) {
      log(`ERR ${req.method} ${u.pathname} -> ${path}: ${e}`);
      return new Response(JSON.stringify({ error: { code: 502, message: String(e), status: "UNAVAILABLE" } }),
        { status: 502, headers: { "content-type": "application/json" } });
    }
    log(`${r.status} ${req.method} ${u.pathname} -> ${path} ${Date.now() - t0}ms`);
    const out = new Headers(r.headers);
    out.delete("content-encoding"); // bun's fetch already decompressed the body
    out.delete("content-length");
    return new Response(r.body, { status: r.status, headers: out });
  },
});
log(`listening on ${port}: ${FROM} -> ${TO} via ${UPSTREAM}`);
