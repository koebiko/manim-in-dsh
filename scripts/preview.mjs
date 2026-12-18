#!/usr/bin/env node
/**
 * 抽帧自审门禁（cs336 studio preview 的 manim-live 版）。
 *
 * 用与聊天卡片完全相同的引擎（manim-live + Pyodide + manim-web）把代码收集成时间轴，
 * 逐帧 seek 出 PNG。模型随后用读图工具逐张审查：重叠/出框/字号/对比度/构图。
 *
 * 用法：
 *   node scripts/preview.mjs scene.py [--out preview-out] [--frames 8]
 *        [--times 1.2,3.4,5.6] [--code "from manim import * ..."]
 *        [--width 1600] [--height 900] [--bg "#000000"]
 *
 * 输出：<out>/frame-XX.png + manifest.json（duration / segments / 帧路径）。
 * segments 含等待段——按拍边界抽帧比均匀抽帧更有审查价值，默认两者混合。
 */
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { existsSync, readdirSync } from "node:fs";
import { join, resolve, dirname, extname } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// ---------- args ----------
const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};
const file = argv.find((a) => !a.startsWith("--") && argv[argv.indexOf(a) - 1]?.startsWith("--") !== true && extname(a) === ".py");
const codeArg = arg("--code", null);
const outDir = resolve(arg("--out", join(ROOT, "preview-out")));
const nFrames = parseInt(arg("--frames", "8"), 10);
const timesArg = arg("--times", null);
const W = parseInt(arg("--width", "1600"), 10);
const H = parseInt(arg("--height", "900"), 10);
const bg = arg("--bg", null);
if (!file && !codeArg) {
  console.error("usage: node scripts/preview.mjs scene.py [--out dir] [--frames N] [--times t1,t2] [--code '...'] [--bg '#000000']");
  process.exit(2);
}
let code = codeArg ?? (await readFile(resolve(file), "utf8"));

// ---------- 资源定位：manim-live 运行时资源（Pyodide / KaTeX） ----------
function findAssets() {
  const env = process.env.MANIM_ASSETS_DIR;
  if (env && existsSync(join(env, "pyodide", "pyodide.js"))) return env;
  const candidates = [
    join(ROOT, "dsh-manim-card", "assets"), // 随插件分发的运行资源（离线可用）
    join(ROOT, "assets"),
  ];
  for (const c of candidates) if (existsSync(join(c, "pyodide", "pyodide.js"))) return c;
  return null; // 回退官方 CDN
}
const assets = findAssets();

// 依赖定位：优先从本仓库解析；失败时从 manim-live / manim-web 的安装位置解析传递依赖（pnpm 非扁平布局）。
function resolvePkg(spec) {
  try {
    return fileURLToPath(import.meta.resolve(spec));
  } catch {}
  for (const from of ["manim-live", "manim-web"]) {
    try {
      return fileURLToPath(import.meta.resolve(spec, import.meta.resolve(from)));
    } catch {}
  }
  throw new Error(`找不到依赖 ${spec}：先在仓库根执行 npm install`);
}
const manimLiveJs = await readFile(resolvePkg("manim-live"), "utf8");
const manimWebDir = dirname(resolvePkg("manim-web"));
const threeDir = dirname(resolvePkg("three"));

// ---------- 静态服务 ----------
const MIME = { ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".zip": "application/zip", ".whl": "application/octet-stream", ".json": "application/json", ".css": "text/css", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".png": "image/png", ".svg": "image/svg+xml" };
const html = `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">{"imports":{"manim-web":"/manim-web/index.js","three":"/three/three.module.js"}}</script>
<style>html,body{margin:0;background:${bg ?? "#000"};}#stage{width:${W}px;height:${H}px;}</style>
</head><body><div id="stage"></div></body></html>`;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const send = (body, type) => { res.writeHead(200, { "content-type": type, "access-control-allow-origin": "*" }); res.end(body); };
  if (url.pathname === "/") return send(html, "text/html");
  if (url.pathname === "/manim-live.js") return send(manimLiveJs, "text/javascript");
  if (url.pathname.startsWith("/manim-web/")) {
    const p = join(manimWebDir, url.pathname.slice("/manim-web/".length));
    if (existsSync(p)) return send(await readFile(p), MIME[extname(p)] ?? "application/octet-stream");
  }
  if (url.pathname.startsWith("/three/")) {
    const p = join(threeDir, url.pathname.slice("/three/".length));
    if (existsSync(p)) return send(await readFile(p), MIME[extname(p)] ?? "application/octet-stream");
  }
  if (assets && (url.pathname.startsWith("/pyodide/") || url.pathname.startsWith("/katex/"))) {
    const p = join(assets, url.pathname.slice(1));
    if (existsSync(p)) return send(await readFile(p), MIME[extname(p)] ?? "application/octet-stream");
  }
  res.writeHead(404); res.end("not found");
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

// ---------- 浏览器 ----------
const { chromium } = require("playwright-core");
function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const home = homedir();
  const candidates = [];
  if (process.platform === "win32") {
    const base = join(process.env.LOCALAPPDATA ?? join(home, "AppData", "Local"), "ms-playwright");
    if (existsSync(base)) {
      for (const d of readdirSync(base).filter((d) => d.startsWith("chromium-")).sort().reverse()) {
        for (const sub of ["chrome-win64/chrome.exe", "chrome-win/chrome.exe"]) candidates.push(join(base, d, sub));
      }
    }
    for (const dir of [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean)) {
      candidates.push(join(dir, "Google", "Chrome", "Application", "chrome.exe"));
    }
  } else if (process.platform === "darwin") {
    candidates.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
  } else {
    candidates.push("/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser");
  }
  return candidates.find((p) => existsSync(p)); // 找不到则用 channel: "chrome"
}
const executablePath = findChrome();
const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : { channel: "chrome" }),
  headless: true,
  args: ["--use-gl=angle", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on("console", (m) => { if (m.type() === "error") console.error("[page]", m.text().slice(0, 300)); });
await page.goto(origin);

// ---------- 实时渲染 + 播放中截帧 ----------
// 关键：活卡片走 surface.run()（实时执行 construct，self.add 按时刻生效）。
// 绝不能用 createPlayback+seek——那条路 self.add 的物体在所有时刻都在、updater 不推进，
// 与活卡片不等价，会误报"块提前出现/网格不出现/帧卡住"。这里用 run() 保证所见即卡片所得。
const pyodideIndexURL = assets ? `${origin}/pyodide` : undefined;
const katexBaseURL = assets ? `${origin}/katex` : undefined;
const CAPTURE_INTERVAL = 0.4; // 秒；实时播放中每 0.4s 截一帧
const result = await page.evaluate(async ({ code, pyodideIndexURL, katexBaseURL, bg, interval }) => {
  const mod = await import("/manim-live.js");
  const renderer = mod.createManimRenderer({ pyodideIndexURL, katexBaseURL });
  const surface = await renderer.createSurface(document.getElementById("stage"), { fast: false });
  const frames = [];
  let t0 = null;
  const snap = () => {
    const src = surface.canvas();
    if (!src) return;
    const out = document.createElement("canvas");
    out.width = src.width; out.height = src.height;
    const ctx = out.getContext("2d");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, 0, 0);
    frames.push({ t: +((performance.now() - t0) / 1000).toFixed(2), dataUrl: out.toDataURL("image/png") });
  };
  // 先跑一遍收集时长（fast 落终态），再实时播一遍截帧。probe 容器须有真实尺寸（挂到 body、隐藏）。
  const probeDiv = document.createElement("div");
  probeDiv.style.cssText = "position:absolute;left:-99999px;top:0;width:1280px;height:720px;";
  document.body.appendChild(probeDiv);
  const probe = await renderer.createSurface(probeDiv, { fast: true });
  const pb = await probe.createPlayback(code);
  const duration = pb.duration(); const segments = pb.segments(); const fps = pb.fps();
  probe.dispose(); probeDiv.remove();
  t0 = performance.now();
  const timer = setInterval(snap, interval * 1000);
  snap();
  await surface.run(code);
  snap(); // 终帧
  clearInterval(timer);
  return { duration, segments, fps, frames };
}, { code, pyodideIndexURL, katexBaseURL, bg: bg ?? "#000000", interval: CAPTURE_INTERVAL });

await mkdir(outDir, { recursive: true });
const frames = [];
for (let i = 0; i < result.frames.length; i++) {
  const f = result.frames[i];
  const name = `frame-${String(i).padStart(2, "0")}-t${f.t.toFixed(2)}.png`;
  await writeFile(join(outDir, name), Buffer.from(f.dataUrl.split(",")[1], "base64"));
  frames.push({ t: f.t, path: join(outDir, name) });
}
const manifest = { source: file ?? "(--code)", duration: result.duration, fps: result.fps, segments: result.segments, capture: "run-realtime", frames };
await writeFile(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify({ out: outDir, duration: result.duration, frames: frames.map((f) => f.path) }, null, 1));
await browser.close();
server.close();
process.exit(0);