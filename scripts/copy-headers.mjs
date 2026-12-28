import { cp, mkdir } from "node:fs/promises";
import { resolve } from "node:path";

// Keep the large FFmpeg WebAssembly binaries on jsDelivr, not in Pages assets.
await mkdir(resolve("public"), { recursive: true });
await cp(resolve("_headers"), resolve("public/_headers"));
console.log("Cloudflare isolation headers copied into public assets.");
