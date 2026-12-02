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
  const output = res.stdout.trim() || res.stderr.trim();
  let error = res.error;
  if (!error && res.timedOut) error = `fathom index timed out after ${timeoutMs}ms`;
  if (!error && !res.ok) error = res.stderr.trim() || `fathom index exited with code ${res.code}`;

  return { ok: res.ok, output, error: error ?? null };
}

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
  const debug = (message) => {
    try {
      logger?.debug?.(`[dsh-fathom] ${message}`);
    } catch {
      // logging must never break the hook
    }
  };

  try {
    if (!Array.isArray(filePaths) || filePaths.length === 0) return null;
    if (!repoRoot) {
      debug("no repoRoot resolved, skipping");
      return null;
    }

    if (!hasFathomIndex(repoRoot)) {
      if (!autoIndex) return null;
      const indexed = await runFathomIndex({ repoRoot, fathomBin, signal });
      if (!indexed.ok) debug(`auto index failed: ${indexed.error ?? "unknown error"}`);
      if (!hasFathomIndex(repoRoot)) return null;
    }

    const limited = filePaths.slice(0, Math.max(1, maxFilesPerCall));
    const chunks = [];
    const seen = new Set();

    for (const filePath of limited) {
      if (signal?.aborted) break;
      const res = await runFathomCommand({
        bin: fathomBin,
        args: ["hook", mode, "--repo", repoRoot],
        cwd: repoRoot,
        stdinText: JSON.stringify({ tool_input: { file_path: filePath } }),
        timeoutMs,
        signal,
      });
      if (!res.ok) {
        debug(`${mode} hook failed for ${filePath}: ${res.error ?? res.stderr.trim() ?? `exit ${res.code}`}`);
        continue;
      }
      const text = res.stdout.trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      chunks.push(text);
    }

    if (chunks.length === 0) return null;

    let output = chunks.join("\n\n");
    if (output.length > outputMaxChars) {
      output = `${output.slice(0, outputMaxChars)}\n...(fathom output truncated)`;
    }
    return output;
  } catch (error) {
    debug(`${mode} hook threw: ${error?.message ?? String(error)}`);
    return null;
  }
}
