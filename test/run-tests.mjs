import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { test } from 'node:test';

const fromRepo = (relative) => new URL(relative, import.meta.url);

const { extractMutationTargets } = await import(fromRepo('../src/extractor.js').href);
const { DEFAULTS, resolveConfig, HookStateManager } = await import(fromRepo('../src/config.js').href);
const { runFathomHook, runFathomIndex } = await import(fromRepo('../src/fathom-runner.js').href);
const { apply } = await import(fromRepo('../src/index.js').href);

// ---------------------------------------------------------------------------
// fixtures
// ---------------------------------------------------------------------------

/** A live stand-in for a schemastery `volatile()` field. */
function volatileRef(initial) {
  let value = initial;
  return {
    get: () => value,
    set(next) {
      value = next;
    },
  };
}

// Stand-in for the fathom CLI: `node hook <mode> --repo <root>` with JSON on stdin.
const RECORDING_HOOK = `
const fs = require('node:fs');
const path = require('node:path');
let raw = '';
process.stdin.on('data', (chunk) => { raw += chunk; });
process.stdin.on('end', () => {
  fs.writeFileSync(path.join(__dirname, 'stdin.json'), raw);
  const file = JSON.parse(raw).tool_input.file_path;
  console.log('HINT ' + process.argv[2] + ' ' + file);
});
`;

const NOISY_HOOK = `console.log('x'.repeat(400));`;
const HANGING_HOOK = `setTimeout(() => {}, 30000);`;

function makeRepo(hookBody) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-fathom-'));
  fs.writeFileSync(path.join(root, 'hook'), hookBody);
  return root;
}

function writeIndex(root) {
  fs.mkdirSync(path.join(root, '.fathom'), { recursive: true });
  fs.writeFileSync(path.join(root, '.fathom', 'index.db'), '');
}

function remove(root) {
  fs.rmSync(root, { recursive: true, force: true });
}

// ---------------------------------------------------------------------------
// 1. extractMutationTargets
// ---------------------------------------------------------------------------

test('extractMutationTargets: native edit/write/apply_patch/str_replace_editor', () => {
  assert.deepEqual(extractMutationTargets('edit', { file_path: 'src/a.js' }).targets, ['src/a.js']);
  assert.deepEqual(extractMutationTargets('write', { file_path: 'src/b.js' }).targets, ['src/b.js']);

  const patch = ['*** Begin Patch', '*** Update File: src/c.js', '@@', '*** End Patch'].join('\n');
  assert.deepEqual(extractMutationTargets('apply_patch', { input: patch }).targets, ['src/c.js']);

  assert.deepEqual(
    extractMutationTargets('str_replace_editor', { command: 'str_replace', path: 'src/d.js' }).targets,
    ['src/d.js'],
  );
  assert.deepEqual(
    extractMutationTargets('str_replace_editor', { command: 'view', path: 'src/d.js' }).targets,
    [],
    'view does not mutate',
  );
});

test('extractMutationTargets: dsh-hashline-edittool tools', () => {
  const multiFile = {
    path: 'src/one.js',
    edits: [{ path: 'src/two.js' }, { path: 'src/three.js' }],
  };
  assert.deepEqual(extractMutationTargets('edit', multiFile).targets, [
    'src/one.js',
    'src/two.js',
    'src/three.js',
  ]);

  assert.deepEqual(extractMutationTargets('write', { path: 'src/new.js' }).targets, ['src/new.js']);
  assert.deepEqual(extractMutationTargets('ast_edit', { path: 'src/ast.js' }).targets, ['src/ast.js']);
  assert.deepEqual(extractMutationTargets('delete', { paths: ['src/gone.js'] }).targets, ['src/gone.js']);
  assert.deepEqual(extractMutationTargets('rename', { renames: [{ from: 'a.js', to: 'b.js' }] }).targets, [
    'a.js',
    'b.js',
  ]);
});

test('extractMutationTargets: non-editing tools produce no targets', () => {
  for (const tool of ['read', 'grep', 'pwsh']) {
    const { targets, operation } = extractMutationTargets(tool, { file_path: 'src/a.js', command: 'x' });
    assert.deepEqual(targets, [], tool);
    assert.equal(operation, tool);
  }
});

// ---------------------------------------------------------------------------
// 2. resolveConfig + HookStateManager
// ---------------------------------------------------------------------------

test('resolveConfig reads volatile fields live', () => {
  const enabled = volatileRef(true);
  const timeoutMs = volatileRef(1000);
  const config = { enabled, timeoutMs };

  assert.equal(resolveConfig(config).enabled, true);
  assert.equal(resolveConfig(config).timeoutMs, 1000);

  enabled.set(false);
  timeoutMs.set(5000);
  assert.equal(resolveConfig(config).enabled, false, 'a volatile field change is visible on the next read');
  assert.equal(resolveConfig(config).timeoutMs, 5000);
});

test('resolveConfig keeps numbers inside their range and defaults non-numbers', () => {
  const tiny = resolveConfig({ timeoutMs: 1, maxFilesPerCall: -4, outputMaxChars: 10 });
  assert.ok(tiny.timeoutMs >= 200 && tiny.timeoutMs <= 30000);
  assert.ok(tiny.maxFilesPerCall >= 1 && tiny.maxFilesPerCall <= 32);
  assert.ok(tiny.outputMaxChars >= 500 && tiny.outputMaxChars <= 20000);

  const huge = resolveConfig({ timeoutMs: 10_000_000 });
  assert.equal(huge.timeoutMs, 30000);

  const bogus = resolveConfig({ timeoutMs: 'soon', enabled: 'yes', fathomBin: 7 });
  assert.equal(bogus.timeoutMs, DEFAULTS.timeoutMs);
  assert.equal(bogus.enabled, DEFAULTS.enabled);
  assert.equal(bogus.fathomBin, DEFAULTS.fathomBin);
});

test('HookStateManager: session override wins over global, reset inherits again', () => {
  const state = new HookStateManager();
  const enabled = volatileRef(true);
  const config = { enabled };

  assert.equal(state.isEnabled('s1', config), true);

  state.setSessionEnabled('s1', false);
  assert.equal(state.isEnabled('s1', config), false, 'session override wins');
  assert.equal(state.isEnabled('s2', config), true, 'other sessions keep the global value');

  enabled.set(false);
  assert.equal(state.isEnabled('s2', config), false, 'uncovered session follows the live global');
  assert.equal(state.isEnabled('s1', config), false);

  state.setSessionEnabled('s1', null);
  assert.equal(state.getStatus('s1', config).sessionOverride, null, 'reset drops the override');
  assert.equal(state.isEnabled('s1', config), false, 'and inherits the global again');

  state.setSessionEnabled('s3', true);
  state.clearSession('s3');
  assert.equal(state.getStatus('s3', config).sessionOverride, null);
});

test('HookStateManager.setGlobalConfig persists through the config editor', async () => {
  const writes = [];
  const entry = { options: { id: 'dsh-fathom', name: 'dsh-fathom' } };
  const ctx = {
    fiber: { entry },
    get: (service) => (service === 'configEditor' ? { edit: async (row, update) => writes.push(update(row.config ?? {})) } : undefined),
  };

  await new HookStateManager().setGlobalConfig(ctx, { enabled: false });
  assert.deepEqual(writes, [{ enabled: false }]);

  await assert.rejects(
    () => new HookStateManager().setGlobalConfig({ get: () => undefined }, { enabled: false }),
    /configEditor/,
  );
});

// ---------------------------------------------------------------------------
// 3. runFathomHook
// ---------------------------------------------------------------------------

const hookInput = (root, filePaths, extra = {}) => ({
  mode: 'pre-edit',
  repoRoot: root,
  filePaths,
  fathomBin: process.execPath,
  timeoutMs: 5000,
  ...extra,
});

test('runFathomHook reports a missing index instead of vanishing', async () => {
  const root = makeRepo(RECORDING_HOOK);
  try {
    const result = await runFathomHook(hookInput(root, ['a.js']));
    assert.equal(result.outcome, 'no-index');
    assert.equal(result.text, null);
    assert.match(result.error, /index missing/);
    assert.equal(fs.existsSync(path.join(root, 'stdin.json')), false, 'the CLI is never spawned');
  } finally {
    remove(root);
  }
});

test('runFathomHook feeds { tool_input: { file_path } } on stdin and collects stdout', async () => {
  const root = makeRepo(RECORDING_HOOK);
  writeIndex(root);
  try {
    const result = await runFathomHook(hookInput(root, ['a.js']));
    assert.equal(result.outcome, 'ok');
    assert.equal(result.text, 'HINT pre-edit a.js');
    assert.equal(typeof result.ms, 'number');

    const sent = JSON.parse(fs.readFileSync(path.join(root, 'stdin.json'), 'utf8'));
    assert.deepEqual(sent, { tool_input: { file_path: 'a.js' } });
  } finally {
    remove(root);
  }
});

test('runFathomHook degrades to a failure outcome on timeout and on a broken CLI', async () => {
  const slow = makeRepo(HANGING_HOOK);
  writeIndex(slow);
  try {
    const started = Date.now();
    const timedOut = await runFathomHook(hookInput(slow, ['a.js'], { timeoutMs: 200 }));
    assert.equal(timedOut.outcome, 'failed');
    assert.match(timedOut.error, /timeout/);
    assert.ok(Date.now() - started < 5000, 'the timeout ends the call');
  } finally {
    remove(slow);
  }

  const broken = makeRepo(RECORDING_HOOK);
  writeIndex(broken);
  try {
    const missing = await runFathomHook(
      hookInput(broken, ['a.js'], { fathomBin: path.join(broken, 'no-such-fathom-binary') }),
    );
    assert.equal(missing.outcome, 'failed', 'a missing CLI is not an exception');
    assert.equal(missing.text, null);
  } finally {
    remove(broken);
  }
});

test('runFathomHook truncates output past outputMaxChars', async () => {
  const root = makeRepo(NOISY_HOOK);
  writeIndex(root);
  try {
    const output = (await runFathomHook(hookInput(root, ['a.js'], { outputMaxChars: 100 }))).text;
    assert.ok(output.startsWith('x'.repeat(100)));
    assert.ok(output.length < 400);
    assert.match(output, /truncated/);
  } finally {
    remove(root);
  }
});

test('runFathomIndex adds .fathom/ to .gitignore once and keeps what was there', async () => {
  const root = makeRepo('process.exit(0);');
  fs.writeFileSync(path.join(root, 'index'), 'process.exit(0);'); // stands in for `fathom index <root>`
  const gitignore = path.join(root, '.gitignore');
  fs.writeFileSync(gitignore, 'node_modules');
  try {
    const first = await runFathomIndex({ repoRoot: root, fathomBin: process.execPath });
    assert.equal(first.ok, true);
    assert.match(first.output, /\.fathom\/ added to \.gitignore/);
    assert.equal(fs.readFileSync(gitignore, 'utf8'), 'node_modules\n.fathom/\n');

    const second = await runFathomIndex({ repoRoot: root, fathomBin: process.execPath });
    assert.equal(second.ok, true);
    assert.doesNotMatch(second.output, /added to \.gitignore/);
    assert.equal(fs.readFileSync(gitignore, 'utf8'), 'node_modules\n.fathom/\n', 'no duplicate line');
  } finally {
    remove(root);
  }
});

// ---------------------------------------------------------------------------
// 4. apply() end to end
// ---------------------------------------------------------------------------

function makeHarness(hookBody = RECORDING_HOOK, { index = true } = {}) {
  const root = makeRepo(hookBody);
  if (index) writeIndex(root);

  const listeners = new Map();
  const tools = [];
  const commands = [];
  const editor = { edits: [], edit: async (row, update) => editor.edits.push(update(row.config ?? {})) };

  const ctx = {
    logger: { debug() {}, info() {}, warn() {} },
    fiber: { entry: { options: { id: 'dsh-fathom', name: 'dsh-fathom' } } },
    effect: (factory) => {
      const dispose = factory();
      return () => dispose?.();
    },
    on: (event, handler) => {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(handler);
      return () => {};
    },
    // Cordis waterfall order: each listener receives the call arguments plus `next`.
    waterfall: async (_target, event, ...rest) => {
      const last = rest.pop();
      const handlers = listeners.get(event) ?? [];
      let next = last;
      for (let index = handlers.length - 1; index >= 0; index -= 1) {
        const handler = handlers[index];
        const downstream = next;
        next = () => handler(...rest, downstream);
      }
      return next();
    },
    inject: (_deps, callback) => callback(ctx),
    get: (service) => {
      if (service === 'workingDirectory') return { get: () => root };
      if (service === 'configEditor') return editor;
      return undefined;
    },
    tools: { register: (tool) => tools.push(tool) },
    commands: { register: (command) => (commands.push(command), () => {}) },
  };

  return { root, ctx, tools, commands, editor, waterfall: ctx.waterfall };
}

const editCall = (token, agent) => ({
  name: 'edit',
  arguments: { file_path: 'src/app.js' },
  token,
  agent,
  signal: undefined,
});

async function runToolPair(harness, exec) {
  await harness.waterfall(null, 'tools/pre-execute', exec, async () => ({ kind: 'allow' }));
  const result = { content: [{ type: 'text', text: 'edited' }] };
  const decision = await harness.waterfall(
    null,
    'tools/post-execute',
    exec,
    result,
    async () => ({ kind: 'accept' }),
  );
  // The pipeline applies an accept decision's content over the result; an
  // untouched decision carries none, so fall back to the tool's own content.
  return { decision, content: decision.content ?? result.content };
}

test('apply: pre-edit and post-edit output are appended after the original content', async () => {
  const harness = makeHarness();
  try {
    const config = { enabled: true, fathomBin: process.execPath, timeoutMs: 5000 };
    apply(harness.ctx, config);

    const decision = await runToolPair(harness, editCall('tok-1', { id: 'session-1' }));

    assert.equal(decision.decision.kind, 'accept');
    assert.equal(decision.content[0].text, 'edited', 'the tool result is untouched');
    assert.equal(decision.content.length, 2);
    assert.match(decision.content[1].text, /HINT pre-edit src\/app\.js/);
    assert.match(decision.content[1].text, /HINT post-edit src\/app\.js/);
    // The receipt says the hook ran, on what, and how long it took.
    assert.match(decision.content[1].text, /^── fathom pre-edit · src\/app\.js · \d+ms$/m);
    assert.match(decision.content[1].text, /^── fathom post-edit · src\/app\.js · \d+ms$/m);
  } finally {
    remove(harness.root);
  }
});

test('apply: a silent hook still leaves a "no signal" receipt', async () => {
  const harness = makeHarness('process.exit(0);');
  try {
    apply(harness.ctx, { enabled: true, fathomBin: process.execPath, timeoutMs: 5000 });

    const { content } = await runToolPair(harness, editCall('tok-7', { id: 'session-4' }));
    assert.equal(content.length, 2);
    assert.match(content[1].text, /^── fathom pre-edit · src\/app\.js · \d+ms · no signal$/m);
    assert.match(content[1].text, /^── fathom post-edit · src\/app\.js · \d+ms · no signal$/m);
  } finally {
    remove(harness.root);
  }
});

test('apply: a failing hook names its reason in the receipt and in the stats', async () => {
  const harness = makeHarness(RECORDING_HOOK, { index: false });
  try {
    apply(harness.ctx, { enabled: true, fathomBin: process.execPath, timeoutMs: 5000 });
    const tool = harness.tools.find((entry) => entry.name === 'fathom_hook');

    const { content } = await runToolPair(harness, editCall('tok-8', { id: 'session-5' }));
    assert.match(content[1].text, /^── fathom pre-edit .* · FAILED: index missing \(\.fathom\/index\.db\)$/m);

    const status = await tool.execute({ action: 'status' }, { agent: { id: 'session-5' } });
    assert.match(status.message, /stats: 2 calls · 0 with output · 0 silent · 2 failed/);
    assert.match(status.message, /failures: index missing \(\.fathom\/index\.db\) ×2/);
    assert.equal(status.status.stats.failed, 2);
    assert.deepEqual(status.status.stats.reasons, { 'index missing (.fathom/index.db)': 2 });
  } finally {
    remove(harness.root);
  }
});

test('apply: the status counts what actually ran', async () => {
  const harness = makeHarness();
  try {
    apply(harness.ctx, { enabled: true, fathomBin: process.execPath, timeoutMs: 5000 });
    const tool = harness.tools.find((entry) => entry.name === 'fathom_hook');

    const before = await tool.execute({ action: 'status' }, { agent: { id: 'session-6' } });
    assert.match(before.message, /stats: no hook calls yet in this process/);

    await runToolPair(harness, editCall('tok-9', { id: 'session-6' }));

    const after = await tool.execute({ action: 'status' }, { agent: { id: 'session-6' } });
    assert.match(after.message, /stats: 2 calls · 2 with output · 0 silent · 0 failed · avg \d+ms/);
    assert.match(after.message, /last: post-edit ok · \d+ms · src\/app\.js/);
    assert.doesNotMatch(after.message, /failures:/);
  } finally {
    remove(harness.root);
  }
});

test('apply: /fathom off and /fathom on take effect in the same session immediately', async () => {
  const harness = makeHarness();
  try {
    apply(harness.ctx, { enabled: true, fathomBin: process.execPath, timeoutMs: 5000 });
    const command = harness.commands.find((entry) => entry.name === 'fathom');
    assert.ok(command, 'the /fathom command is registered');

    const off = await command.handler({ rawInput: 'off', agent: { id: 'session-1' } });
    assert.equal(off.kind, 'success');

    const skipped = await runToolPair(harness, editCall('tok-2', { id: 'session-1' }));
    assert.equal(skipped.content.length, 1, 'nothing is appended while off');

    const on = await command.handler({ rawInput: 'on', agent: { id: 'session-1' } });
    assert.equal(on.kind, 'success');

    const resumed = await runToolPair(harness, editCall('tok-3', { id: 'session-1' }));
    assert.equal(resumed.content.length, 2, 'hooks resume without a restart');
    assert.match(resumed.content[1].text, /HINT post-edit src\/app\.js/);
  } finally {
    remove(harness.root);
  }
});

test('apply: a volatile config change reaches sessions without an override', async () => {
  const harness = makeHarness();
  try {
    const enabled = volatileRef(true);
    apply(harness.ctx, { enabled, fathomBin: process.execPath, timeoutMs: 5000 });

    const live = await runToolPair(harness, editCall('tok-4', { id: 'session-2' }));
    assert.equal(live.content.length, 2);

    enabled.set(false);
    const silent = await runToolPair(harness, editCall('tok-5', { id: 'session-2' }));
    assert.equal(silent.content.length, 1, 'the live config read switches the hook off');
  } finally {
    remove(harness.root);
  }
});

test('apply: the fathom_hook tool reports status and toggles the switch', async () => {
  const harness = makeHarness();
  try {
    apply(harness.ctx, { enabled: true, fathomBin: process.execPath, timeoutMs: 5000 });
    const tool = harness.tools.find((entry) => entry.name === 'fathom_hook');
    assert.ok(tool, 'fathom_hook is registered');

    const status = await tool.execute({ action: 'status' }, { agent: { id: 'session-3' } });
    assert.equal(status.ok, true);
    assert.equal(status.status.enabled, true);
    assert.match(status.message, /index: present/);

    const disabled = await tool.execute({ action: 'disable' }, { agent: { id: 'session-3' } });
    assert.equal(disabled.status.enabled, false);
    assert.equal(disabled.status.sessionOverride, false);

    const skipped = await runToolPair(harness, editCall('tok-6', { id: 'session-3' }));
    assert.equal(skipped.content.length, 1);

    await tool.execute({ action: 'enable', scope: 'global' }, { agent: { id: 'session-3' } });
    assert.equal(harness.editor.edits.length, 1, 'a global toggle is persisted, not just remembered');
    assert.equal(harness.editor.edits[0].enabled, true);

    assert.deepEqual(tool.output.render({}, status), [{ type: 'text', text: status.message }]);
  } finally {
    remove(harness.root);
  }
});

// ---------------------------------------------------------------------------
// 5. client/index.js
// ---------------------------------------------------------------------------

function stubReact() {
  const createElement = (type, props, ...children) => ({ type, props: props ?? {}, children });
  const hook = () => undefined;
  return {
    createElement,
    Fragment: 'Fragment',
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, hook],
    useEffect: hook,
    useMemo: (factory) => factory(),
    useCallback: (fn) => fn,
    useRef: (value) => ({ current: value }),
    useReducer: (_reducer, initial) => [initial, hook],
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
  };
}

test('client/index.js requires only react and registers on plugins.bundle.config', async () => {
  const clientPath = new URL('../client/index.js', import.meta.url);
  const source = fs.readFileSync(clientPath, 'utf8');

  const loaded = [];
  const sandbox = { console, setTimeout, clearTimeout };
  sandbox.window = { __ModuleLoader__: { load: (definition) => loaded.push(definition) } };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'client/index.js' });

  assert.equal(loaded.length, 1, 'the module registers exactly one loader entry');
  const definition = loaded[0];
  assert.equal(definition.id, 'dsh-fathom');
  assert.equal(typeof definition.factory, 'function');

  const required = [];
  const module = definition.factory((id) => {
    required.push(id);
    if (id === 'react') return stubReact();
    throw new Error(`client must not require ${id}`);
  });

  assert.deepEqual([...new Set(required)], ['react']);
  assert.ok(!required.includes('@deepseek-ai/dsh-client-ui-primitives'));
  assert.equal(typeof module.apply, 'function');

  const registrations = [];
  const clientCtx = {
    effect: (factory) => {
      const dispose = factory();
      return () => dispose?.();
    },
    on: () => () => {},
    plugin: () => () => {},
    locale: {
      register: (_namespace, dictionaries) => {
        assert.ok(dictionaries.en && dictionaries.zh, 'both locales ship');
        return () => {};
      },
      bind: () => (key) => key,
    },
    configForms: {
      whileServed: (_entries, callback) => {
        callback();
        return () => {};
      },
      get: () => ({
        getSnapshot: () => ({ status: 'unavailable' }),
        subscribe: () => () => {},
        mutate: async () => false,
      }),
    },
    slots: {
      inject: (_owner, callback) => {
        callback();
        return () => {};
      },
      register: (registration, Component) => {
        registrations.push({ registration, Component });
        return () => {};
      },
    },
  };
  clientCtx.inject = (_deps, callback) => callback(clientCtx);
  clientCtx.get = () => undefined;

  module.apply(clientCtx);

  const config = registrations.find(({ registration }) => registration.name === 'plugins.bundle.config');
  assert.ok(config, 'the settings card registers on plugins.bundle.config');
  assert.equal(config.registration.key, 'dsh-fathom');
  assert.equal(typeof config.Component, 'function', 'the registration carries a React component');
  assert.equal(typeof config.registration.inject, 'function', 'the page drives its own form controller');
});

// The hand-written plugin suite that predates this runner.
await import(new URL('./index.test.js', import.meta.url).href);
