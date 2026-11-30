// Copies the web app (the same files GitHub Pages serves) into www/ for Capacitor.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const out = path.join(root, "www");
const FILES = ["index.html", "styles.css", "core.js", "app.js", "manifest.webmanifest", "sw.js", "icons"];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const f of FILES) {
  fs.cpSync(path.join(root, f), path.join(out, f), { recursive: true });
}
console.log("www/ ready:", FILES.join(", "));
