import { cp, mkdir } from "node:fs/promises";
import { resolve } from "node:path";

// FFmpeg WASM cores are loaded from jsDelivr at runtime. Do not copy the large
// .wasm files into dist: Cloudflare Pages rejects any individual asset >25 MiB.
const publicDir = resolve("public");
await mkdir(publicDir, { recursive: true });
await cp(resolve("_headers"), resolve(publicDir, "_headers"));
console.log("Cloudflare cross-origin isolation headers copied; FFmpeg core will load from CDN.");
