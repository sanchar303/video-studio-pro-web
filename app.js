import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";

const $ = (id) => document.getElementById(id);
const els = {
  file: $("fileInput"), drop: $("dropzone"), fileCard: $("fileCard"), fileName: $("fileName"),
  fileMeta: $("fileMeta"), remove: $("removeFile"), codec: $("codec"), engine: $("engine"),
  resolution: $("resolution"), fps: $("fps"), quality: $("quality"), container: $("container"),
  audio: $("audio"), color: $("color"), convert: $("convertBtn"), ready: $("readyText"),
  engineStatus: $("engineStatus"), progressPanel: $("progressPanel"), progressTitle: $("progressTitle"),
  progressPercent: $("progressPercent"), progressFill: $("progressFill"), elapsed: $("elapsed"),
  remaining: $("remaining"), outputSize: $("outputSize"), log: $("logLine"), cancel: $("cancelBtn"),
  complete: $("completePanel"), completeMeta: $("completeMeta"), download: $("downloadLink"),
  again: $("convertAgain"), presetLabel: $("presetLabel"), threads: $("threadCount"),
  threadDetail: $("threadDetail")
};

let selectedFile = null;
let ffmpeg = null;
let engineReady = false;
let busy = false;
let cancelRequested = false;
let outputUrl = null;
let startedAt = 0;
let lastProgress = 0;
let progressTimer = null;
let logBuffer = "";

const logicalThreads = Math.max(1, navigator.hardwareConcurrency || 2);
els.threads.textContent = String(logicalThreads);
els.threadDetail.textContent = `${logicalThreads} logical processor${logicalThreads === 1 ? "" : "s"} reported by browser`;

const presets = {
  balanced: { codec: "h264", resolution: "original", fps: "original", quality: "balanced", container: "mp4", audio: "copy", color: "preserve", label: "BALANCED PRESET" },
  "1080": { codec: "h264", resolution: "1080", fps: "original", quality: "high", container: "mp4", audio: "copy", color: "preserve", label: "FULL HD PRESET" },
  "4k": { codec: "h265", resolution: "2160", fps: "original", quality: "balanced", container: "mp4", audio: "copy", color: "preserve", label: "ULTRA HD PRESET" },
  smooth60: { codec: "h264", resolution: "original", fps: "60", quality: "fast", container: "mp4", audio: "copy", color: "preserve", label: "60 FPS PRESET" },
  smooth120: { codec: "h264", resolution: "original", fps: "120", quality: "fast", container: "mp4", audio: "copy", color: "preserve", label: "120 FPS PRESET" },
  vertical: { codec: "h264", resolution: "vertical", fps: "original", quality: "balanced", container: "mp4", audio: "aac", color: "preserve", label: "VERTICAL PRESET" },
  playback: { codec: "h264", resolution: "original", fps: "original", quality: "balanced", container: "mp4", audio: "aac", color: "sdr", label: "PLAYBACK PRESET" },
  custom: { label: "CUSTOM SETTINGS" }
};

function setPreset(name) {
  document.querySelectorAll(".preset").forEach(b => b.classList.toggle("active", b.dataset.preset === name));
  const p = presets[name];
  if (name !== "custom") {
    for (const key of ["codec", "resolution", "fps", "quality", "container", "audio", "color"]) els[key].value = p[key];
  }
  els.presetLabel.textContent = p.label;
}
document.querySelectorAll(".preset").forEach(b => b.addEventListener("click", () => setPreset(b.dataset.preset)));
["codec","resolution","fps","quality","container","audio","color"].forEach(id => $(id).addEventListener("change", () => setPreset("custom")));

function fmtBytes(bytes) {
  if (!Number.isFinite(bytes)) return "—";
  const units = ["B","KB","MB","GB"]; let n = bytes, i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i ? 1 : 0)} ${units[i]}`;
}
function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "—";
  const s = Math.floor(sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(r).padStart(2,"0")}` : `${String(m).padStart(2,"0")}:${String(r).padStart(2,"0")}`;
}
function safeName(name) { return name.replace(/\.[^.]+$/, "").replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").slice(0, 100) || "video"; }
function selectFile(file) {
  if (!file) return;
  if (!file.type.startsWith("video/") && !/\.(mp4|mkv|mov|avi|webm|m4v|ts)$/i.test(file.name)) {
    alert("Please select a supported video file."); return;
  }
  selectedFile = file;
  els.fileName.textContent = file.name;
  els.fileMeta.textContent = `${fmtBytes(file.size)} · ${file.type || "video file"}`;
  els.fileCard.classList.remove("hidden");
  els.drop.classList.add("hidden");
  els.convert.disabled = false;
  els.ready.textContent = file.size > 500 * 1024 ** 2
    ? "Large file selected. Browser memory limits may affect conversion."
    : "Your file stays on this device.";
  els.complete.classList.add("hidden");
  if (outputUrl) { URL.revokeObjectURL(outputUrl); outputUrl = null; }
}
els.file.addEventListener("change", e => selectFile(e.target.files?.[0]));
els.remove.addEventListener("click", () => {
  selectedFile = null; els.file.value = ""; els.fileCard.classList.add("hidden"); els.drop.classList.remove("hidden");
  els.convert.disabled = true; els.ready.textContent = "Select a video to begin.";
});
["dragenter","dragover"].forEach(ev => els.drop.addEventListener(ev, e => { e.preventDefault(); els.drop.classList.add("dragover"); }));
["dragleave","drop"].forEach(ev => els.drop.addEventListener(ev, e => { e.preventDefault(); els.drop.classList.remove("dragover"); }));
els.drop.addEventListener("drop", e => selectFile(e.dataTransfer.files?.[0]));

function logLine(message) { els.log.textContent = message.slice(0, 180); }
async function loadEngine() {
  if (engineReady) return;
  els.engineStatus.textContent = "LOADING LOCAL CONVERSION ENGINE";
  logLine("Loading multi-threaded FFmpeg WebAssembly…");
  ffmpeg = new FFmpeg();
  ffmpeg.on("log", ({ message }) => {
    if (message) {
      logBuffer = (logBuffer + " " + message).slice(-1200);
      const match = message.match(/time=(\d{2}:\d{2}:\d{2}(?:\.\d+)?)/);
      if (match) updateFromTime(match[1]);
    }
  });
  ffmpeg.on("progress", ({ progress, time }) => {
    if (Number.isFinite(progress) && progress >= 0) setProgress(Math.min(0.995, progress));
    if (time) updateFromTime(typeof time === "number" ? time : String(time));
  });
  const base = new URL("/ffmpeg/", location.href);
  const mtJs = new URL("ffmpeg-core-mt.js", base).href;
  const mtWasm = new URL("ffmpeg-core-mt.wasm", base).href;
  const mtWorker = new URL("ffmpeg-core-mt.worker.js", base).href;
  const singleJs = new URL("ffmpeg-core.js", base).href;
  const singleWasm = new URL("ffmpeg-core.wasm", base).href;
  const isolated = self.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined";
  try {
    if (isolated) {
      await ffmpeg.load({
        coreURL: await toBlobURL(mtJs, "text/javascript"),
        wasmURL: await toBlobURL(mtWasm, "application/wasm"),
        workerURL: await toBlobURL(mtWorker, "text/javascript")
      });
      els.threadDetail.textContent = `${logicalThreads} logical processors · multi-thread WebAssembly enabled`;
      logLine(`Multi-thread engine ready · up to ${logicalThreads} logical processors`);
    } else {
      await ffmpeg.load({
        coreURL: await toBlobURL(singleJs, "text/javascript"),
        wasmURL: await toBlobURL(singleWasm, "application/wasm")
      });
      els.threadDetail.textContent = `${logicalThreads} reported · single-thread fallback (site isolation headers unavailable)`;
      logLine("Single-thread engine ready. Multi-threading needs Cloudflare isolation headers.");
    }
    engineReady = true;
    els.engineStatus.textContent = isolated ? "MULTI-THREAD ENGINE READY" : "BROWSER ENGINE READY";
  } catch (err) {
    els.engineStatus.textContent = "ENGINE LOAD FAILED";
    throw new Error(`Could not load FFmpeg WebAssembly: ${err.message}`);
  }
}

function parseClock(clock) {
  const p = clock.split(":").map(Number);
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : NaN;
}
function updateFromTime(time) {
  if (!selectedFile || !Number.isFinite(selectedFile.duration)) return;
  const value = typeof time === "number" ? time : parseClock(String(time));
  if (selectedFile.duration > 0 && Number.isFinite(value)) setProgress(Math.min(.995, value / selectedFile.duration));
}
function setProgress(p) {
  lastProgress = Math.max(lastProgress, p);
  const pct = Math.round(lastProgress * 100);
  els.progressPercent.textContent = `${pct}%`;
  els.progressFill.style.width = `${pct}%`;
  const elapsed = (Date.now() - startedAt) / 1000;
  els.elapsed.textContent = fmtTime(elapsed);
  els.remaining.textContent = lastProgress > .01 ? fmtTime(elapsed * (1 - lastProgress) / lastProgress) : "Calculating";
}

function buildArgs(inputName, outputName) {
  const args = ["-hide_banner", "-y", "-i", inputName, "-map", "0:v:0", "-map", "0:a?"];
  const threads = String(logicalThreads);
  args.push("-threads", threads, "-filter_threads", threads, "-filter_complex_threads", threads);
  const filters = [];
  const res = els.resolution.value;
  if (res === "720") filters.push("scale=-2:720");
  if (res === "1080") filters.push("scale=-2:1080");
  if (res === "1440") filters.push("scale=-2:1440");
  if (res === "2160") filters.push("scale=-2:2160");
  if (res === "vertical") filters.push("scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2");
  if (els.fps.value !== "original") filters.push(`fps=${els.fps.value}`);
  if (els.color.value === "sdr") filters.push("format=yuv420p");
  if (filters.length) args.push("-vf", filters.join(","));

  const codec = els.codec.value;
  const quality = els.quality.value;
  if (codec === "h264") {
    const preset = quality === "fast" ? "ultrafast" : quality === "small" ? "slow" : "veryfast";
    const crf = quality === "high" ? "18" : quality === "small" ? "22" : "20";
    args.push("-c:v", "libx264", "-preset", preset, "-crf", crf, "-pix_fmt", "yuv420p");
  } else {
    const preset = quality === "fast" ? "ultrafast" : quality === "small" ? "slow" : "veryfast";
    const crf = quality === "high" ? "20" : quality === "small" ? "26" : "23";
    args.push("-c:v", "libx265", "-preset", preset, "-crf", crf);
    if (codec === "h26510" || els.color.value === "10bit") args.push("-pix_fmt", "yuv420p10le");
    else args.push("-pix_fmt", "yuv420p");
    args.push("-x265-params", `pools=${threads}`);
  }
  if (els.audio.value === "none") args.push("-an");
  else if (els.audio.value === "aac") args.push("-c:a", "aac", "-b:a", "192k");
  else args.push("-c:a", "copy");
  if (els.container.value === "mp4") args.push("-movflags", "+faststart");
  args.push("-map_metadata", "0", "-max_muxing_queue_size", "1024", outputName);
  return args;
}

async function startConversion() {
  if (!selectedFile || busy) return;
  busy = true; cancelRequested = false; lastProgress = 0; logBuffer = "";
  els.convert.disabled = true; els.complete.classList.add("hidden");
  els.progressPanel.classList.remove("hidden");
  els.progressTitle.textContent = "Preparing your video";
  els.progressPercent.textContent = "0%"; els.progressFill.style.width = "0%";
  els.outputSize.textContent = "—"; els.elapsed.textContent = "00:00"; els.remaining.textContent = "Calculating";
  els.cancel.disabled = false; els.cancel.textContent = "Cancel conversion";
  startedAt = Date.now();
  progressTimer = setInterval(() => {
    els.elapsed.textContent = fmtTime((Date.now() - startedAt) / 1000);
  }, 500);
  try {
    await loadEngine();
    if (cancelRequested) throw new Error("Conversion cancelled.");
    els.progressTitle.textContent = "Converting your video";
    logLine("Reading source file into local browser memory…");
    const inputExt = (selectedFile.name.match(/\.([^.]+)$/)?.[1] || "mp4").toLowerCase().replace(/[^a-z0-9]/g,"") || "mp4";
    const inputName = `source.${inputExt}`;
    const outputExt = els.container.value;
    const outputName = `converted.${outputExt}`;
    await ffmpeg.writeFile(inputName, await fetchFile(selectedFile));
    if (cancelRequested) throw new Error("Conversion cancelled.");
    const args = buildArgs(inputName, outputName);
    logLine(`Encoding with ${logicalThreads} browser-reported logical processor(s)…`);
    const exitCode = await ffmpeg.exec(args);
    if (cancelRequested) throw new Error("Conversion cancelled.");
    if (exitCode !== 0) throw new Error(`FFmpeg exited with code ${exitCode}. Check codec support or browser memory.`);
    const data = await ffmpeg.readFile(outputName);
    const blob = new Blob([data], { type: outputExt === "mkv" ? "video/x-matroska" : outputExt === "mov" ? "video/quicktime" : "video/mp4" });
    if (outputUrl) URL.revokeObjectURL(outputUrl);
    outputUrl = URL.createObjectURL(blob);
    const finalName = `${safeName(selectedFile.name)}_converted.${outputExt}`;
    els.download.href = outputUrl; els.download.download = finalName;
    els.completeMeta.textContent = `${fmtBytes(blob.size)} · ${finalName} · processed on this device`;
    els.progressFill.style.width = "100%"; els.progressPercent.textContent = "100%";
    els.progressTitle.textContent = "Conversion complete";
    els.progressPanel.classList.add("hidden"); els.complete.classList.remove("hidden");
    els.outputSize.textContent = fmtBytes(blob.size);
    logLine("Your converted file is ready.");
  } catch (err) {
    els.progressTitle.textContent = cancelRequested ? "Conversion cancelled" : "Conversion stopped";
    logLine(err.message || "An unexpected error occurred.");
    if (!cancelRequested) alert(err.message || "Conversion failed.");
  } finally {
    clearInterval(progressTimer); progressTimer = null;
    busy = false; els.convert.disabled = !selectedFile;
    els.cancel.disabled = true;
  }
}
els.convert.addEventListener("click", startConversion);
els.cancel.addEventListener("click", async () => {
  if (!busy) return;
  cancelRequested = true; els.cancel.disabled = true; logLine("Stopping conversion…");
  try { await ffmpeg?.terminate(); } catch {}
  ffmpeg = null; engineReady = false;
  els.engineStatus.textContent = "ENGINE STOPPED";
});
els.again.addEventListener("click", () => {
  els.complete.classList.add("hidden");
  els.progressPanel.classList.add("hidden");
  if (outputUrl) { URL.revokeObjectURL(outputUrl); outputUrl = null; }
  els.ready.textContent = "Choose settings and convert again.";
});
window.addEventListener("beforeunload", () => { if (outputUrl) URL.revokeObjectURL(outputUrl); });
