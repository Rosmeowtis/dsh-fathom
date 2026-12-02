import { PLUGIN_ID, Config, resolveConfig, HookStateManager } from './config.js';
import { extractMutationTargets } from './extractor.js';
import { resolveRepoRoot, hasFathomIndex, runFathomHook, runFathomIndex } from './fathom-runner.js';

export const name = PLUGIN_ID;
export const inject = ['tools'];
export { Config };

const USAGE = 'usage: /fathom [status|on|off|reset|index [--force]|global on|global off]';
const INDEX_TIMEOUT_MS = 30000;
const MESSAGE_MAX_CHARS = 4000;

const sessionKeyOf = (agent) => agent?.id ?? 'default';

function debugLog(logger, message) {
  try {
    logger?.debug?.(`${PLUGIN_ID}: ${message}`);
  } catch {
    // logging must never break the hook
  }
}

function clip(text, max = MESSAGE_MAX_CHARS) {
  const value = String(text ?? '');
  return value.length <= max ? value : `${value.slice(0, max - 3)}...`;
}

function parseInvocation(rawInput) {
  const [verb = 'status', ...rest] = String(rawInput ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const lower = verb.toLowerCase();

  switch (lower) {
    case 'status':
      return { action: 'status' };
    case 'on':
      return { action: 'enable', scope: 'session' };
    case 'off':
      return { action: 'disable', scope: 'session' };
    case 'reset':
      return { action: 'reset', scope: 'session' };
    case 'index':
      return { action: 'index', force: rest.includes('--force') };
    case 'global': {
      const value = (rest[0] ?? '').toLowerCase();
      if (value === 'on') return { action: 'enable', scope: 'global' };
      if (value === 'off') return { action: 'disable', scope: 'global' };
      return { error: 'global needs on or off' };
    }
    default:
      return { error: `unknown subcommand: ${verb}` };
  }
}

async function runAction({ ctx, state, config, agent, args, signal }) {
  const sessionKey = sessionKeyOf(agent);
  const cfg = resolveConfig(config);
  const repoRoot = resolveRepoRoot(ctx, agent, cfg);

  const snapshot = () => {
    const status = state.getStatus(sessionKey, config);
    return {
      sessionKey,
      enabled: status.effectiveEnabled,
      sessionOverride: status.sessionOverride,
      repoRoot,
      indexed: hasFathomIndex(repoRoot),
    };
  };

  const done = (ok, message) => ({ ok, message, status: snapshot() });

  try {
    switch (args.action) {
      case 'status': {
        const status = state.getStatus(sessionKey, config);
        return done(
          true,
          [
            `${PLUGIN_ID} · session ${sessionKey}`,
            `effective: ${status.effectiveEnabled ? 'on' : 'off'} (${
              status.sessionOverride === null
                ? 'inherited from global'
                : `session override ${status.sessionOverride ? 'on' : 'off'}`
            })`,
            `global: ${Object.entries(status.globalConfig)
              .map(([key, value]) => `${key}=${value}`)
              .join(' ')}`,
            `repo: ${repoRoot}`,
            `index: ${hasFathomIndex(repoRoot) ? 'present' : 'missing (.fathom/index.db)'}`,
          ].join('\n'),
        );
      }

      case 'enable':
      case 'disable': {
        const enabled = args.action === 'enable';
        if (args.scope === 'global') {
          await state.setGlobalConfig(ctx, { enabled });
          return done(true, `global default set to ${enabled ? 'on' : 'off'}`);
        }
        state.setSessionEnabled(sessionKey, enabled);
        return done(true, `session ${sessionKey}: hooks ${enabled ? 'on' : 'off'}`);
      }

      case 'reset': {
        state.clearSession(sessionKey);
        return done(
          true,
          `session ${sessionKey}: override cleared, back to global (${cfg.enabled ? 'on' : 'off'})`,
        );
      }

      case 'index': {
        const result = await runFathomIndex({
          repoRoot,
          fathomBin: cfg.fathomBin,
          force: Boolean(args.force),
          timeoutMs: INDEX_TIMEOUT_MS,
          signal,
        });
        return done(
          result.ok,
          result.ok
            ? `indexed ${repoRoot}${result.output ? `\n${clip(result.output)}` : ''}`
            : `index failed for ${repoRoot}: ${clip(result.error ?? 'unknown error')}`,
        );
      }

      default:
        return done(false, `unknown action: ${args.action}\n${USAGE}`);
    }
  } catch (error) {
    return done(false, `${args.action} failed: ${error?.message ?? String(error)}`);
  }
}

function createCommand(deps) {
  return {
    name: 'fathom',
    description: 'Toggle or inspect Fathom pre/post-edit hooks in this session',
    input: { hint: '[status|on|off|reset|index|global on|global off]' },
    handler: async (invocation) => {
      const parsed = parseInvocation(invocation?.rawInput);
      if (parsed.error) return { kind: 'error', text: `${parsed.error}\n${USAGE}` };
      const result = await runAction({
        ...deps,
        agent: invocation?.agent,
        args: parsed,
        signal: invocation?.signal,
      });
      return { kind: result.ok ? 'success' : 'error', text: result.message };
    },
  };
}

function createTool(deps) {
  return {
    name: 'fathom_hook',
    description:
      'Inspect or toggle the Fathom pre/post-edit code-context hooks, or build the Fathom index for the current workspace.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'enable', 'disable', 'reset', 'index'],
          description: 'What to do.',
        },
        scope: {
          type: 'string',
          enum: ['session', 'global'],
          description: 'enable/disable only: this session (default) or the global plugin config.',
        },
        force: {
          type: 'boolean',
          description: 'index only: rebuild the index instead of an incremental update.',
        },
      },
      required: ['action'],
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: value?.message ?? '' }],
    },
    execute: async (args, exec) => {
      const action = String(args?.action ?? '');
      if (!['status', 'enable', 'disable', 'reset', 'index'].includes(action)) {
        return { ok: false, message: `unknown action: ${action}`, status: null };
      }
      const scope = args?.scope === 'global' ? 'global' : 'session';
      if (scope === 'global' && action !== 'enable' && action !== 'disable') {
        return { ok: false, message: 'scope=global applies to enable/disable only', status: null };
      }
      return runAction({
        ...deps,
        agent: exec?.agent,
        args: { action, scope, force: Boolean(args?.force) },
        signal: exec?.signal,
      });
    },
  };
}

export function apply(ctx, config) {
  const state = new HookStateManager();
  const pendingPreHints = new Map();
  const deps = { ctx, state, config };

  ctx.effect(
    () => () => {
      pendingPreHints.clear();
      state.sessionOverrides.clear();
    },
    `${PLUGIN_ID}: pending hints and session overrides`,
  );

  ctx.on('agent/disposed', ({ agent } = {}) => {
    if (typeof agent?.id === 'string') state.clearSession(agent.id);
  });

  ctx.on('tools/pre-execute', async (exec, next) => {
    try {
      const cfg = resolveConfig(config);
      if (state.isEnabled(sessionKeyOf(exec.agent), config) && cfg.preEdit) {
        const { targets } = extractMutationTargets(exec.name, exec.arguments);
        if (targets.length > 0) {
          const hint = await runFathomHook({
            mode: 'pre-edit',
            repoRoot: resolveRepoRoot(ctx, exec.agent, cfg),
            filePaths: targets,
            ...cfg,
            signal: exec.signal,
            logger: ctx.logger,
          });
          if (typeof hint === 'string' && hint) {
            pendingPreHints.set(exec.token, { text: hint, createdAt: Date.now() });
          }
        }
      }
    } catch (error) {
      debugLog(ctx.logger, `pre-execute hook threw: ${error?.message ?? String(error)}`);
    }
    return next();
  });

  ctx.on('tools/post-execute', async (exec, result, next) => {
    const preHint = pendingPreHints.get(exec.token);
    pendingPreHints.delete(exec.token);
    let postGuard = null;

    try {
      const cfg = resolveConfig(config);
      if (
        state.isEnabled(sessionKeyOf(exec.agent), config) &&
        cfg.postEdit &&
        (!result?.isError || cfg.runOnFailedEdit)
      ) {
        const { targets } = extractMutationTargets(exec.name, exec.arguments);
        if (targets.length > 0) {
          postGuard = await runFathomHook({
            mode: 'post-edit',
            repoRoot: resolveRepoRoot(ctx, exec.agent, cfg),
            filePaths: targets,
            ...cfg,
            signal: exec.signal,
            logger: ctx.logger,
          });
        }
      }
    } catch (error) {
      debugLog(ctx.logger, `post-execute hook threw: ${error?.message ?? String(error)}`);
    }

    const decision = await next();
    const combined = [preHint?.text, postGuard]
      .filter((part) => typeof part === 'string' && part)
      .join('\n\n');

    // A decision that replaces `value` may not also carry `content`.
    if (!combined || decision?.kind !== 'accept' || decision.value !== undefined) return decision;

    const base = decision.content ?? result?.content;
    const content = Array.isArray(base) ? base : [];
    return { ...decision, content: [...content, { type: 'text', text: combined }] };
  });

  // A tool denied by another plugin never reaches post-execute; drop its token here.
  ctx.on('tools/result', (exec) => {
    pendingPreHints.delete(exec.token);
  });

  const command = createCommand(deps);
  if (typeof ctx.inject === 'function') {
    ctx.inject(['commands'], (commandCtx) => {
      if (typeof commandCtx.commands?.register !== 'function') return;
      commandCtx.effect(() => {
        const dispose = commandCtx.commands.register(command);
        return () => dispose?.();
      }, `${PLUGIN_ID}: /fathom command`);
    });
  } else {
    const dispose = ctx.get('commands')?.register?.(command);
    if (dispose) ctx.effect(() => dispose, `${PLUGIN_ID}: /fathom command`);
  }

  ctx.tools.register(createTool(deps));
}
