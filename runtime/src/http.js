// HTTP servers on the host: Go's net/http Handlers serving the Fetch API's
// Requests. goesm's patch of net/http (internal/natives/patch/net/http)
// registers the Go function that serves one request; fetchHandler makes it a
// fetch handler (Cloudflare Workers, Deno.serve, Bun.serve), and
// http.ListenAndServe starts the host's own server with it (hostListen).

import { hostBuiltin } from "./host.js";
import { plainPanic } from "./panic.js";

// serve(handler, request, info) is net/http's hostServeJS: it resolves the
// Response, or an Error when the handler panicked before writing its header.
let serve = null;

export function setHTTPServer(fn) {
  serve = fn;
}

async function serveOne(h, req, info) {
  const res = await serve (h, req, info);
  if (res instanceof Error) throw res;
  return res;
}

/**
 * fetchHandler returns a fetch handler that serves each Request with the Go
 * http.Handler h (a nil Handler is http.DefaultServeMux), for Cloudflare
 * Workers (`export default { fetch: rt.fetchHandler(Handler()) }`),
 * Deno.serve, Bun.serve and service workers. h may also be the Promise of a
 * Handler that a Go function which may block returns. Each request runs in
 * its own goroutine; its body is read in full first. The Response resolves
 * when the handler returns, or when it flushes (http.Flusher,
 * http.ResponseController), after which the body streams. The request's
 * context is canceled when its signal aborts or the handler returns.
 */
export function fetchHandler(h) {
  if (serve === null) plainPanic("goesm: fetchHandler needs a program that uses net/http");
  if (h !== null && typeof (h).then === "function") {
    let handler;
    const ready = Promise.resolve(h).then((v) => (handler = v));
    return async (req) => serveOne(handler === undefined ? await ready : handler, req);
  }
  return (req) => serveOne(h, req);
}

// hostListen serves h on host:port with the host's server: Bun.serve,
// Deno.serve, or node:http. It calls listening(address, port) once it
// listens and done(error?) when it stops, and returns the function that
// stops it.
export function hostListen(
  id, host, port, h,
  listening, done,
) {
  const g = globalThis;
  const hostname = host === "" ? undefined : host;
  const info = (remoteAddr) => ({ remoteAddr, server: id });
  if (g.Bun?.serve) {
    let srv;
    try {
      srv = g.Bun.serve({
        port, hostname,
        fetch: (req, server) => {
          const ip = server.requestIP?.(req);
          return serveOne(h, req, info(ip ? joinHostPort(ip.address, ip.port) : ""));
        },
      });
    } catch (e) {
      queueMicrotask(() => done(e instanceof Error ? e : new Error(String(e))));
      return () => {};
    }
    listening(srv.hostname ?? "", srv.port);
    return () => {
      srv.stop(true);
      done();
    };
  }
  if (g.Deno?.serve) {
    const ac = new AbortController();
    const srv = g.Deno.serve(
      { port, hostname, signal: ac.signal, onListen: (a) => listening(a.hostname, a.port), onError: () => new Response(null, { status: 500 }) },
      (req, i) => serveOne(h, req, { ...info(i?.remoteAddr ? joinHostPort(i.remoteAddr.hostname, i.remoteAddr.port) : ""), noSignal: true }),
    );
    srv.finished.then(() => done(), (e) => done(e));
    return () => ac.abort();
  }
  const http = hostBuiltin("node:http");
  if (!http) plainPanic("goesm: http.ListenAndServe needs Node.js, Bun or Deno; elsewhere export a fetch handler (fetchHandler)");
  const srv = http.createServer((req, res) => nodeServe(h, req, res, info));
  srv.on("error", (e) => done(e));
  srv.on("close", () => done());
  srv.listen(port, hostname, () => {
    const a = srv.address();
    listening(a.address, a.port);
  });
  return () => {
    srv.close();
    srv.closeAllConnections?.();
  };
}

function joinHostPort(host, port) {
  return host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`;
}

// nodeServe serves one node:http request: the handler sees a request-like
// object (method, url, headers as [name, value] pairs, body, arrayBuffer, signal), and the
// Response is written back to res.
function nodeServe(h, req, res, info) {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", async () => {
    const ac = new AbortController();
    res.on("close", () => ac.abort());
    let body = null;
    if (chunks.length > 0) {
      let n = 0;
      for (const c of chunks) n += c.length;
      body = new Uint8Array(n);
      n = 0;
      for (const c of chunks) {
        body.set(c, n);
        n += c.length;
      }
    }
    const raw = req.rawHeaders;
    const pairs = [];
    for (let i = 0; i < raw.length; i += 2) pairs.push([raw[i], raw[i + 1]]);
    const scheme = req.socket?.encrypted ? "https" : "http";
    const request = {
      method: req.method,
      url: `${scheme}://${req.headers.host ?? "localhost"}${req.url}`,
      headers: pairs,
      body,
      arrayBuffer: () => Promise.resolve(body .buffer.slice(body .byteOffset, body .byteOffset + body .byteLength)),
      signal: ac.signal,
    };
    let response;
    try {
      response = await serveOne(h, request, info(joinHostPort(req.socket.remoteAddress ?? "", req.socket.remotePort ?? 0)));
    } catch {
      req.socket.destroy(); // a panic before the header: Go's server closes the connection
      return;
    }
    const headers = {};
    response.headers.forEach((v, k) => {
      if (k !== "set-cookie") headers[k] = v;
    });
    const cookies = response.headers.getSetCookie?.() ?? [];
    if (cookies.length > 0) headers["set-cookie"] = cookies;
    res.writeHead(response.status, headers);
    if (response.body === null) {
      res.end();
      return;
    }
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(value);
      }
      res.end();
    } catch {
      res.destroy();
    }
  });
}
