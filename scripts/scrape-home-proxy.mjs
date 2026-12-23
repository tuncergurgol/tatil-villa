/**
 * Ev bilgisayarında çalışan basit HTTP(S) CONNECT proxy.
 * Production sunucu SSH reverse tüneli ile buraya bağlanır;
 * hepsivilla / villavillam istekleri ev IP'sinden çıkar.
 *
 *   node scripts/scrape-home-proxy.mjs
 *   npm run scrape:home-proxy
 */
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { URL } from "node:url";

const PORT = Number(process.env.SCRAPE_HOME_PROXY_PORT || 18888);
const HOST = process.env.SCRAPE_HOME_PROXY_HOST || "127.0.0.1";

const server = http.createServer((req, res) => {
  if (!req.url?.startsWith("http")) {
    res.writeHead(400);
    res.end("This is a proxy; absolute URL required");
    return;
  }

  let target;
  try {
    target = new URL(req.url);
  } catch {
    res.writeHead(400);
    res.end("Bad URL");
    return;
  }

  const isHttps = target.protocol === "https:";
  const lib = isHttps ? https : http;
  const headers = { ...req.headers, host: target.host };
  delete headers["proxy-connection"];

  const upstream = lib.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (isHttps ? 443 : 80),
      path: `${target.pathname}${target.search}`,
      method: req.method,
      headers,
    },
    (upRes) => {
      res.writeHead(upRes.statusCode || 502, upRes.headers);
      upRes.pipe(res);
    }
  );
  upstream.on("error", (err) => {
    res.writeHead(502);
    res.end(String(err.message || err));
  });
  req.pipe(upstream);
});

server.on("connect", (req, clientSocket, head) => {
  const [host, portRaw] = String(req.url || "").split(":");
  const port = Number(portRaw) || 443;
  if (!host) {
    clientSocket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
    return;
  }

  const serverSocket = net.connect(port, host, () => {
    clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (head?.length) serverSocket.write(head);
    serverSocket.pipe(clientSocket);
    clientSocket.pipe(serverSocket);
  });

  serverSocket.on("error", () => {
    try {
      clientSocket.end();
    } catch {
      /* ignore */
    }
  });
  clientSocket.on("error", () => {
    try {
      serverSocket.end();
    } catch {
      /* ignore */
    }
  });
});

server.listen(PORT, HOST, () => {
  console.log(`[scrape-home-proxy] listening on http://${HOST}:${PORT}`);
  console.log(
    "[scrape-home-proxy] Sunucu .env: EXTERNAL_SCRAPE_PROXY=http://127.0.0.1:18888"
  );
  console.log(
    "[scrape-home-proxy] Tünel: npm run scrape:home-tunnel  (ayrı pencerede)"
  );
});
