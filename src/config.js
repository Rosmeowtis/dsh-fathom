import { createRequire } from "node:module";

export const PLUGIN_ID = "dsh-fathom";

export const DEFAULTS = {
  enabled: true,
  preEdit: true,
  postEdit: true,
  fathomBin: "fathom",
  repoRoot: "",
  timeoutMs: 3000,
  autoIndex: false,
  runOnFailedEdit: false,
  maxFilesPerCall: 8,
  outputMaxChars: 4000,
};

const RANGES = {
  timeoutMs: [200, 30000],
  maxFilesPerCall: [1, 32],
  outputMaxChars: [500, 20000],
};

// Minimal chainable stand-in so `node --test` runs without node_modules.
function stubField() {
  let proxy;
  const node = {
    _default: undefined,
    default(v) {
      node._default = v;
      return proxy;
    },
    volatile() {
      return proxy;
    },
  };
  proxy = new Proxy(node, {
    get(target, key) {
      if (typeof key === "symbol") return undefined;
      if (key in target) return target[key];
      return () => proxy;
    },
  });
  return proxy;
}

function stubSchemastery() {
  const field = stubField;
  return {
    boolean: () => field(),
    number: () => field(),
    string: () => field(),
    object(fields) {
      const schema = (value = {}) => {
        const defaults = {};
        for (const [key, f] of Object.entries(fields)) defaults[key] = f._default;
        return { ...defaults, ...value };
      };
      schema.fields = fields;
      return schema;
    },
  };
}

let z;
try {
  const req = createRequire(import.meta.url);
  const searchPaths = [process.env.DSH_INSTALL_DIR, process.env.DSH_PROFILE_DIR].filter(Boolean);
  const resolved =
    searchPaths.length > 0
      ? req.resolve("@deepseek-ai/schemastery", { paths: searchPaths })
      : req.resolve("@deepseek-ai/schemastery");
  const mod = req(resolved);
  z = mod?.default ?? mod;
  if (typeof z?.object !== "function") throw new Error("unexpected schemastery export shape");
} catch {
  z = stubSchemastery();
}

export const Config = z.object({
  enabled: z.boolean().default(DEFAULTS.enabled).volatile(),
  preEdit: z.boolean().default(DEFAULTS.preEdit).volatile(),
  postEdit: z.boolean().default(DEFAULTS.postEdit).volatile(),
  fathomBin: z.string().default(DEFAULTS.fathomBin).volatile(),
  repoRoot: z.string().default(DEFAULTS.repoRoot).volatile(),
  timeoutMs: z.number().min(200).max(30000).default(DEFAULTS.timeoutMs).volatile(),
  autoIndex: z.boolean().default(DEFAULTS.autoIndex).volatile(),
  runOnFailedEdit: z.boolean().default(DEFAULTS.runOnFailedEdit).volatile(),
  maxFilesPerCall: z.number().min(1).max(32).default(DEFAULTS.maxFilesPerCall).volatile(),
  outputMaxChars: z.number().min(500).max(20000).default(DEFAULTS.outputMaxChars).volatile(),
});

export function unwrapVolatile(value) {
  return value && typeof value === "object" && typeof value.get === "function" ? value.get() : value;
}

function pickBoolean(value, fallback) {
  const resolved = unwrapVolatile(value);
  return typeof resolved === "boolean" ? resolved : fallback;
}

function pickString(value, fallback) {
  const resolved = unwrapVolatile(value);
  return typeof resolved === "string" ? resolved : fallback;
}

function pickNumber(value, field) {
  const resolved = unwrapVolatile(value);
  const [min, max] = RANGES[field];
  if (typeof resolved !== "number" || !Number.isFinite(resolved)) return DEFAULTS[field];
  return Math.min(max, Math.max(min, resolved));
}

export function resolveConfig(rawConfig) {
  const raw = unwrapVolatile(rawConfig);
  const source = raw && typeof raw === "object" ? raw : {};
  return {
    enabled: pickBoolean(source.enabled, DEFAULTS.enabled),
    preEdit: pickBoolean(source.preEdit, DEFAULTS.preEdit),
    postEdit: pickBoolean(source.postEdit, DEFAULTS.postEdit),
    fathomBin: pickString(source.fathomBin, DEFAULTS.fathomBin),
    repoRoot: pickString(source.repoRoot, DEFAULTS.repoRoot),
    timeoutMs: pickNumber(source.timeoutMs, "timeoutMs"),
    autoIndex: pickBoolean(source.autoIndex, DEFAULTS.autoIndex),
    runOnFailedEdit: pickBoolean(source.runOnFailedEdit, DEFAULTS.runOnFailedEdit),
    maxFilesPerCall: pickNumber(source.maxFilesPerCall, "maxFilesPerCall"),
    outputMaxChars: pickNumber(source.outputMaxChars, "outputMaxChars"),
  };
}

export class HookStateManager {
  constructor() {
    this.sessionOverrides = new Map();
  }

  isEnabled(sessionKey, rawConfig) {
    if (this.sessionOverrides.has(sessionKey)) {
      const override = this.sessionOverrides.get(sessionKey);
      if (typeof override === "boolean") return override;
    }
    return resolveConfig(rawConfig).enabled;
  }

  setSessionEnabled(sessionKey, enabled) {
    if (enabled === null || enabled === undefined) {
      this.sessionOverrides.delete(sessionKey);
      return;
    }
    this.sessionOverrides.set(sessionKey, Boolean(enabled));
  }

  clearSession(sessionKey) {
    this.sessionOverrides.delete(sessionKey);
  }

  getStatus(sessionKey, rawConfig) {
    const globalConfig = resolveConfig(rawConfig);
    const override = this.sessionOverrides.get(sessionKey);
    const sessionOverride = typeof override === "boolean" ? override : null;
    return {
      effectiveEnabled: sessionOverride ?? globalConfig.enabled,
      sessionOverride,
      globalConfig,
    };
  }

  async setGlobalConfig(ctx, patch) {
    const entry = ctx?.fiber?.entry;
    const editor = ctx?.get?.("configEditor");
    if (!entry || !editor?.edit) {
      throw new Error(
        `${PLUGIN_ID}: cannot persist config — configEditor service or plugin entry is unavailable`,
      );
    }
    return editor.edit(entry, (current) => ({ ...(current ?? {}), ...(patch ?? {}) }));
  }
}
