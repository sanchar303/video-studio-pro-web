# Video Studio Pro

A static, browser-local video converter for GitHub + Cloudflare Pages. Selected videos are processed on the visitor's device; no video is uploaded to a conversion server.

## Cloudflare Pages deployment

Use these exact build settings:

- Framework preset: **None** (leave it unselected if Cloudflare does not offer Vite)
- Build command: `npm run build`
- Build output directory: `dist`
- Root directory: `/`
- Environment variable: `NODE_VERSION` = `20`

The build intentionally uses Vite's standard `/src/main.js` entry point. Vite bundles the npm imports from `@ffmpeg/ffmpeg` and `@ffmpeg/util` into `/assets/*.js`. Do not change the script tag in `index.html` to `/app.js`, and do not set the Pages output directory to `/` or `public`.

The build runs a verification step after `vite build`. Deployment fails early with a clear message if `dist/index.html` does not reference a compiled asset bundle or if an unresolved `@ffmpeg/*` import remains.

## Local development

Requires Node.js 20 or newer.

```sh
npm install
npm run dev
```

Production build:

```sh
npm run build
npm run preview
```

## FFmpeg engine

The small FFmpeg JavaScript wrapper is bundled by Vite. Large WebAssembly core files are downloaded on demand from version-pinned FFmpeg 0.12.10 packages. The loader uses the ESM core build required by Vite/module workers. It keeps `ffmpeg-core.js` on its real HTTPS URL (rather than converting it to a blob URL, which prevents the wrapper from importing its ESM default export), tries jsDelivr, unpkg, and an alternate jsDelivr host, validates the downloaded WebAssembly file, and creates a local blob URL for the WASM and multi-thread worker assets. This avoids Cloudflare Pages' 25 MiB per-file asset limit. The selected source video is never sent to any CDN.

The multi-threaded core requires cross-origin isolation. The `_headers` file is copied to the published assets and supplies the necessary COOP/COEP response headers. If the browser cannot enable cross-origin isolation, the application falls back to the single-threaded core.

## Browser limitations

- Browser conversion uses FFmpeg WebAssembly on the CPU. It cannot invoke native NVIDIA NVENC from a normal webpage.
- Browser APIs do not expose system-wide CPU/GPU/VRAM utilization.
- Large videos can require substantial browser memory and may fail depending on the browser and available RAM.
- Fluid frame interpolation, ProRes and some codec combinations depend on the capabilities compiled into the selected FFmpeg core.
- HDR metadata may be preserved where supported; this build does not guarantee HDR-to-SDR tone mapping.
