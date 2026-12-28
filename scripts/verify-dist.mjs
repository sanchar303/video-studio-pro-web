import { readFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";

const dist = resolve("dist");
const html = await readFile(join(dist, "index.html"), "utf8");

if (!/src=["']\/assets\/[^"']+\.js["']/.test(html)) {
  throw new Error("Build verification failed: dist/index.html is not referencing a bundled /assets/*.js file. Check the Vite entry point.");
}
if (/src=["']\/(?:app\.js|src\/main\.js)["']/.test(html)) {
  throw new Error("Build verification failed: dist/index.html still references source JavaScript instead of the Vite bundle.");
}

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(full));
    else files.push(full);
  }
  return files;
}

const jsFiles = (await walk(dist)).filter((file) => file.endsWith(".js"));
if (!jsFiles.length) throw new Error("Build verification failed: no JavaScript bundles were emitted.");
for (const file of jsFiles) {
  const source = await readFile(file, "utf8");
  if (/\bfrom\s*["']@ffmpeg\/(?:ffmpeg|util)["']|\bimport\s*["']@ffmpeg\/(?:ffmpeg|util)["']/.test(source)) {
    throw new Error(`Build verification failed: unresolved npm import found in ${file}.`);
  }
}

console.log(`Build verified: HTML points to Vite assets and ${jsFiles.length} JavaScript bundle(s) contain no unresolved FFmpeg package imports.`);

const sourceMain = await readFile(resolve("src/main.js"), "utf8");
if (!sourceMain.includes("/dist/esm") || /const base = `\$\{origin\}\/\$\{packageName\}@\$\{FFmpegCoreVersion\}\/dist\/umd/.test(sourceMain)) {
  throw new Error("Build verification failed: FFmpeg must load the ESM core build when using Vite/module workers.");
}
if (/createObjectURL\(new Blob\(\[blob\]/.test(sourceMain)) {
  throw new Error("Build verification failed: do not convert the FFmpeg core ESM entry point into a blob URL.");
}
