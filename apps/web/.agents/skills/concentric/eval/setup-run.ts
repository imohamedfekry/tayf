/**
 * Creates an isolated copy of the sample app and the skill for one eval run,
 * so the agent under test cannot read the answer key in checks.ts.
 *
 *   node setup-run.ts <runDir>
 *
 * Result: <runDir>/app (the app, node_modules symlinked to sample/) and
 * <runDir>/skill (SKILL.md + references/).
 */
import { cpSync, existsSync, mkdirSync, symlinkSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const target = process.argv[2];
if (!target) throw new Error("usage: node setup-run.ts <runDir>");
const runDir = resolve(target);
if (existsSync(runDir)) throw new Error(`${runDir} already exists; pick a new directory`);

const sample = join(import.meta.dirname, "sample");
const skill = resolve(import.meta.dirname, "..");
if (!existsSync(join(sample, "node_modules"))) throw new Error("run pnpm install in the repository first");

mkdirSync(runDir, { recursive: true });
cpSync(sample, join(runDir, "app"), {
  recursive: true,
  filter: (src) => !["node_modules", "dist"].includes(basename(src)),
});
symlinkSync(join(sample, "node_modules"), join(runDir, "app/node_modules"), "dir");
mkdirSync(join(runDir, "skill"));
cpSync(join(skill, "SKILL.md"), join(runDir, "skill/SKILL.md"));
cpSync(join(skill, "references"), join(runDir, "skill/references"), { recursive: true });

console.log(`app:   ${join(runDir, "app")}`);
console.log(`skill: ${join(runDir, "skill/SKILL.md")}`);
console.log(`grade: node ${join(import.meta.dirname, "grade.ts")} ${join(runDir, "app")}`);
