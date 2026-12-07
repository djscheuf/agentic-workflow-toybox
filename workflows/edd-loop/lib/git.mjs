import { execFileSync } from "node:child_process";
import { posix } from "node:path";

const clean = (path) => posix.normalize(path).replace(/\/+$/, "");

// True when `file` is exactly a scope entry or lives under it. Paths are normalized first, so
// "skill/../other/x" cannot pass as in-scope; absolute paths and paths escaping the repo never match.
export const inScope = (file, scope) => {
  const f = clean(file);
  if (posix.isAbsolute(f) || f === ".." || f.startsWith("../")) return false;
  return scope.some((entry) => { const base = clean(entry); return f === base || f.startsWith(`${base}/`); });
};

// Commit only `files` (pathspec-limited, so unrelated staged/dirty work is untouched). Returns the commit sha.
// --literal-pathspecs stops git from treating "*", "?" or ":(magic)" in file names as patterns.
export function commitFiles(root, files, message) {
  const git = (...args) => execFileSync("git", ["--literal-pathspecs", ...args], { cwd: root, encoding: "utf8" }).trim();
  git("add", "--", ...files);
  git("commit", "-m", message, "--", ...files);
  return git("rev-parse", "HEAD");
}
