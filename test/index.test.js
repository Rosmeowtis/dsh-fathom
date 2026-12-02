import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const plugin = await import(new URL('../src/index.js', import.meta.url).href);

// Stand-in for the fathom CLI: `node hook <mode> --repo <root>`, JSON on stdin.
const FAKE_FATHOM = `let raw = '';
process.stdin.on('data', (chunk) => { raw += chunk; });
process.stdin.on('end', () => {
  const file = JSON.parse(raw).tool_input.file_path;
  console.log('FATHOM-HINT [' + process.argv[2] + '] ' + file);
});
`;

function setup(configOverrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-fathom-test-'));
  fs.mkdirSync(path.join(root, '.fathom'), { recursive: true });
  fs.writeFileSync(path.join(root, '.fathom', 'index.db'), '');
  fs.writeFileSync(path.join(root, 'hook'), FAKE_FATHOM);

  const listeners = new Map();
  const tools = [];
  const ctx = {
    logger: { debug() {}, warn() {}, info() {} },
    effect: (setupEffect) => setupEffect(),
    on: (event, handler) => listeners.set(event, handler),
    tools: { register: (tool) => tools.push(tool) },
    get: () => undefined,
  };

  const config = {
    enabled: true,
    repoRoot: root,
    fathomBin: process.execPath,
    timeoutMs: 5000,
    ...configOverrides,
  };
  plugin.apply(ctx, config);

  const cleanup = () => fs.rmSync(root, { recursive: true, force: true });
  return { listeners, tools, config, ctx, cleanup };
}

const editExec = (token, file = 'a.js') => ({
  name: 'edit',
  arguments: { file_path: file },
  token,
  agent: { id: 'session-1' },
});

test('pre and post hints are appended to an accepted decision', async () => {
  const { listeners, cleanup } = setup();
  try {
    const pre = listeners.get('tools/pre-execute');
    const post = listeners.get('tools/post-execute');
    const exec = editExec('tok-1');

    assert.deepEqual(await pre(exec, async () => ({ kind: 'allow' })), { kind: 'allow' });

    const decision = await post(
      exec,
      { content: [{ type: 'text', text: 'edited' }] },
      async () => ({ kind: 'accept' }),
    );

    assert.equal(decision.content[0].text, 'edited');
    assert.match(decision.content[1].text, /\[pre-edit\] a\.js/);
    assert.match(decision.content[1].text, /\[post-edit\] a\.js/);
  } finally {
    cleanup();
  }
});

test('a failed edit keeps the pre hint but skips the post guard unless runOnFailedEdit', async () => {
  const { listeners, cleanup } = setup();
  try {
    const pre = listeners.get('tools/pre-execute');
    const post = listeners.get('tools/post-execute');
    const exec = editExec('tok-2', 'b.js');

    await pre(exec, async () => ({ kind: 'allow' }));
    const decision = await post(exec, { isError: true, content: [] }, async () => ({
      kind: 'accept',
    }));

    const text = decision.content.at(-1).text;
    assert.match(text, /\[pre-edit\] b\.js/);
    assert.doesNotMatch(text, /\[post-edit\]/);
  } finally {
    cleanup();
  }
});

test('a decision replacing value is returned untouched, and denied calls drop their token', async () => {
  const { listeners, cleanup } = setup();
  try {
    const pre = listeners.get('tools/pre-execute');
    const post = listeners.get('tools/post-execute');
    const result = listeners.get('tools/result');

    const replaced = editExec('tok-3', 'c.js');
    await pre(replaced, async () => ({ kind: 'allow' }));
    const kept = await post(replaced, { content: [] }, async () => ({
      kind: 'accept',
      value: { done: true },
    }));
    assert.deepEqual(kept, { kind: 'accept', value: { done: true } });

    const denied = editExec('tok-4', 'd.js');
    await pre(denied, async () => ({ kind: 'allow' }));
    result(denied);
    const after = await post(denied, { content: [{ type: 'text', text: 'x' }] }, async () => ({
      kind: 'accept',
    }));
    assert.equal(after.content[0].text, 'x');
    assert.doesNotMatch(after.content.at(-1).text, /\[pre-edit\]/);
  } finally {
    cleanup();
  }
});

test('fathom_hook toggles the session and reports status', async () => {
  const { tools, cleanup } = setup();
  try {
    const tool = tools.find((entry) => entry.name === 'fathom_hook');
    assert.ok(tool);

    const disabled = await tool.execute({ action: 'disable' }, { agent: { id: 'session-1' } });
    assert.equal(disabled.ok, true);
    assert.equal(disabled.status.enabled, false);

    const status = await tool.execute({ action: 'status' }, { agent: { id: 'session-1' } });
    assert.equal(status.status.enabled, false);
    assert.equal(status.status.sessionOverride, false);
    assert.match(status.message, /index: present/);

    const reset = await tool.execute({ action: 'reset' }, { agent: { id: 'session-1' } });
    assert.equal(reset.status.enabled, true);
    assert.equal(reset.status.sessionOverride, null);

    assert.deepEqual(tool.output.render({}, status), [{ type: 'text', text: status.message }]);
  } finally {
    cleanup();
  }
});
