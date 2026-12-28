# Video Studio Pro — Browser Edition

A static, browser-local video converter for GitHub + Cloudflare Pages. Video files are processed on the visitor's device; this project has no upload endpoint, account system, API, or paid backend.

## Important browser limitations

This is a browser-based equivalent, not a literal port of the Windows BAT application:

- Browser conversion uses FFmpeg WebAssembly on the CPU. It can use multi-threaded WebAssembly when the page is cross-origin isolated and the browser exposes `SharedArrayBuffer`.
- `navigator.hardwareConcurrency` reports the logical processor count available to the browser. It is not a guarantee that the browser will schedule every reported thread at full capacity.
- Web pages cannot invoke NVIDIA NVENC or read system-wide CPU/GPU/VRAM utilization through standard browser APIs. The GPU/NVENC option is therefore explicitly shown as unavailable rather than pretending to use it.
- Quick Match frame-rate conversion duplicates/drops frames. Fluid Motion uses FFmpeg's `minterpolate` filter where included in the WebAssembly build; it is much slower and is not AI interpolation.
- ProRes 422 HQ and Quick File Swap options are included, but actual encoder/filter availability depends on the selected FFmpeg core build.
- HDR metadata may be carried through where supported by the FFmpeg build, but this version does not promise a proper HDR-to-SDR tone-map.
- Browser memory limits vary. Large videos (especially several hundred MB, 4K, or long footage) may fail or run slowly. The browser may need substantial RAM because WebAssembly keeps working data in memory.

## Run locally

Requires Node.js 20+.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. For threaded WebAssembly, use a browser that supports cross-origin isolation. Vite's local development server may not reproduce the production headers; test the production build with a server that sends the headers below.

## Build

```bash
npm run build
```

The build copies the Cloudflare response headers into the static output and outputs the site to `dist/`. The large FFmpeg WebAssembly cores are loaded on demand from the pinned jsDelivr package version `0.12.10`; they are not included in the Pages deployment, avoiding Cloudflare Pages’ 25 MiB per-file limit. The selected video remains local to the browser.

## Deploy to Cloudflare Pages

1. Create a GitHub repository and upload the contents of this folder (not the ZIP itself).
2. In Cloudflare, open **Workers & Pages → Create → Pages → Connect to Git**.
3. Select the repository.
4. Set:
   - Framework preset: **Vite**
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Node version: 20 or newer (set `NODE_VERSION=20` if needed).
5. Deploy.

The supplied header-copy script copies `_headers` into the static output. Keep these headers: they enable cross-origin isolation, which the multithreaded FFmpeg core requires.

## Privacy

The selected video is not sent to Cloudflare or any conversion server. The FFmpeg WebAssembly engine files are downloaded from jsDelivr when the user starts conversion. The video selected by the user is not uploaded to jsDelivr, Cloudflare, or any conversion server. The browser creates a local download link for the converted file.
