// Recipe photos are stored in the repo as base64 text (`*.webp.b64`)
// because the GitHub snapshot upload route only carries UTF-8 files.
// Decode them back to `*.webp` before the client build; the decoded
// binaries are gitignored build inputs, regenerated on every build.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function decodeAssets(repoRoot: string): number {
  const dir = join(repoRoot, "client/src/assets/recipes");
  if (!existsSync(dir)) return 0;
  let n = 0;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".webp.b64")) continue;
    const out = join(dir, name.slice(0, -4));
    if (existsSync(out)) continue;
    writeFileSync(out, Buffer.from(readFileSync(join(dir, name), "utf8").trim(), "base64"));
    n++;
  }
  if (n > 0) console.log(`[build] decoded ${n} recipe photos from base64`);
  return n;
}
