# Video Studio Pro — Browser Edition

A static, browser-local video converter for GitHub + Cloudflare Pages. Video files are processed on the visitor's device; this project has no upload endpoint, account system, API, or paid backend.

## Important browser limitations

This is a browser-based equivalent, not a literal port of the Windows BAT application:

- Browser conversion uses FFmpeg WebAssembly on the CPU. It can use multi-threaded WebAssembly when the page is cross-origin isolated and the browser exposes `SharedArrayBuffer`.
- `navigator.hardwareConcurrency` reports the logical processor count available to the browser. It is not a guarantee that the browser will schedule every reported thread at full capacity.
- Web pages cannot invoke NVIDIA NVENC or read system-wide CPU/GPU/VRAM utilization through standard browser APIs. The GPU/NVENC option is therefore explicitly shown as unavailable rather than pretending to use it.
- 60/120 fps options perform frame-rate conversion (frame duplication/drop). They are not optical-flow or AI motion interpolation.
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

The build copies matching FFmpeg WebAssembly core assets into `public/ffmpeg/` and outputs the static site to `dist/`.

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

The `_headers` file is copied into the static output by Vite because it is at the project root only if copied. This project includes a Vite public directory; copy `_headers` into `public/_headers` before deployment if your build tool does not place it in `dist`. (The supplied build script does this automatically in the next step.)

## Privacy

The selected video is not sent to Cloudflare or any conversion server. FFmpeg core assets are downloaded from your own deployed site. The browser creates a local download link for the converted file.
