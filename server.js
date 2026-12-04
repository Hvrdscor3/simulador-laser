// LJ · Puente del simulador láser (sin dependencias, Node 16+)
// Recibe DMX de PRO DMX (su servidor 3D), Art-Net (UDP 6454) y sACN (UDP 5568) y lo pasa al navegador por SSE.
// También sirve la página en http://localhost:8770 para usarla sin internet (salvo la librería 3D).
const http = require("http"), fs = require("fs"), path = require("path"), dgram = require("dgram"), os = require("os");
const PORT = +process.env.PORT || 8770, DIR = __dirname;
const U = new Map();           // universo (Art-Net, desde 0) -> Uint8Array(512)
const clients = new Set();
let last = { src: "", proto: "", t: 0 }, dirty = new Set();

function store(uni, data, src, proto) {
  let b = U.get(uni); if (!b) { b = new Uint8Array(512); U.set(uni, b); }
  b.set(data.subarray(0, 512)); dirty.add(uni); last = { src, proto, t: Date.now() };
}

// ===== Nodo Art-Net virtual: responde a ArtPoll para que el software lo encuentre =====
const NODE = { short: "LJ Simulador", long: "Light Jockeys · Simulador DMX (nodo virtual)", ports: 4 };
let poll = { from: "", t: 0, n: 0 };
const NODE_IP = process.env.NODE_IP || "127.0.0.2";
const seen = new Map();   // registro de paquetes Art-Net para diagnosticar
function logPkt(op, r) { const k = r.address + " op 0x" + op.toString(16); if (!seen.has(k)) console.log("Art-Net recibido:", k); seen.set(k, (seen.get(k) || 0) + 1); }
function ifaceFor(ip) {          // IP propia en la misma red que quien pregunta
  const all = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === "IPv4");
  const toN = a => a.split(".").reduce((x, y) => (x << 8) + +y, 0) >>> 0;
  const hit = all.find(i => !i.internal && ((toN(i.address) & toN(i.netmask)) >>> 0) === ((toN(ip) & toN(i.netmask)) >>> 0));
  return hit || all.find(i => i.address === ip) || all.find(i => !i.internal) || all[0] || { address: "127.0.0.1", netmask: "255.0.0.0", mac: "00:00:00:00:00:00" };
}
const isLocal = ip => ip.startsWith("127.") || Object.values(os.networkInterfaces()).flat().some(i => i && i.address === ip);
function pollReply(toIp, bindIndex, uniBase) {
  const me = ifaceFor(toIp), b = Buffer.alloc(239);
  // Si quien pregunta está en esta misma PC (PRO DMX), ese programa ya ocupa su IP:6454.
  // Nos anunciamos en 127.0.0.2 (también es esta PC), que PRO DMX no ocupa, para que los datos lleguen aquí.
  const adv = isLocal(toIp) ? NODE_IP : me.address;
  b.write("Art-Net\0", 0, "latin1"); b.writeUInt16LE(0x2100, 8);
  adv.split(".").forEach((x, i) => b[10 + i] = +x); b.writeUInt16LE(6454, 14);
  b[16] = 0; b[17] = 1;                               // versión de firmware
  b[18] = (uniBase >> 8) & 0x7f; b[19] = (uniBase >> 4) & 0x0f;   // Net / SubNet
  b[20] = 0xff; b[21] = 0xff;                         // OEM desconocido
  b[23] = 0xd0;                                       // Status1: indicadores normales, puerto por red
  b.write(NODE.short.slice(0, 17), 26, "latin1"); b.write(NODE.long.slice(0, 63), 44, "utf8");
  b.write("#0001 [" + String(poll.n).padStart(4, "0") + "] Nodo virtual listo", 108, "latin1");
  b[173] = NODE.ports;
  for (let p = 0; p < NODE.ports; p++) { b[174 + p] = 0x80; b[182 + p] = 0x80; b[190 + p] = (uniBase + p) & 0x0f; }
  (me.mac || "00:00:00:00:00:00").split(":").forEach((x, i) => b[201 + i] = parseInt(x, 16) || 0);
  adv.split(".").forEach((x, i) => b[207 + i] = +x); b[211] = bindIndex;
  b[212] = 0x08;                                      // Status2: soporta direcciones de 15 bits
  return { b, me };
}
function answerPoll(r) {
  poll = { from: r.address, t: Date.now(), n: poll.n + 1 };
  const { b, me } = pollReply(r.address, 1, 0);
  const bc = me.address.split(".").map((x, i) => (+x & +me.netmask.split(".")[i]) | (~+me.netmask.split(".")[i] & 255)).join(".");
  for (const ip of new Set([r.address, bc, "255.255.255.255"])) sendTo(b, ip);
  console.log("ArtPoll de " + r.address + " → respondí como " + NODE.short + " en " + [...b.slice(10, 14)].join("."));
}

// Art-Net
const art = dgram.createSocket({ type: "udp4", reuseAddr: true });
// Segundo socket en la IP del nodo: así PRO DMX ve las respuestas salir de 127.0.0.2 y manda los datos ahí
const art2 = dgram.createSocket({ type: "udp4", reuseAddr: true });
let art2Ok = false;
art2.on("error", e => console.log("Nodo " + NODE_IP + ":", e.message));
art2.bind(6454, NODE_IP, () => { art2Ok = true; console.log("Nodo en " + NODE_IP + ":6454"); });
const sendTo = (b, ip) => ((art2Ok && ip.startsWith("127.")) ? art2 : art).send(b, 6454, ip, () => {});
art2.on("message", (m, r) => art.emit("message", m, r));
art.on("message", (m, r) => {
  if (m.length < 10 || m.toString("latin1", 0, 7) !== "Art-Net") return;
  const op = m.readUInt16LE(8); logPkt(op, r);
  if (op === 0x2000) { answerPoll(r); return; }
  if (m.length < 18 || op !== 0x5000) return;
  const uni = m[14] | (m[15] << 8), len = Math.min(m.readUInt16BE(16), m.length - 18);
  store(uni, m.subarray(18, 18 + len), r.address, "Art-Net");
});
// Anuncio periódico: aunque su búsqueda no nos llegue (puerto ocupado), PRO DMX recibe la respuesta
setInterval(() => {
  if (!artOk) return;
  const locals = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === "IPv4").map(i => i.address);
  for (const ip of new Set([...locals, "255.255.255.255", "2.255.255.255"])) { const { b } = pollReply(locals.includes(ip) ? ip : "127.0.0.1", 1, 0); sendTo(b, ip); }
}, 3000);
let artOk = false;
art.on("error", e => console.log("Art-Net:", e.message));
art.bind(6454, () => { artOk = true; try { art.setBroadcast(true); } catch (e) {} console.log("Nodo Art-Net virtual \"" + NODE.short + "\" escuchando en UDP 6454"); });

// ===== Enlace con PRO DMX por su "Servidor 3D" (no necesita universos Art-Net) =====
// PRO DMX escucha en 127.0.0.1:8021 y manda al puerto 8022 tramas [0x06][universo][512 valores + 0x20] a 40 Hz.
const cp = require("child_process");
let pro3d = null;
let pro = { ok: false, t: 0, frames: 0, killed: 0, tick: 0 };
// El visor 3D original ocupa el mismo puerto y se quedaría con los datos: lo cerramos para tomar su lugar
const killViewer = cb => cp.exec("powershell -NoProfile -Command \"Get-Process -Name 3D -EA SilentlyContinue | Where-Object { $_.Path -like '*DMX*' -or $_.Path -like '*Sunstar*' } | Stop-Process -Force -PassThru | ForEach-Object Id\"", (e, out) => {
  if (out && out.trim()) { pro.killed++; console.log("Cerré el visor 3D de PRO DMX para recibir sus datos"); }
  cb && cb();
});
// Saludo completo (capturado del visor original): [01] → PRO responde tipo 2 → [08] pide el patch →
// PRO manda el patch en trozos tipo 5 (el último lleva 0x80 en el byte 1) → [07] listo → tramas tipo 6.
const proSay = b => { try { pro.ok && pro3d.send(Buffer.from([b]), 8021, "127.0.0.1"); } catch (e) {} };
function openPro() {
  pro3d = dgram.createSocket({ type: "udp4", reuseAddr: true });
  pro3d.on("message", m => {
    if (m[0] === 2) return proSay(8);
    if (m[0] === 5) { if (m[1] & 0x80) proSay(7); return; }
    if (m[0] !== 6 || m.length < 3) return;
    const uni = m[1], data = Buffer.alloc(512);
    for (let i = 0; i < 512 && i + 2 < m.length; i++) data[i] = (m[i + 2] - 0x20) & 0xff;
    pro.t = Date.now(); pro.frames++; store(uni, data, "PRO DMX", "PRO DMX (servidor 3D)");
  });
  pro3d.on("error", e => {
    if (pro.ok) return console.log("Enlace PRO DMX:", e.message);
    console.log("El puerto 8022 está ocupado (visor 3D abierto). Lo cierro y reintento…");
    try { pro3d.close(); } catch (x) {}
    killViewer(() => setTimeout(openPro, 1500));
  });
  pro3d.bind(8022, () => { pro.ok = true; console.log("Enlace con el servidor 3D de PRO DMX en UDP 8022"); proSay(1); });
}
openPro();
setInterval(() => {
  if (!pro.ok || Date.now() - pro.t < 2500) return;
  if (++pro.tick % 3 === 0) killViewer();
  proSay(1);
}, 2000);

// sACN (E1.31), universos 1-16 por multicast; universo sACN n = Art-Net n-1
const sacn = dgram.createSocket({ type: "udp4", reuseAddr: true });
sacn.on("message", (m, r) => {
  if (m.length < 126 || m.toString("latin1", 4, 13) !== "ASC-E1.17") return;
  const uni = m.readUInt16BE(113), cnt = m.readUInt16BE(123) - 1;
  if (m[125] !== 0 || uni < 1) return;
  store(uni - 1, m.subarray(126, 126 + Math.min(cnt, 512)), r.address, "sACN");
});
sacn.on("error", e => console.log("sACN:", e.message));
sacn.bind(5568, () => { for (let u = 1; u <= 16; u++) try { sacn.addMembership(`239.255.0.${u}`); } catch (e) {} console.log("Escuchando sACN en UDP 5568"); });

// Empuja cambios a 44 Hz
setInterval(() => {                 // estado del puente aunque no lleguen datos
  if (!clients.size) return; const line = `event: stat
data: ${JSON.stringify({ poll, bound: artOk, last, pro: { live: Date.now() - pro.t < 2000, frames: pro.frames } })}

`; clients.forEach(c => c.write(line));
}, 1000);
setInterval(() => {
  if (!dirty.size || !clients.size) return;
  const msg = { src: last.src, proto: last.proto, poll, u: {} };
  dirty.forEach(u => msg.u[u] = Buffer.from(U.get(u)).toString("base64")); dirty.clear();
  const line = `data: ${JSON.stringify(msg)}\n\n`;
  clients.forEach(c => c.write(line));
}, 23);

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  // La página publicada (https) se conecta a este puente en localhost
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  if (req.method === "OPTIONS") { res.setHeader("Access-Control-Allow-Methods", "GET"); res.setHeader("Access-Control-Allow-Headers", "*"); res.writeHead(204); res.end(); return; }
  if (url === "/status") { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ app: "lj-puente", artnet: artOk, pro: { live: Date.now() - pro.t < 2000, frames: pro.frames }, poll, last, universes: [...U.keys()] })); return; }
  if (url === "/dmx") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write("retry: 1000\n\n"); clients.add(res);
    U.forEach((b, u) => dirty.add(u));
    req.on("close", () => clients.delete(res)); return;
  }
  const f = path.join(DIR, url === "/" ? "index.html" : url);
  if (!f.startsWith(DIR)) { res.writeHead(403); res.end(); return; }
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); res.end("no encontrado"); return; }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); res.end(d);
  });
}).listen(PORT, "127.0.0.1", () => console.log(`Simulador en http://localhost:${PORT}`));
