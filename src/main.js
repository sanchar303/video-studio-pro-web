import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile } from "@ffmpeg/util";
import "./style.css";

const $ = (id) => document.getElementById(id);
const els = {
  file: $("fileInput"), drop: $("dropzone"), fileCard: $("fileCard"), fileName: $("fileName"),
  fileMeta: $("fileMeta"), remove: $("removeFile"), codec: $("codec"), engine: $("engine"),
  resolution: $("resolution"), fps: $("fps"), quality: $("quality"), container: $("container"),
  audio: $("audio"), color: $("color"), fpsMethod: $("fpsMethod"), customWidth: $("customWidth"),
  customHeight: $("customHeight"), customSizeField: $("customSizeField"), convert: $("convertBtn"),
  ready: $("readyText"), engineStatus: $("engineStatus"), progressPanel: $("progressPanel"),
  progressTitle: $("progressTitle"), progressPercent: $("progressPercent"), progressFill: $("progressFill"),
  elapsed: $("elapsed"), remaining: $("remaining"), outputSize: $("outputSize"), log: $("logLine"),
  cancel: $("cancelBtn"), complete: $("completePanel"), completeMeta: $("completeMeta"),
  download: $("downloadLink"), again: $("convertAgain"), presetLabel: $("presetLabel"),
  threads: $("threadCount"), threadDetail: $("threadDetail"), appError: $("appError")
};

const requiredElements = ["file", "drop", "fileCard", "fileName", "fileMeta", "remove", "convert", "ready", "appError"];
const missingElements = requiredElements.filter((key) => !els[key]);
if (missingElements.length) {
  throw new Error(`Video Studio Pro could not initialise. Missing page elements: ${missingElements.join(", ")}`);
}

let selectedFile = null;
let ffmpeg = null;
let engineReady = false;
let enginePromise = null;
let busy = false;
let cancelRequested = false;
let outputUrl = null;
let startedAt = 0;
let lastProgress = 0;
let progressTimer = null;
let videoDuration = 0;
let probeUrl = null;

const logicalThreads = Math.max(1, Number(navigator.hardwareConcurrency) || 2);
els.threads.textContent = String(logicalThreads);
els.threadDetail.textContent = `${logicalThreads} logical processor${logicalThreads === 1 ? "" : "s"} reported by browser`;

const presets = {
  balanced: { codec: "h264", resolution: "original", fps: "original", fpsMethod: "quick", quality: "balanced", container: "mp4", audio: "copy", color: "preserve", label: "BALANCED PRESET" },
  "1080": { codec: "h264", resolution: "1080", fps: "original", fpsMethod: "quick", quality: "high", container: "mp4", audio: "copy", color: "preserve", label: "FULL HD PRESET" },
  "4k": { codec: "h265", resolution: "2160", fps: "original", fpsMethod: "quick", quality: "balanced", container: "mp4", audio: "copy", color: "preserve", label: "ULTRA HD PRESET" },
  smooth60: { codec: "h264", resolution: "original", fps: "60", fpsMethod: "fluid", quality: "fast", container: "mp4", audio: "copy", color: "preserve", label: "60 FPS PRESET" },
  smooth120: { codec: "h264", resolution: "original", fps: "120", fpsMethod: "fluid", quality: "fast", container: "mp4", audio: "copy", color: "preserve", label: "120 FPS PRESET" },
  vertical: { codec: "h264", resolution: "vertical", fps: "original", fpsMethod: "quick", quality: "balanced", container: "mp4", audio: "aac", color: "preserve", label: "VERTICAL PRESET" },
  playback: { codec: "h264", resolution: "original", fps: "original", fpsMethod: "quick", quality: "balanced", container: "mp4", audio: "aac", color: "sdr", label: "PLAYBACK PRESET" },
  custom: { label: "CUSTOM SETTINGS" },
  swap: { codec: "copy", resolution: "original", fps: "original", fpsMethod: "quick", quality: "fast", container: "mkv", audio: "copy", color: "preserve", label: "QUICK FILE SWAP" }
};

function showError(message) {
  els.appError.textContent = message;
  els.appError.classList.remove("hidden");
}

function clearError() {
  els.appError.textContent = "";
  els.appError.classList.add("hidden");
}

function updateCustomSizeVisibility() {
  els.customSizeField.classList.toggle("hidden", els.resolution.value !== "custom");
}

function setPreset(name) {
  const preset = presets[name];
  if (!preset) return;
  document.querySelectorAll(".preset").forEach((button) => {
    button.classList.toggle("active", button.dataset.preset === name);
  });
  if (name !== "custom") {
    for (const key of ["codec", "resolution", "fps", "fpsMethod", "quality", "container", "audio", "color"]) {
      els[key].value = preset[key];
    }
  }
  els.presetLabel.textContent = preset.label;
  updateCustomSizeVisibility();
}

document.querySelectorAll(".preset").forEach((button) => {
  button.addEventListener("click", () => setPreset(button.dataset.preset));
});
["codec", "resolution", "fps", "fpsMethod", "quality", "container", "audio", "color"].forEach((id) => {
  $(id).addEventListener("change", () => {
    setPreset("custom");
    if (id === "resolution") updateCustomSizeVisibility();
  });
});

function fmtBytes(bytes) {
  if (!Number.isFinite(bytes)) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) { value /= 1024; index += 1; }
  return `${value.toFixed(index ? 1 : 0)} ${units[index]}`;
}

function fmtTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours
    ? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
    : `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function safeName(name) {
  return name.replace(/\.[^.]+$/, "").replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").slice(0, 100) || "video";
}

function isSupportedVideo(file) {
  if (!file) return false;
  const supportedExtension = /\.(mp4|mkv|mov|avi|webm|m4v|ts|mts|m2ts|mpeg|mpg|3gp|ogv)$/i.test(file.name);
  return file.type.startsWith("video/") || supportedExtension;
}

function selectFile(file) {
  if (!file) return;
  clearError();
  if (!isSupportedVideo(file)) {
    showError("That file does not look like a supported video. Choose an MP4, MKV, MOV, AVI, WEBM or M4V file.");
    els.file.value = "";
    return;
  }
  if (busy) {
    showError("Wait for the current conversion to finish before choosing another video.");
    return;
  }

  selectedFile = file;
  videoDuration = 0;
  els.fileName.textContent = file.name;
  els.fileMeta.textContent = `${fmtBytes(file.size)} · ${file.type || "video file"} · reading details…`;
  els.fileCard.classList.remove("hidden");
  els.drop.classList.add("hidden");
  els.convert.disabled = false;
  els.ready.textContent = file.size > 500 * 1024 ** 2
    ? "Video selected. Large files may need substantial browser memory."
    : "Video selected. Your file stays on this device.";
  els.complete.classList.add("hidden");
  els.progressPanel.classList.add("hidden");
  if (outputUrl) { URL.revokeObjectURL(outputUrl); outputUrl = null; }
  if (probeUrl) URL.revokeObjectURL(probeUrl);

  probeUrl = URL.createObjectURL(file);
  const probeVideo = document.createElement("video");
  probeVideo.preload = "metadata";
  probeVideo.muted = true;
  probeVideo.onloadedmetadata = () => {
    videoDuration = Number.isFinite(probeVideo.duration) ? probeVideo.duration : 0;
    els.fileMeta.textContent = `${fmtBytes(file.size)} · ${fmtTime(videoDuration)} · ${probeVideo.videoWidth} × ${probeVideo.videoHeight}`;
    if (probeUrl) URL.revokeObjectURL(probeUrl);
    probeUrl = null;
    probeVideo.removeAttribute("src");
    probeVideo.load();
  };
  probeVideo.onerror = () => {
    els.fileMeta.textContent = `${fmtBytes(file.size)} · ${file.type || "video file"} · metadata unavailable`;
    if (probeUrl) URL.revokeObjectURL(probeUrl);
    probeUrl = null;
  };
  probeVideo.src = probeUrl;
}

// File-picker event: this handler is attached after Vite has bundled the entry point.
els.file.addEventListener("change", (event) => {
  const file = event.currentTarget.files?.[0];
  if (file) selectFile(file);
});

// Make keyboard activation work in the same way as clicking the drop area.
els.drop.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    els.file.click();
  }
});

els.remove.addEventListener("click", () => {
  if (busy) return;
  selectedFile = null;
  videoDuration = 0;
  els.file.value = "";
  els.fileCard.classList.add("hidden");
  els.drop.classList.remove("hidden");
  els.convert.disabled = true;
  els.ready.textContent = "Select a video to begin.";
  els.complete.classList.add("hidden");
  if (probeUrl) { URL.revokeObjectURL(probeUrl); probeUrl = null; }
  if (outputUrl) { URL.revokeObjectURL(outputUrl); outputUrl = null; }
  clearError();
});

["dragenter", "dragover"].forEach((eventName) => {
  els.drop.addEventListener(eventName, (event) => {
    event.preventDefault();
    event.stopPropagation();
    els.drop.classList.add("dragover");
  });
});
["dragleave", "drop"].forEach((eventName) => {
  els.drop.addEventListener(eventName, (event) => {
    event.preventDefault();
    event.stopPropagation();
    els.drop.classList.remove("dragover");
  });
});
els.drop.addEventListener("drop", (event) => {
  const file = event.dataTransfer?.files?.[0];
  if (file) selectFile(file);
});

function logLine(message) {
  if (els.log) els.log.textContent = String(message).slice(0, 220);
}

function attachEngineEvents(instance) {
  instance.on("log", ({ message }) => {
    if (!message) return;
    const match = message.match(/time=(\d{2}:\d{2}:\d{2}(?:\.\d+)?)/);
    if (match) updateFromTime(match[1]);
  });
  instance.on("progress", ({ progress, time }) => {
    if (Number.isFinite(progress) && progress >= 0) setProgress(Math.min(0.995, progress));
    if (time) updateFromTime(typeof time === "number" ? time : String(time));
  });
}

// The current wrapper is @ffmpeg/ffmpeg 0.12.15; its matching core packages
// are @ffmpeg/core and @ffmpeg/core-mt 0.12.10 (the upstream release pairing).
const FFmpegCoreVersion = "0.12.10";
const FFmpegCdnOrigins = [
  "https://cdn.jsdelivr.net/npm",
  "https://unpkg.com",
  "https://fastly.jsdelivr.net/npm"
];

function describeLoadError(error) {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error || "Unknown browser or network error");
}

async function fetchAsBlobURL(url, mimeType) {
  let response;
  try {
    response = await fetch(url, { mode: "cors", credentials: "omit", cache: "force-cache" });
  } catch (error) {
    throw new Error(`Network request failed for ${new URL(url).host}: ${describeLoadError(error)}`);
  }

  if (!response.ok) {
    throw new Error(`CDN returned HTTP ${response.status} ${response.statusText} for ${url}`);
  }

  const blob = await response.blob();
  if (!blob.size) throw new Error(`CDN returned an empty file for ${url}`);

  if (mimeType === "application/wasm") {
    const signature = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    if (signature.length !== 4 || signature[0] !== 0 || signature[1] !== 97 || signature[2] !== 115 || signature[3] !== 109) {
      throw new Error(`The CDN response was not a valid WebAssembly file: ${url}`);
    }
  } else {
    const sample = (await blob.slice(0, 160).text()).trimStart().toLowerCase();
    if (sample.startsWith("<!doctype html") || sample.startsWith("<html")) {
      throw new Error(`The CDN returned an HTML page instead of JavaScript: ${url}`);
    }
  }

  const typedBlob = new Blob([blob], { type: mimeType });
  return URL.createObjectURL(typedBlob);
}

async function loadCoreVariant(threaded) {
  const packageName = threaded ? "@ffmpeg/core-mt" : "@ffmpeg/core";
  const errors = [];

  for (const origin of FFmpegCdnOrigins) {
    // IMPORTANT: Vite runs @ffmpeg/ffmpeg in a module worker. That worker
    // dynamically imports the core and expects an ESM default export. Do not
    // use the classic-script build or turn ffmpeg-core.js into a blob URL here.
    const base = `${origin}/${packageName}@${FFmpegCoreVersion}/dist/esm`;
    const coreURL = `${base}/ffmpeg-core.js`;
    const blobURLs = [];
    let instance = null;

    try {
      els.engineStatus.textContent = threaded
        ? "LOADING MULTI-THREAD ENGINE"
        : "LOADING COMPATIBLE ENGINE";
      logLine(`Loading ${threaded ? "multi-thread" : "single-thread"} ESM core from ${new URL(origin).host}…`);

      // Keep the ESM core on its real HTTPS URL so its module format and URL
      // origin are preserved. Large/WASM and pthread worker files are turned
      // into same-origin blob URLs for reliable cross-origin isolation.
      const wasmURL = await fetchAsBlobURL(`${base}/ffmpeg-core.wasm`, "application/wasm");
      blobURLs.push(wasmURL);

      const config = { coreURL, wasmURL };
      if (threaded) {
        const workerURL = await fetchAsBlobURL(`${base}/ffmpeg-core.worker.js`, "text/javascript");
        blobURLs.push(workerURL);
        config.workerURL = workerURL;
      }

      instance = new FFmpeg();
      ffmpeg = instance;
      attachEngineEvents(instance);
      await instance.load(config);

      // Keep worker/WASM blob URLs alive for the lifetime of the loaded engine.
      instance.__videoStudioBlobURLs = blobURLs;
      engineReady = true;
      if (threaded) {
        els.threadDetail.textContent = `${logicalThreads} logical processors · multi-thread WebAssembly enabled`;
        logLine(`Multi-thread engine ready · ${logicalThreads} browser-reported logical processors`);
      } else {
        els.threadDetail.textContent = `${logicalThreads} reported · single-thread WebAssembly`;
        logLine("Single-thread engine ready.");
      }
      return;
    } catch (error) {
      const detail = describeLoadError(error);
      errors.push(`${new URL(origin).host}: ${detail}`);
      try { instance?.terminate(); } catch { /* clean up a partially loaded worker */ }
      if (ffmpeg === instance) ffmpeg = null;
      for (const blobURL of blobURLs) URL.revokeObjectURL(blobURL);
    }
  }

  throw new Error(`${threaded ? "Multi-thread" : "Single-thread"} FFmpeg ESM core could not load. ${errors.join(" | ")}`);
}

async function loadEngine() {
  if (engineReady && ffmpeg) return;
  if (enginePromise) return enginePromise;

  enginePromise = (async () => {
    els.engineStatus.textContent = "LOADING CONVERSION ENGINE";
    logLine("Preparing the local FFmpeg WebAssembly engine…");
    const canUseThreads = self.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined";
    const failures = [];

    if (canUseThreads) {
      try {
        await loadCoreVariant(true);
        els.engineStatus.textContent = "MULTI-THREAD ENGINE READY";
        return;
      } catch (error) {
        failures.push(describeLoadError(error));
        logLine("Multi-thread engine unavailable. Trying single-thread fallback…");
      }
    }

    try {
      await loadCoreVariant(false);
      els.engineStatus.textContent = "BROWSER ENGINE READY";
      if (!canUseThreads) {
        els.threadDetail.textContent = `${logicalThreads} reported · single-thread fallback (site isolation unavailable)`;
      }
      return;
    } catch (error) {
      failures.push(describeLoadError(error));
      engineReady = false;
      ffmpeg = null;
      els.engineStatus.textContent = "ENGINE LOAD FAILED";
      throw new Error(`Could not load the FFmpeg ESM engine. ${failures.join(" || ")} Check browser console network errors and access to the pinned FFmpeg core files.`);
    }
  })();

  try {
    await enginePromise;
  } finally {
    enginePromise = null;
  }
}

function parseClock(clock) {
  const parts = String(clock).split(":").map(Number);
  return parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : NaN;
}

function updateFromTime(time) {
  if (!selectedFile || !videoDuration) return;
  const value = typeof time === "number" ? time : parseClock(time);
  if (videoDuration > 0 && Number.isFinite(value)) setProgress(Math.min(0.995, value / videoDuration));
}

function setProgress(progress) {
  lastProgress = Math.max(lastProgress, progress);
  const percentage = Math.round(lastProgress * 100);
  els.progressPercent.textContent = `${percentage}%`;
  els.progressFill.style.width = `${percentage}%`;
  const elapsed = (Date.now() - startedAt) / 1000;
  els.elapsed.textContent = fmtTime(elapsed);
  els.remaining.textContent = lastProgress > 0.01
    ? fmtTime(elapsed * (1 - lastProgress) / lastProgress)
    : "Calculating";
}

function buildArgs(inputName, outputName) {
  const codec = els.codec.value;
  const resolution = els.resolution.value;
  const fps = els.fps.value;
  const isCopy = codec === "copy";
  const args = ["-hide_banner", "-y", "-i", inputName, "-map", "0:v:0", "-map", "0:a?"];
  const filters = [];

  if (isCopy && (resolution !== "original" || fps !== "original" || els.color.value !== "preserve")) {
    throw new Error("Quick File Swap cannot resize, change frame rate or change colour format. Restore original settings or choose an encoding codec.");
  }

  if (resolution === "720") filters.push("scale=-2:720");
  if (resolution === "1080") filters.push("scale=-2:1080");
  if (resolution === "1440") filters.push("scale=-2:1440");
  if (resolution === "2160") filters.push("scale=-2:2160");
  if (resolution === "vertical") filters.push("scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2");
  if (resolution === "vertical4k") filters.push("scale=2160:3840:force_original_aspect_ratio=decrease,pad=2160:3840:(ow-iw)/2:(oh-ih)/2");
  if (resolution === "custom") {
    const width = Math.max(16, Math.min(8192, Math.floor(Number(els.customWidth.value) || 1920)));
    const height = Math.max(16, Math.min(8192, Math.floor(Number(els.customHeight.value) || 1080)));
    filters.push(`scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`);
  }
  if (fps !== "original") {
    if (els.fpsMethod.value === "fluid") {
      filters.push(`minterpolate=fps=${fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1`);
    } else {
      filters.push(`fps=${fps}`);
    }
  }
  if (els.color.value === "sdr") filters.push("format=yuv420p");
  if (filters.length) args.push("-vf", filters.join(","));

  const threads = String(logicalThreads);
  if (codec === "copy") {
    args.push("-c:v", "copy");
  } else if (codec === "prores") {
    args.push("-threads", threads, "-c:v", "prores_ks", "-profile:v", "3", "-vendor", "apl0", "-pix_fmt", "yuv422p10le");
  } else if (codec === "h264") {
    const preset = els.quality.value === "fast" ? "ultrafast" : els.quality.value === "small" ? "slow" : "veryfast";
    const crf = els.quality.value === "high" ? "18" : els.quality.value === "small" ? "22" : "20";
    args.push("-threads", threads, "-c:v", "libx264", "-preset", preset, "-crf", crf, "-pix_fmt", "yuv420p");
  } else {
    const preset = els.quality.value === "fast" ? "ultrafast" : els.quality.value === "small" ? "slow" : "veryfast";
    const crf = els.quality.value === "high" ? "20" : els.quality.value === "small" ? "26" : "23";
    args.push("-threads", threads, "-c:v", "libx265", "-preset", preset, "-crf", crf);
    if (codec === "h26510" || els.color.value === "10bit") args.push("-pix_fmt", "yuv420p10le");
    else args.push("-pix_fmt", "yuv420p");
    args.push("-x265-params", `pools=${threads}`);
  }

  if (outputName.endsWith(".mkv")) args.push("-map", "0:s?", "-c:s", "copy");
  if (els.audio.value === "none") args.push("-an");
  else if (els.audio.value === "aac") args.push("-c:a", "aac", "-b:a", "192k");
  else args.push("-c:a", "copy");
  if (els.container.value === "mp4") args.push("-movflags", "+faststart");
  args.push("-map_metadata", "0", "-max_muxing_queue_size", "1024", outputName);
  return args;
}

async function startConversion() {
  if (!selectedFile || busy) return;
  const sourceFile = selectedFile;
  busy = true;
  cancelRequested = false;
  lastProgress = 0;
  clearError();
  els.convert.disabled = true;
  els.remove.disabled = true;
  els.file.disabled = true;
  els.complete.classList.add("hidden");
  els.progressPanel.classList.remove("hidden");
  els.progressTitle.textContent = "Preparing your video";
  els.progressPercent.textContent = "0%";
  els.progressFill.style.width = "0%";
  els.outputSize.textContent = "—";
  els.elapsed.textContent = "00:00";
  els.remaining.textContent = "Calculating";
  els.cancel.disabled = false;
  els.cancel.textContent = "Cancel conversion";
  startedAt = Date.now();
  progressTimer = window.setInterval(() => {
    els.elapsed.textContent = fmtTime((Date.now() - startedAt) / 1000);
  }, 500);

  let inputName = null;
  let outputName = null;
  try {
    await loadEngine();
    if (cancelRequested) throw new Error("Conversion cancelled.");
    els.progressTitle.textContent = "Converting your video";
    logLine("Reading source video into local browser memory…");
    const inputExt = (sourceFile.name.match(/\.([^.]+)$/)?.[1] || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4";
    inputName = `source.${inputExt}`;
    const outputExt = els.codec.value === "prores" ? "mov" : els.container.value;
    outputName = `converted.${outputExt}`;
    await ffmpeg.writeFile(inputName, await fetchFile(sourceFile));
    if (cancelRequested) throw new Error("Conversion cancelled.");

    const args = buildArgs(inputName, outputName);
    logLine(`Encoding with ${logicalThreads} browser-reported logical processor(s)…`);
    const exitCode = await ffmpeg.exec(args);
    if (cancelRequested) throw new Error("Conversion cancelled.");
    if (exitCode !== 0) throw new Error(`FFmpeg exited with code ${exitCode}. The selected codec or filter may not be available in this browser build.`);

    const data = await ffmpeg.readFile(outputName);
    const mime = outputExt === "mkv" ? "video/x-matroska" : outputExt === "mov" ? "video/quicktime" : "video/mp4";
    const blob = new Blob([data], { type: mime });
    if (outputUrl) URL.revokeObjectURL(outputUrl);
    outputUrl = URL.createObjectURL(blob);
    const finalName = `${safeName(sourceFile.name)}_converted.${outputExt}`;
    els.download.href = outputUrl;
    els.download.download = finalName;
    els.completeMeta.textContent = `${fmtBytes(blob.size)} · ${finalName} · processed on this device`;
    els.progressFill.style.width = "100%";
    els.progressPercent.textContent = "100%";
    els.progressTitle.textContent = "Conversion complete";
    els.progressPanel.classList.add("hidden");
    els.complete.classList.remove("hidden");
    els.outputSize.textContent = fmtBytes(blob.size);
    els.ready.textContent = "Your converted video is ready to download.";
    logLine("Your converted file is ready.");
  } catch (error) {
    const message = error?.message || "An unexpected conversion error occurred.";
    els.progressTitle.textContent = cancelRequested ? "Conversion cancelled" : "Conversion stopped";
    logLine(message);
    if (!cancelRequested) showError(message);
  } finally {
    if (progressTimer) window.clearInterval(progressTimer);
    progressTimer = null;
    if (ffmpeg && engineReady) {
      if (inputName) { try { await ffmpeg.deleteFile(inputName); } catch { /* cleanup is best-effort */ } }
      if (outputName) { try { await ffmpeg.deleteFile(outputName); } catch { /* cleanup is best-effort */ } }
    }
    busy = false;
    els.convert.disabled = !selectedFile;
    els.remove.disabled = false;
    els.file.disabled = false;
    els.cancel.disabled = true;
  }
}

els.convert.addEventListener("click", startConversion);
els.cancel.addEventListener("click", async () => {
  if (!busy) return;
  cancelRequested = true;
  els.cancel.disabled = true;
  logLine("Stopping conversion…");
  try { ffmpeg?.terminate(); } catch { /* ignore terminate errors */ }
  ffmpeg = null;
  engineReady = false;
  enginePromise = null;
  els.engineStatus.textContent = "ENGINE STOPPED";
});
els.again.addEventListener("click", () => {
  els.complete.classList.add("hidden");
  els.progressPanel.classList.add("hidden");
  if (outputUrl) { URL.revokeObjectURL(outputUrl); outputUrl = null; }
  els.ready.textContent = selectedFile ? "Choose settings and convert again." : "Select a video to begin.";
});

window.addEventListener("error", (event) => {
  if (event?.message && /module specifier|failed to fetch dynamically imported module/i.test(event.message)) {
    showError("The application bundle did not load correctly. Rebuild and deploy the dist folder from the Vite build.");
  }
});
window.addEventListener("beforeunload", () => {
  if (outputUrl) URL.revokeObjectURL(outputUrl);
  if (probeUrl) URL.revokeObjectURL(probeUrl);
});

// The app is intentionally ready as soon as this bundled module is evaluated.
setPreset("balanced");
