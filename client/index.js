window.__ModuleLoader__.load({
  id: 'dsh-fathom',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const PACKAGE = 'dsh-fathom';
    const LOCALE_NS = 'dshFathom';

    // Mirrors the Host schema defaults so the card can render before the first
    // accepted section arrives, and as the placeholder of a cleared field.
    const DEFAULTS = {
      enabled: true,
      preEdit: true,
      postEdit: true,
      autoIndex: false,
      runOnFailedEdit: false,
      fathomBin: 'fathom',
      repoRoot: '',
      timeoutMs: 3000,
      maxFilesPerCall: 8,
      outputMaxChars: 4000,
    };
    const SWITCHES = ['enabled', 'preEdit', 'postEdit', 'autoIndex', 'runOnFailedEdit'];
    const TEXTS = ['fathomBin', 'repoRoot'];
    const NUMBERS = {
      timeoutMs: { min: 200, max: 30000 },
      maxFilesPerCall: { min: 1, max: 32 },
      outputMaxChars: { min: 500, max: 20000 },
    };

    const DICTIONARIES = {
      en: {
        intro:
          'Changes apply immediately — no restart needed. Inside a session, /fathom on|off|status switches the hooks for that session only.',
        'section.hooks': 'Hooks',
        'section.bin': 'Fathom executable',
        'section.limits': 'Limits',
        'label.enabled': 'Enable Fathom hooks',
        'hint.enabled': 'Master switch for both pre-edit and post-edit.',
        'label.preEdit': 'Blast-radius hint before edits',
        'hint.preEdit': 'Injects a pre-edit hint about what the change touches.',
        'label.postEdit': 'Graph-Diff guard after edits',
        'hint.postEdit': 'Runs the post-edit guard and returns its report to the model.',
        'label.autoIndex': 'Build the index when missing',
        'hint.autoIndex': 'Runs fathom index when .fathom/index.db is absent.',
        'label.runOnFailedEdit': 'Also guard failed edits',
        'hint.runOnFailedEdit': 'Runs post-edit even when the edit tool reported an error.',
        'label.fathomBin': 'Executable',
        'hint.fathomBin': 'Path or command name; defaults to fathom.',
        'label.repoRoot': 'Repository root',
        'hint.repoRoot': 'Leave empty to follow the session working directory.',
        'label.timeoutMs': 'Timeout per call (ms)',
        'hint.timeoutMs': '200–30000; default 3000.',
        'label.maxFilesPerCall': 'Files per multi-file edit',
        'hint.maxFilesPerCall': '1–32; default 8.',
        'label.outputMaxChars': 'Characters returned to the model',
        'hint.outputMaxChars': '500–20000; default 4000.',
        restore: 'Restore defaults',
        'footer.defaults': 'Every field is at its default.',
        'notice.restored': 'Overrides removed; the defaults are in effect.',
        'error.rejected':
          'The write was refused — the configuration may have changed elsewhere. Check the values and try again.',
        'error.transport': 'Could not reach the configuration service. Refresh the page and try again.',
        'error.integer': 'Enter a whole number between {min} and {max}.',
        'error.range': 'Enter a value between {min} and {max}.',
        'error.notReady': 'Settings are not available yet.',
        'error.readOnly': 'This configuration is read-only.',
        summary: 'Pre-edit blast-radius hints and a post-edit Graph-Diff guard, run around every file mutation.',
      },
      zh: {
        intro:
          '修改立即生效，无需重启。会话内可用 /fathom on|off|status 单独切换本会话的钩子。',
        'section.hooks': '钩子',
        'section.bin': 'Fathom 可执行文件',
        'section.limits': '限制',
        'label.enabled': '启用 Fathom 钩子',
        'hint.enabled': 'pre-edit 与 post-edit 的总开关。',
        'label.preEdit': '编辑前注入影响面提示',
        'hint.preEdit': '在编辑落地前，向模型提示这次改动会影响哪些地方。',
        'label.postEdit': '编辑后执行 Graph-Diff 守卫',
        'hint.postEdit': '编辑后运行守卫，并把报告返回给模型。',
        'label.autoIndex': '缺少索引时自动建索引',
        'hint.autoIndex': '没有 .fathom/index.db 时先运行 fathom index。',
        'label.runOnFailedEdit': '编辑失败时也运行守卫',
        'hint.runOnFailedEdit': '编辑工具报错时仍执行 post-edit。',
        'label.fathomBin': '可执行文件',
        'hint.fathomBin': '路径或命令名，默认 fathom。',
        'label.repoRoot': '仓库根目录',
        'hint.repoRoot': '留空则自动跟随当前会话工作目录。',
        'label.timeoutMs': '单次调用超时（毫秒）',
        'hint.timeoutMs': '200–30000，默认 3000。',
        'label.maxFilesPerCall': '单次多文件编辑检查数',
        'hint.maxFilesPerCall': '1–32，默认 8。',
        'label.outputMaxChars': '返回给模型的最大字符数',
        'hint.outputMaxChars': '500–20000，默认 4000。',
        restore: '恢复默认',
        'footer.defaults': '所有字段均为默认值。',
        'notice.restored': '已恢复默认。',
        'error.rejected': '写入被拒绝——配置可能已在别处变更。请核对数值后重试。',
        'error.transport': '无法连接配置服务。请刷新页面后重试。',
        'error.integer': '请输入 {min}–{max} 之间的整数。',
        'error.range': '请输入 {min}–{max} 之间的数值。',
        'error.notReady': '设置尚未就绪。',
        'error.readOnly': '当前配置为只读。',
        summary: '在每次文件改动前后运行 pre-edit 影响面提示与 post-edit Graph-Diff 守卫。',
      },
    };

    const css = `
      .dshf-root{display:flex;flex-direction:column;color:var(--dsw-alias-label-primary);font-size:14px;line-height:1.6;max-width:720px;overflow-wrap:anywhere}
      .dshf-root *{box-sizing:border-box}
      .dshf-intro{margin:0;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:13px}
      .dshf-section{margin:18px 0 0;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--dsw-alias-label-tertiary)}
      .dshf-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 16px;align-items:center;padding:10px 0;border-top:1px solid var(--dsw-alias-border-l1)}
      .dshf-section+.dshf-row{border-top:0}
      .dshf-row--field{grid-template-columns:minmax(0,1fr) minmax(140px,220px)}
      .dshf-text{display:flex;flex-direction:column;gap:2px;min-width:0}
      .dshf-name{font-weight:500}
      .dshf-hint{margin:0;color:var(--dsw-alias-label-secondary);font-size:13px;font-weight:400}
      .dshf-input{width:100%;min-height:36px;padding:6px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit}
      .dshf-input--code{font-family:var(--ds-font-family-code);font-size:13px}
      .dshf-input::placeholder{color:var(--dsw-alias-label-tertiary);opacity:1}
      .dshf-input:disabled{opacity:.55;cursor:default}
      .dshf-input:focus-visible,.dshf-switch:focus-visible,.dshf-button:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
      .dshf-error{grid-column:1 / -1;margin:2px 0 0;color:var(--dsw-alias-state-error-primary);font-size:13px}
      .dshf-switch{position:relative;flex:0 0 auto;width:40px;height:22px;padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-1);cursor:pointer;transition:background-color .15s ease,border-color .15s ease}
      .dshf-switch--on{background:var(--dsw-alias-state-business-primary);border-color:var(--dsw-alias-state-business-primary)}
      .dshf-switch:disabled{opacity:.55;cursor:default}
      .dshf-knob{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-bg-base);transition:transform .15s ease}
      .dshf-switch--on .dshf-knob{transform:translateX(18px)}
      .dshf-footer{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:18px;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l1)}
      .dshf-button{min-height:34px;padding:6px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;cursor:pointer}
      .dshf-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-solid)}
      .dshf-button:disabled{opacity:.55;cursor:default}
      .dshf-notice{margin:0;color:var(--dsw-alias-state-business-primary);font-size:13px}
    `;

    const NOT_READY = {
      status: 'unavailable',
      value: undefined,
      base: undefined,
      user: undefined,
      revision: undefined,
      writable: false,
    };

    function formFace(form) {
      return {
        getSnapshot: () => form.getSnapshot(),
        subscribe: (fn) => form.subscribe(fn),
        mutate: (ops, rev) => form.mutate(ops, rev),
      };
    }

    return {
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(LOCALE_NS, DICTIONARIES));
        const boundT = ctx.locale.bind(LOCALE_NS);
        const forms = ctx.configForms;

        function useControllerSnapshot(controller) {
          const subscribe = React.useCallback(
            (listener) => (controller ? controller.subscribe(listener) : () => {}),
            [controller],
          );
          const getSnapshot = React.useCallback(
            () => (controller ? controller.getSnapshot() : NOT_READY),
            [controller],
          );
          return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
        }

        function FathomSettingsCard(props) {
          const t = props.t || boundT;
          if (props.view === 'summary') return h(React.Fragment, null, t('summary'));
          return h(FathomSettingsPage, { controller: props.controller, t });
        }

        function FathomSettingsPage(props) {
          const t = props.t;
          const controller = props.controller;
          const snapshot = useControllerSnapshot(controller);
          const [drafts, setDrafts] = React.useState({});
          const [errors, setErrors] = React.useState({});
          const [busy, setBusy] = React.useState();
          const [notice, setNotice] = React.useState();

          const value = snapshot.value && typeof snapshot.value === 'object' ? snapshot.value : {};
          const writable = snapshot.status === 'ready' && snapshot.writable === true;
          const disabled = busy !== undefined || !writable;
          const overrides =
            snapshot.user && typeof snapshot.user === 'object' ? Object.keys(snapshot.user) : [];

          const effective = (key) => (value[key] === undefined ? DEFAULTS[key] : value[key]);
          const textOf = (key) =>
            key in drafts ? drafts[key] : value[key] === undefined ? '' : String(value[key]);

          const setFieldError = (key, message) =>
            setErrors((current) => ({ ...current, [key]: message }));
          const clearFieldError = (key) =>
            setErrors((current) => {
              if (!(key in current)) return current;
              const next = { ...current };
              delete next[key];
              return next;
            });
          const clearDraft = (key) =>
            setDrafts((current) => {
              if (!(key in current)) return current;
              const next = { ...current };
              delete next[key];
              return next;
            });

          const write = async (key, ops, onAccepted) => {
            if (!controller) return;
            setBusy(key);
            setNotice(undefined);
            clearFieldError(key);
            let accepted;
            try {
              accepted = await controller.mutate(ops);
            } catch {
              setBusy(undefined);
              setFieldError(key, t('error.transport'));
              return;
            }
            setBusy(undefined);
            if (accepted !== true) {
              setFieldError(key, t('error.rejected'));
              return;
            }
            if (onAccepted) onAccepted();
          };

          // Empty means "revert to the default", so a blank field writes unset
          // rather than an empty string the Host would have to interpret.
          const commit = (key) => {
            if (!(key in drafts)) return;
            const raw = drafts[key];
            const spec = NUMBERS[key];
            if (spec) {
              const text = raw.trim();
              if (text === '') {
                void write(key, [{ op: 'unset', path: [key] }], () => clearDraft(key));
                return;
              }
              const parsed = Number.parseInt(text, 10);
              if (!Number.isInteger(parsed) || String(parsed) !== text) {
                setFieldError(key, t('error.integer', { min: spec.min, max: spec.max }));
                return;
              }
              if (parsed < spec.min || parsed > spec.max) {
                setFieldError(key, t('error.range', { min: spec.min, max: spec.max }));
                return;
              }
              if (value[key] === parsed) {
                clearDraft(key);
                return;
              }
              void write(key, [{ op: 'set', path: [key], value: parsed }], () => clearDraft(key));
              return;
            }
            const text = raw.trim();
            const current = typeof value[key] === 'string' ? value[key] : '';
            if (text === current) {
              clearDraft(key);
              return;
            }
            const op =
              text === '' ? { op: 'unset', path: [key] } : { op: 'set', path: [key], value: text };
            void write(key, [op], () => clearDraft(key));
          };

          const restoreDefaults = () => {
            if (overrides.length === 0) return;
            void write(
              'restore',
              overrides.map((key) => ({ op: 'unset', path: [key] })),
              () => {
                setDrafts({});
                setNotice(t('notice.restored'));
              },
            );
          };

          const errorLine = (key) =>
            errors[key]
              ? h('p', { className: 'dshf-error', role: 'alert' }, errors[key])
              : null;

          const switchRow = (key) => {
            const on = effective(key) === true;
            return h(
              'div',
              { className: 'dshf-row', key },
              h(
                'span',
                { className: 'dshf-text' },
                h('span', { className: 'dshf-name', id: `dshf-${key}-label` }, t(`label.${key}`)),
                h('span', { className: 'dshf-hint' }, t(`hint.${key}`)),
              ),
              h(
                'button',
                {
                  type: 'button',
                  role: 'switch',
                  'aria-checked': on,
                  'aria-labelledby': `dshf-${key}-label`,
                  className: on ? 'dshf-switch dshf-switch--on' : 'dshf-switch',
                  disabled,
                  onClick: () =>
                    void write(key, [{ op: 'set', path: [key], value: !on }]),
                },
                h('span', { className: 'dshf-knob' }),
              ),
              errorLine(key),
            );
          };

          const inputRow = (key, code) => {
            const spec = NUMBERS[key];
            return h(
              'div',
              { className: 'dshf-row dshf-row--field', key },
              h(
                'label',
                { className: 'dshf-text', htmlFor: `dshf-${key}` },
                h('span', { className: 'dshf-name' }, t(`label.${key}`)),
                h('span', { className: 'dshf-hint' }, t(`hint.${key}`)),
              ),
              h('input', {
                id: `dshf-${key}`,
                type: 'text',
                className: code ? 'dshf-input dshf-input--code' : 'dshf-input',
                value: textOf(key),
                placeholder: String(DEFAULTS[key]),
                spellCheck: false,
                autoComplete: 'off',
                inputMode: spec ? 'numeric' : undefined,
                disabled,
                'aria-invalid': errors[key] ? true : undefined,
                onChange: (event) => {
                  const next = event.target.value;
                  setDrafts((current) => ({ ...current, [key]: next }));
                  clearFieldError(key);
                },
                onBlur: () => commit(key),
                onKeyDown: (event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    commit(key);
                  }
                },
              }),
              errorLine(key),
            );
          };

          if (snapshot.status !== 'ready') {
            return h(
              'div',
              { className: 'dshf-root' },
              h('style', null, css),
              h('p', { className: 'dshf-hint' }, t('error.notReady')),
            );
          }

          return h(
            'div',
            { className: 'dshf-root' },
            h('style', null, css),
            h('p', { className: 'dshf-intro', role: 'note' }, t('intro')),
            !writable && h('p', { className: 'dshf-hint', role: 'status' }, t('error.readOnly')),
            h('h4', { className: 'dshf-section' }, t('section.hooks')),
            SWITCHES.map(switchRow),
            h('h4', { className: 'dshf-section' }, t('section.bin')),
            TEXTS.map((key) => inputRow(key, true)),
            h('h4', { className: 'dshf-section' }, t('section.limits')),
            Object.keys(NUMBERS).map((key) => inputRow(key, false)),
            h(
              'div',
              { className: 'dshf-footer' },
              overrides.length > 0
                ? h(
                    'button',
                    { type: 'button', className: 'dshf-button', disabled, onClick: restoreDefaults },
                    t('restore'),
                  )
                : h('p', { className: 'dshf-hint' }, t('footer.defaults')),
              notice ? h('p', { className: 'dshf-notice', role: 'status' }, notice) : null,
              errorLine('restore'),
            ),
          );
        }

        ctx.effect(() =>
          forms.whileServed([PACKAGE], () =>
            ctx.slots.inject('plugins.bundle.config', () =>
              ctx.slots.register(
                {
                  name: 'plugins.bundle.config',
                  key: PACKAGE,
                  locale: LOCALE_NS,
                  inject: () => ({ controller: formFace(forms.get(PACKAGE)) }),
                },
                FathomSettingsCard,
              ),
            ),
          ),
        );
      },
    };
  },
});
