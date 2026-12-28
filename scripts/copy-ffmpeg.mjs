import { cp, mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

const require = createRequire(import.meta.url);
const root = resolve("public/ffmpeg");
await rm(root, { recursive: true, force: true });
await mkdir(root, { recursive: true });

function packageDistFile(packageName, filename) {
  // Resolve the package entry point rather than package.json, which some
  // package export maps intentionally hide.
  const entry = require.resolve(packageName);
  return resolve(dirname(entry), filename);
}

const assets = [
  ["@ffmpeg/core", "ffmpeg-core.js", "ffmpeg-core.js"],
  ["@ffmpeg/core", "ffmpeg-core.wasm", "ffmpeg-core.wasm"],
  ["@ffmpeg/core-mt", "ffmpeg-core.js", "ffmpeg-core-mt.js"],
  ["@ffmpeg/core-mt", "ffmpeg-core.wasm", "ffmpeg-core-mt.wasm"],
  ["@ffmpeg/core-mt", "ffmpeg-core.worker.js", "ffmpeg-core-mt.worker.js"]
];

for (const [pkg, sourceName, targetName] of assets) {
  await cp(packageDistFile(pkg, sourceName), resolve(root, targetName));
}

await cp(resolve("_headers"), resolve("public/_headers"));
console.log("FFmpeg WebAssembly assets and Cloudflare headers copied.");
