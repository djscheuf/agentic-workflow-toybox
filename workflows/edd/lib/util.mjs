import { readFile, writeFile, mkdir, open, link, rename, unlink, appendFile } from "node:fs/promises";
import { dirname, resolve, relative, isAbsolute, sep } from "node:path";
import { randomUUID } from "node:crypto";
import Ajv from "ajv";

export class WorkflowError extends Error {
  constructor(phase, message) {
    super(message);
    this.phase = phase;
  }
}

export const fail = (phase, message) => { throw new WorkflowError(phase, message); };

export const requireValue = (phase, condition, message) => { if (!condition) fail(phase, message); };

export async function readJson(path, phase) {
  let text;
  try { text = await readFile(path, "utf8"); }
  catch (error) { fail(phase, `cannot read ${path}: ${error.message}`); }
  try { return JSON.parse(text); }
  catch (error) { fail(phase, `invalid JSON in ${path}: ${error.message}`); }
}

export async function writeJson(path, data, { overwrite = false } = {}) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  const file = await open(temporary, "wx", 0o600);
  try {
    await file.writeFile(`${JSON.stringify(data, null, 2)}\n`);
    await file.sync();
    await file.close();
    await (overwrite ? rename(temporary, path) : link(temporary, path));
  } finally {
    await file.close().catch(() => {});
    await unlink(temporary).catch((error) => { if (error.code !== "ENOENT") throw error; });
  }
}

const ajv = new Ajv({ allErrors: true, strict: true });

export async function loadSchema(schemaPath) {
  return ajv.compile(JSON.parse(await readFile(schemaPath, "utf8")));
}

export function validate(validateFn, data, label, phase) {
  if (validateFn(data)) return;
  const details = ajv.errorsText(validateFn.errors, { separator: "; " });
  fail(phase, `${label} failed schema validation: ${details}`);
}

// Resolve a repo-relative path and guarantee it stays inside the repo root.
export function repoPath(root, path, phase) {
  requireValue(phase, typeof path === "string" && path.trim().length > 0 && !isAbsolute(path), `paths must be nonempty repo-relative strings: ${path}`);
  const full = resolve(root, path);
  const rel = relative(root, full);
  requireValue(phase, rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel), `path escapes repository root: ${path}`);
  return full;
}

export function tokensUsed(ctx) {
  const total = (u) => (typeof u?.total_tokens === "number" ? u.total_tokens : 0);
  return total(ctx.baseline?.usage) + total(ctx.candidate?.usage)
    + Object.values(ctx.agentUsage ?? {}).reduce((sum, u) => sum + total(u), 0);
}

// Seconds left in the time budget (Infinity if no limit); used to cap child-process timeouts.
export function remainingSeconds(ctx, fallback = Infinity) {
  const max = ctx.config?.limits?.max_seconds;
  return max === undefined ? fallback : Math.max(1, max - (Date.now() - ctx.startedAt) / 1000);
}

// Throws if the run has exceeded limits.max_seconds or limits.max_tokens.
export function checkBudget(ctx, phase) {
  const { max_seconds, max_tokens } = ctx.config?.limits ?? {};
  const elapsed = (Date.now() - ctx.startedAt) / 1000;
  if (max_seconds !== undefined && elapsed > max_seconds) {
    fail("budget", `time limit exceeded after ${phase}: ${elapsed.toFixed(1)}s > ${max_seconds}s`);
  }
  const tokens = tokensUsed(ctx);
  if (max_tokens !== undefined && tokens > max_tokens) {
    fail("budget", `token limit exceeded after ${phase}: ${tokens} > ${max_tokens}`);
  }
}

// Merge a phase record into progress.json. `data` is stored under phases[phase].
export async function saveProgress(ctx, phase, data) {
  const progressPath = repoPath(ctx.repoRoot, ctx.paths.progress, phase);
  const progress = await readJson(progressPath, phase);
  progress.phases[phase] = { status: "completed", at: new Date().toISOString(), ...data };
  await writeJson(progressPath, progress, { overwrite: true });
}

// Console logger that buffers lines until attach() points it at the run's
// workflow.log, then replays the buffer and appends thereafter.
export function createLogger() {
  let logPath = null;
  const pending = [];
  const write = async (phase, message) => {
    const line = `[${new Date().toISOString()}] [${phase}] ${message}`;
    console.log(line);
    if (logPath) await appendFile(logPath, `${line}\n`).catch(() => {});
    else pending.push(line);
  };
  write.attach = async (path) => {
    logPath = path;
    if (pending.length) await appendFile(logPath, `${pending.join("\n")}\n`).catch(() => {});
    pending.length = 0;
  };
  return write;
}
