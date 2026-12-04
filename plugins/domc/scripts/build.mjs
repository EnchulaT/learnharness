// No bundling: the sources are self-contained. Copy them into dist/.
import * as fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = path.join(root, "dist");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const [from, to] of [["manifest.json", "manifest.json"], ["src/main.js", "main.js"], ["src/backend.cjs", "backend.cjs"], ["src/styles.css", "styles.css"], ["README.md", "README.md"], ["LICENSE", "LICENSE"]]) {
	fs.copyFileSync(path.join(root, from), path.join(out, to));
}
