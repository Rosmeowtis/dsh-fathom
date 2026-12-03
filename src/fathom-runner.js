import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export function resolveRepoRoot(ctx, agent, cfg) {
  const configured = typeof cfg?.repoRoot === "string" ? cfg.repoRoot.trim() : "";
  if (configured) return configured;

  try {
    const resolved = ctx?.get?.("workingDirectory")?.get?.(agent?.session);
    if (typeof resolved === "string" && resolved.trim()) return resolved.trim();
  } catch {
    // fall through to agent-side hints
  }

  const cwd = agent?.session?.header?.cwd;
  if (typeof cwd === "string" && cwd.trim()) return cwd.trim();
  return process.cwd();
}

export function hasFathomIndex(repoRoot) {
  if (!repoRoot || typeof repoRoot !== "string") return false;
  try {
    return fs.existsSync(path.join(repoRoot, ".fathom", "index.db"));
  } catch {
    return false;
  }
}

const GITIGNORE_ENTRY = ".fathom/";

// The index is machine state, not source: keep it out of the repo's history.
// Returns true when the entry had to be added, false when it was already covered.
export function ensureGitignoreEntry(repoRoot, entry = GITIGNORE_ENTRY) {
  const file = path.join(repoRoot, ".gitignore");
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const covered = current.split(/\r?\n/).some((raw) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return false;
    return line.replace(/^\/+/, "").replace(/\/?\*+$/, "").replace(/\/+$/, "") === ".fathom";
  });
  if (covered) return false;

  const separator = current && !current.endsWith("\n") ? "\n" : "";
  fs.writeFileSync(file, `${current}${separator}${entry}\n`);
  return true;
}

export function runFathomCommand({ bin, args, cwd, stdinText, timeoutMs, signal }) {
  return new Promise((resolve) => {
    const result = { ok: false, code: null, stdout: "", stderr: "", timedOut: false, aborted: false, error: null };

    if (signal?.aborted) {
      resolve({ ...result, aborted: true, error: "aborted before start" });
      return;
    }

    let child;
    try {
      child = spawn(bin, args ?? [], {
        cwd,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (error) {
      resolve({ ...result, error: error?.message ?? String(error) });
      return;
    }

    let settled = false;
    let timer = null;

    const onAbort = () => {
      result.aborted = true;
      try {
        child.kill();
      } catch {
        // process already gone
      }
    };

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      try {
        signal?.removeEventListener?.("abort", onAbort);
      } catch {
        // ignore
      }
    };

    const settle = (code, error) => {
      if (settled) return;
      settled = true;
      cleanup();
      result.code = typeof code === "number" ? code : null;
      if (error) result.error = error;
      result.ok = !result.timedOut && !result.aborted && !result.error && result.code === 0;
      resolve(result);
    };

    child.stdout?.setEncoding?.("utf8");
    child.stderr?.setEncoding?.("utf8");
    child.stdout?.on("data", (chunk) => {
      result.stdout += chunk;
    });
    child.stderr?.on("data", (chunk) => {
      result.stderr += chunk;
    });

    child.on("error", (error) => settle(null, error?.message ?? String(error)));
    child.on("close", (code) => settle(code, null));

    child.stdin?.on("error", () => {
      // EPIPE when the child exits early — the close handler reports the outcome.
    });

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        result.timedOut = true;
        try {
          child.kill();
        } catch {
          // process already gone
        }
      }, timeoutMs);
    }

    try {
      signal?.addEventListener?.("abort", onAbort, { once: true });
    } catch {
      // ignore
    }

    try {
      child.stdin?.end(typeof stdinText === "string" ? stdinText : undefined);
    } catch {
      // ignore
    }
  });
}

export async function runFathomIndex({ repoRoot, fathomBin = "fathom", force = false, timeoutMs = 30000, signal }) {
  if (!repoRoot) return { ok: false, output: "", error: "repoRoot is required" };

  const args = ["index", repoRoot];
  if (force) args.push("--force");

  const res = await runFathomCommand({ bin: fathomBin, args, cwd: repoRoot, timeoutMs, signal });
  let output = res.stdout.trim() || res.stderr.trim();
  let error = res.error;
  if (!error && res.timedOut) error = `fathom index timed out after ${timeoutMs}ms`;
  if (!error && !res.ok) error = res.stderr.trim() || `fathom index exited with code ${res.code}`;

  if (res.ok) {
    try {
      if (ensureGitignoreEntry(repoRoot)) output = `${output}\n${GITIGNORE_ENTRY} added to .gitignore`.trim();
    } catch {
      // a read-only .gitignore never invalidates a finished index
    }
  }

  return { ok: res.ok, output, error: error ?? null };
}

function failureReason(res, timeoutMs) {
  if (res.timedOut) return `timeout after ${timeoutMs}ms`;
  if (res.aborted) return "aborted";
  if (res.error) return res.error;
  return `fathom exited ${res.code ?? "unknown"}`;
}

// Never throws: every run reports an outcome, so a caller can tell "nothing to
// say about this file" from "the hook could not run" without guessing.
export async function runFathomHook({
  mode,
  repoRoot,
  filePaths,
  fathomBin = "fathom",
  timeoutMs = 3000,
  autoIndex = false,
  maxFilesPerCall = 8,
  outputMaxChars = 4000,
  signal,
  logger,
}) {
  const started = Date.now();
  const done = (outcome, text = null, error = null) => ({
    text,
    outcome,
    error,
    ms: Date.now() - started,
  });
  const debug = (message) => {
    try {
      logger?.debug?.(`[dsh-fathom] ${message}`);
    } catch {
      // logging must never break the hook
    }
  };

  try {
    if (!Array.isArray(filePaths) || filePaths.length === 0) return done("no-files");
    if (!repoRoot) {
      debug("no repoRoot resolved, skipping");
      return done("no-repo", null, "no repository root");
    }

    if (!hasFathomIndex(repoRoot)) {
      if (!autoIndex) return done("no-index", null, "index missing (.fathom/index.db)");
      const indexed = await runFathomIndex({ repoRoot, fathomBin, signal });
      if (!indexed.ok) debug(`auto index failed: ${indexed.error ?? "unknown error"}`);
      if (!hasFathomIndex(repoRoot)) {
        return done("no-index", null, `index missing after rebuild: ${indexed.error ?? "unknown error"}`);
      }
    }

    const limited = filePaths.slice(0, Math.max(1, maxFilesPerCall));
    const chunks = [];
    const seen = new Set();
    let failure = null;

    for (const filePath of limited) {
      if (signal?.aborted) return done("aborted", null, "aborted");
      const res = await runFathomCommand({
        bin: fathomBin,
        args: ["hook", mode, "--repo", repoRoot],
        cwd: repoRoot,
        stdinText: JSON.stringify({ tool_input: { file_path: filePath } }),
        timeoutMs,
        signal,
      });
      if (!res.ok) {
        failure = failure ?? failureReason(res, timeoutMs);
        debug(`${mode} hook failed for ${filePath}: ${failure}`);
        continue;
      }
      const text = res.stdout.trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      chunks.push(text);
    }

    if (chunks.length === 0) return done(failure ? "failed" : "empty", null, failure);

    let output = chunks.join("\n\n");
    if (output.length > outputMaxChars) {
      output = `${output.slice(0, outputMaxChars)}\n...(fathom output truncated)`;
    }
    return done("ok", output);
  } catch (error) {
    debug(`${mode} hook threw: ${error?.message ?? String(error)}`);
    return done("failed", null, error?.message ?? String(error));
  }
}
