import { execFileSync } from "node:child_process";

// True when `file` is exactly a scope entry or lives under it (prefix entries end in "/" or name a file/dir).
export const inScope = (file, scope) =>
  scope.some((entry) => { const base = entry.replace(/\/+$/, ""); return file === base || file.startsWith(`${base}/`); });

// Commit only `files` (pathspec-limited, so unrelated staged/dirty work is untouched). Returns the commit sha.
export function commitFiles(root, files, message) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("add", "--", ...files);
  git("commit", "-m", message, "--", ...files);
  return git("rev-parse", "HEAD");
}
