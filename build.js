// Genera "Simulador DMX.html": un solo archivo que se abre con doble clic, con el perfil del Sauron incluido.
const fs = require("fs"), zlib = require("zlib"), path = require("path");
const D = __dirname, perfil = process.argv[2] || path.join(D, "perfiles", "Sauron 10_29Ch.cp1");
const b = fs.readFileSync(perfil); let off = b.indexOf(0x78); const xml = zlib.inflateSync(b.slice(off)).toString("utf8");
let s = fs.readFileSync(path.join(D, "index.html"), "utf8");
s = s.replace("</body>", () => `<script id="defprof" type="text/plain">${Buffer.from(xml).toString("base64")}</script>\n</body>`);
fs.writeFileSync(path.join(D, "Simulador DMX.html"), s);
console.log("ok", (s.length / 1024 | 0) + " KB");
