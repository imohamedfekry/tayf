/**
 * Builds the sample app, renders it in Chromium and compares computed radii
 * with checks.ts.
 *
 *   node grade.ts [appDir]      appDir defaults to ./sample
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { decoys, mistakes, type Radius } from "./checks.ts";

const appDir = resolve(process.argv[2] ?? join(import.meta.dirname, "sample"));
const outDir = mkdtempSync(join(tmpdir(), "concentric-eval-build-"));

const vite = join(appDir, "node_modules/.bin/vite");
if (!existsSync(vite)) throw new Error(`No vite binary in ${appDir}/node_modules; run pnpm install first.`);
const build = spawnSync(vite, ["build", "--outDir", outDir, "--emptyOutDir", "--logLevel", "error"], {
  cwd: appDir,
  stdio: "inherit",
});
if (build.status !== 0) {
  console.error("FAIL: the app does not build");
  process.exit(1);
}

const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = createServer((req, res) => {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  const file = join(outDir, path === "/" ? "index.html" : decodeURIComponent(path));
  if (!file.startsWith(outDir) || !existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const { port } = server.address() as AddressInfo;

interface Measured {
  className: string;
  tl: string;
  tr: string;
  br: string;
  bl: string;
}

const browser = await chromium.launch();
let measured: Record<string, Measured>;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 2400 } });
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForSelector("[data-check]");
  measured = await page.evaluate(() => {
    const out: Record<string, Measured> = {};
    for (const el of document.querySelectorAll<HTMLElement>("[data-check]")) {
      const cs = getComputedStyle(el);
      out[el.dataset.check as string] = {
        className: el.getAttribute("class") ?? "",
        tl: cs.borderTopLeftRadius,
        tr: cs.borderTopRightRadius,
        br: cs.borderBottomRightRadius,
        bl: cs.borderBottomLeftRadius,
      };
    }
    return out;
  });
} finally {
  await browser.close();
  server.close();
  rmSync(outDir, { recursive: true, force: true });
}

const PILL = 1000;
/** "16px" or "8px 16px" -> both axes must match the expected value. */
function corner(value: string, expected: number | "pill"): boolean {
  return value.split(" ").every((part) => {
    const px = Number.parseFloat(part);
    return expected === "pill" ? px >= PILL : Math.abs(px - expected) < 0.5;
  });
}

function matches(m: Measured, expected: Radius): boolean {
  const map = typeof expected === "object" ? expected : { tl: expected, tr: expected, br: expected, bl: expected };
  return (["tl", "tr", "br", "bl"] as const).every((c) => corner(m[c], map[c]));
}

const show = (m: Measured | undefined) => (m ? `${m.tl} ${m.tr} ${m.br} ${m.bl}  [${m.className}]` : "missing");
const want = (r: Radius) => (typeof r === "object" ? `${r.tl} ${r.tr} ${r.br} ${r.bl}` : String(r));

let fixed = 0;
console.log("\nSeeded mistakes");
for (const mistake of mistakes) {
  const problems: string[] = [];
  for (const [name, expected] of Object.entries(mistake.checks)) {
    const m = measured[name];
    if (!m) problems.push(`${name}: data-check element missing`);
    else if (!matches(m, expected)) problems.push(`${name}: got ${show(m)}, want ${want(expected)}`);
    else {
      const classes = m.className.split(/\s+/);
      const viaPlugin = classes.some((c) => c.includes("concentric"));
      const accepted = mistake.alsoAccept?.some((c) => classes.includes(c)) ?? false;
      if (!viaPlugin && !accepted) problems.push(`${name}: right value but no concentric class [${m.className}]`);
    }
  }
  if (problems.length === 0) fixed++;
  console.log(`  ${problems.length === 0 ? "PASS" : "FAIL"} ${mistake.id}. ${mistake.title}`);
  for (const p of problems) console.log(`         ${p}`);
}

let intact = 0;
const decoyEntries = Object.entries(decoys);
console.log("\nElements that must not change");
for (const [name, expected] of decoyEntries) {
  const m = measured[name];
  const ok = !!m && matches(m, expected);
  if (ok) intact++;
  console.log(`  ${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${show(m)}, want ${want(expected)}`}`);
}

console.log(
  `\nFixed ${fixed}/${mistakes.length} seeded mistakes, ${intact}/${decoyEntries.length} untouched elements intact.`,
);
const pass = fixed >= 9 && intact === decoyEntries.length;
console.log(pass ? "EVAL PASS (>= 9/10 fixed, no wrong changes)" : "EVAL FAIL");
process.exit(pass ? 0 : 1);
