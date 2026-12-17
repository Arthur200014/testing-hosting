"use strict";
const fs = require("node:fs");
const net = require("node:net");
const tls = require("node:tls");
const path = require("node:path");
const root = path.join(process.env.WORK, "private-certs");
const server = tls.createServer({
  key: fs.readFileSync(path.join(root, "media.key")),
  cert: fs.readFileSync(path.join(root, "media.crt")),
  minVersion: "TLSv1.2"
}, incoming => {
  const upstream = net.createConnection({ host: "127.0.0.1", port: 27880 });
  for (const socket of [incoming, upstream]) {
    socket.setTimeout(110000, () => socket.destroy());
    socket.on("error", () => socket.destroy());
  }
  incoming.once("close", () => upstream.destroy());
  upstream.once("close", () => incoming.destroy());
  incoming.pipe(upstream).pipe(incoming);
});
server.on("error", () => { process.stderr.write("REVERSE_BIND\n"); process.exit(1); });
server.listen(24444, "127.0.0.2");
