/**
 * dsh-auto-image — client half (what renders inside the app window).
 *
 * "Client" is not "a website". DSH names this half `platform: "web"` because it
 * is plain browser JavaScript, but it is the very UI the desktop app shows:
 * `@deepseek-ai/dsh-desktop-host` boots the desktop profile and hands Electron
 * the loopback URL (`http://127.0.0.1:19387`), and Electron loads exactly that
 * URL into its own window. So a slot registered here lands in the desktop app's
 * settings panel — there is no second, separate web UI.
 *
 * The missing piece of the plugin's configuration story: choose the image model
 * from the models this DSH already has configured, instead of typing a name.
 *
 * Two seats for the configuration story, plus one for the result itself:
 *   - `plugins.row.config`, keyed `<package name>#<row id>`. This is the seat
 *     DSH gives a bundle's own configuration: registering it is what gives the
 *     plugin's row a **Configure** control, and the page it opens is this
 *     component. The owner passes the row's settings form in `ownerProps.form`;
 *     this half writes through the shared `configForms` service instead, so the
 *     page behaves the same however it was opened.
 *   - `settings.section`, id `dsh-auto-image`, order 22 — this plugin's own seat
 *     in the settings navigation, a sibling of 通用设置 rather than a row buried
 *     inside it. The shell maps the registration to a nav row and renders the
 *     component into the content column; the component paints its own panel.
 *   - `tool.call.toolview`, keyed `generate_image`, so the finished picture is
 *     drawn in the transcript. Without it the shipped generic row flattens the
 *     result to JSON and the user reads a file path instead of seeing the image.
 *
 * Models come from the composer's catalog (`remote.models.catalog()` on newer
 * hosts, `remote.session.modelCatalog()` on older ones),
 * i.e. exactly what this install has configured. A hand-typed value stays
 * possible and stays selectable, so nothing that used to work stops working.
 *
 * Loaded by `@deepseek-ai/dsh-client-modules` as
 * `window.__ModuleLoader__.load({ id: <package name>, factory })`.
 */

window.__ModuleLoader__.load({
  id: '@local/dsh-auto-image',
  factory: (require) => {
    const module = { exports: {} }
    const React = require('react')
    const h = React.createElement

    /** Settings namespace: the loader entry id of the patch row in cordis.patch.yml. */
    const NS = 'dsh-auto-image'
    /** `plugins.row.config` key: `<package name>#<row id>`. */
    const ROW_KEY = '@local/dsh-auto-image#dsh-auto-image'
    const CSS_TAG_ID = '@local/dsh-auto-image/client.css'
    /** Wire name of the tool both of this half's result seats are keyed by. */
    const TOOL_NAME = 'generate_image'

    const css = [
      '.dai-field{display:flex;flex-direction:column;gap:8px;padding:16px 0}',
      '.dai-fieldSection{padding:8px 0 0}',
      '.dai-title{color:var(--dsw-alias-label-primary);font-size:14px;line-height:20px}',
      '.dai-desc{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}',
      '.dai-row{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:16px 0;border-bottom:.5px solid var(--dsw-alias-border-l2)}',
      '.dai-rowMain{min-width:0}',
      '.dai-control{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.dai-select{height:36px;min-width:260px;max-width:100%;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;padding:0 10px}',
      '.dai-select:focus-visible{outline:none;border-color:var(--dsw-alias-brand-primary)}',
      '.dai-btn{height:32px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}',
      '.dai-btn:hover:not(:disabled){border-color:var(--dsw-alias-brand-primary)}',
      '.dai-btn:disabled{opacity:.5;cursor:default}',
      '.dai-note{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}',
      '.dai-hint{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;word-break:break-all}',
      '.dai-error{color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px}',
      '.dai-ok{color:var(--dsw-alias-state-success-primary);font-size:12px;line-height:18px}',
      '.dai-gen{display:flex;flex-direction:column;gap:8px;padding:4px 0}',
      '.dai-genHead{color:var(--dsw-alias-label-primary);font-size:13px;line-height:18px}',
      '.dai-genState{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}',
      '.dai-genBody{display:flex;flex-wrap:wrap;gap:8px}',
      '.dai-img{display:flex;align-items:center;justify-content:center;border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}',
      '.dai-imgEl{display:block;width:auto;height:auto;max-width:min(420px,100%);max-height:420px}',
      '.dai-imgState{padding:28px 36px;color:var(--dsw-alias-label-secondary);font-size:12px}',
      '.dai-genMeta{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;white-space:pre-wrap;word-break:break-all}',
      '.dai-genError{color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px;white-space:pre-wrap;word-break:break-all}',
      '.dai-genLinks{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.dai-link{height:28px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-brand-primary);font:inherit;font-size:12px;line-height:18px;cursor:pointer}',
      '.dai-link:hover{border-color:var(--dsw-alias-brand-primary)}',
      '.dai-tail{display:flex;flex-direction:column;gap:8px;margin-top:12px}',
      '.dai-section{display:flex;flex-direction:column;gap:4px;width:100%;max-width:640px;padding:4px 0 24px}',
    ].join('')

    if (
      typeof document !== 'undefined' &&
      document.querySelector('style[data-plugin-css=' + JSON.stringify(CSS_TAG_ID) + ']') === null
    ) {
      const tag = document.createElement('style')
      tag.dataset.plugin = '@local/dsh-auto-image'
      tag.dataset.pluginCss = CSS_TAG_ID
      tag.textContent = css
      document.head.appendChild(tag)
    }

    const zh = {
      'nav': '自动生图',
      'row.title': '生图模型',
      'row.description': '对话里生成图片时使用哪个模型。',
      'field.title': '图片模型',
      'field.description':
        '从本机已配置的模型里选择。选中的模型属于哪个提供商，就把那个提供商的接口地址与密钥引用一并写进插件配置——所以接口地址会跟着模型一起变。',
      'field.default': '使用插件默认值',
      'field.reset': '恢复默认',
      'field.unlisted': '当前值（不在已配置列表中）',
      'field.other': '其他',
      'field.endpoint': '接口地址',
      'field.endpointFallback': '提供商「{provider}」没有声明接口地址，仍用插件配置的地址',
      'field.empty': '没有读到已配置的模型；请先在「设置 → 模型」里添加提供商。',
      'field.loading': '正在读取已配置的模型…',
      'field.saved': '已保存',
      'field.saveFailed': '保存失败：{message}',
      'summary': '生图模型：{model}',
      'vision.title': '识图模型',
      'vision.description':
        '不识图的模型收到图片时，由这个模型先读图转述。默认自动选择第一个支持图片输入的模型；也可以在这里固定一个全模态模型。',
      'vision.auto': '自动选择（推荐）',
      'vision.autoPicked': '自动选中：{model}',
      'vision.autoEmpty': '没有可自动选择的识图模型；可手动指定一个',
      'vision.off': '识图桥接已关闭',
      'vision.noRoute': '未配置任何识图路由，图片将被拒收',
      'vision.unlisted': '当前值：{provider} / {model}（不在识图路由列表中）',
      'vision.loading': '正在读取识图路由…',
      'vision.error': '识图路由读取失败：{message}',
      'vision.localRoutes': '已改用当前会话内的路由列表（{count} 个识图模型），可直接选择',
      'vision.pinned': '当前：{provider} / {model}',
      'vision.saved': '识图模型已保存',
      'vision.saveFailed': '保存失败：{message}',
      'image.title': '生成的图片',
      'image.generating': '正在生成图片…',
      'image.loading': '正在载入图片…',
      'image.unavailable': '图片载入失败。',
      'image.alt': '生成的图片',
      'image.failed': '生成失败',
      'image.empty': '这次调用没有返回图片。',
      'image.open': '打开文件',
      'image.openFailed': '无法打开：{message}',
      'image.tailTitle': '本轮生成的图片',
      'section.title': '自动生图',
      'section.description': '选择对话里生成图片时使用的模型。',
    }

    const en = {
      'nav': 'Auto image',
      'row.title': 'Image model',
      'row.description': 'Which model draws pictures in the conversation.',
      'field.title': 'Image model',
      'field.description':
        'Pick one of the models configured on this machine. The endpoint and credential reference of the chosen model\'s provider are written into this plugin\'s config as well, so the endpoint follows the model.',
      'field.default': 'Use the plugin default',
      'field.reset': 'Reset to default',
      'field.unlisted': 'Current value (not in the configured list)',
      'field.other': 'Other',
      'field.endpoint': 'Endpoint',
      'field.endpointFallback': 'Provider "{provider}" declares no endpoint, so the plugin config endpoint still applies',
      'field.empty': 'No configured model was read; add a provider under Settings → Models first.',
      'field.loading': 'Reading the configured models…',
      'field.saved': 'Saved',
      'field.saveFailed': 'Save failed: {message}',
      'summary': 'Image model: {model}',
      'vision.title': 'Vision model',
      'vision.description':
        'When a model that cannot see pictures receives one, this model reads it first and passes on the description. The first image-capable model is picked automatically; you can pin any omni-modal model here.',
      'vision.auto': 'Automatic (recommended)',
      'vision.autoPicked': 'Auto-picked: {model}',
      'vision.autoEmpty': 'No image-capable model found for auto-pick; pick one manually',
      'vision.off': 'Vision bridge is off',
      'vision.noRoute': 'No vision route configured; pictures will be refused',
      'vision.unlisted': 'Current value: {provider} / {model} (not in the vision route list)',
      'vision.loading': 'Reading the vision routes…',
      'vision.error': 'Failed to read vision routes: {message}',
      'vision.localRoutes': 'Using the routes visible in this session ({count} vision models); pick one directly',
      'vision.pinned': 'Current: {provider} / {model}',
      'vision.saved': 'Vision model saved',
      'vision.saveFailed': 'Save failed: {message}',
      'image.title': 'Generated image',
      'image.generating': 'Generating the image…',
      'image.loading': 'Loading the image…',
      'image.unavailable': 'The image could not be loaded.',
      'image.alt': 'Generated image',
      'image.failed': 'Generation failed',
      'image.empty': 'This call returned no image.',
      'image.open': 'Open file',
      'image.openFailed': 'Could not open: {message}',
      'image.tailTitle': 'Generated in this turn',
      'section.title': 'Auto image',
      'section.description': 'Choose the model used to draw pictures in the conversation.',
    }

    /**
     * The settings face. Services are read lazily and defensively: a missing
     * service degrades this page to "show what we have, report what failed"
     * instead of tearing the registration down.
     *
     * Access is by property (`ctx.remote.session`), never by dotted `ctx.get`,
     * because a Cordis sub-service is only reachable once its inject name was
     * declared — see the exported `inject` below.
     * @param ctx - the browser plugin context.
     */
    function createApi(ctx, modelsRemote) {
      const forms = () => {
        try {
          return ctx.configForms
        } catch {
          return undefined
        }
      }

      const remote = (leaf) => {
        try {
          const root = ctx.remote
          if (root === undefined || root === null) return undefined
          return leaf === undefined ? root : root[leaf]
        } catch {
          return undefined
        }
      }

      /** The shared per-namespace form: revision handling and the write queue. */
      const form = () => {
        const service = forms()
        if (service === undefined || typeof service.get !== 'function') return undefined
        try {
          return service.get(NS)
        } catch {
          return undefined
        }
      }

      const snapshot = () => {
        const target = form()
        if (target === undefined || typeof target.getSnapshot !== 'function') return undefined
        try {
          return target.getSnapshot()
        } catch {
          return undefined
        }
      }

      /** The fields this page needs, or empty when the mirror has no value yet. */
      function read() {
        const snap = snapshot()
        if (snap === undefined) {
          return { model: '', baseURL: '', apiKeyEnv: '', visionProvider: '', visionModel: '', status: 'unavailable' }
        }
        const value = snap.value
        if (value === null || typeof value !== 'object') {
          return { model: '', baseURL: '', apiKeyEnv: '', visionProvider: '', visionModel: '', status: snap.status }
        }
        return {
          model: typeof value.model === 'string' ? value.model : '',
          baseURL: typeof value.baseURL === 'string' ? value.baseURL : '',
          apiKeyEnv: typeof value.apiKeyEnv === 'string' ? value.apiKeyEnv : '',
          visionProvider: typeof value.visionProvider === 'string' ? value.visionProvider : '',
          visionModel: typeof value.visionModel === 'string' ? value.visionModel : '',
          status: snap.status,
        }
      }

      function subscribe(listener) {
        const target = form()
        if (target === undefined || typeof target.subscribe !== 'function') return () => {}
        try {
          return target.subscribe(listener)
        } catch {
          return () => {}
        }
      }

      /** The namespace view the Host serves; ids carry an `include:` directory prefix. */
      async function describeNamespace() {
        const settings = remote('settings')
        if (settings === undefined || typeof settings.describe !== 'function') return undefined
        try {
          const answer = await settings.describe()
          if (!answer || !answer.ok || !answer.value) return undefined
          const list = Array.isArray(answer.value.namespaces) ? answer.value.namespaces : []
          const exact = list.find((view) => view !== null && typeof view === 'object' && view.ns === NS)
          if (exact !== undefined) return exact
          return list.find((view) => view !== null && typeof view === 'object' && String(view.ns).endsWith(NS))
        } catch {
          return undefined
        }
      }

      /**
       * Write one or more path-addressed edits into this plugin's own config.
       * The shared controller is preferred (it carries the revision and folds the
       * answer into the settings mirror); the raw remote call re-reads the
       * revision first.
       */
      async function writeOps(ops) {
        const target = form()
        if (target !== undefined && typeof target.mutate === 'function') {
          try {
            const snap = snapshot()
            const ok = await target.mutate(ops, snap === undefined ? undefined : snap.revision)
            if (ok) return { ok: true }
          } catch {
            /* fall through to the raw write */
          }
        }
        const settings = remote('settings')
        if (settings === undefined || typeof settings.mutate !== 'function') {
          return { ok: false, message: 'settings/unavailable' }
        }
        try {
          const view = await describeNamespace()
          const answer = await settings.mutate(
            view === undefined ? NS : view.ns,
            ops,
            view === undefined ? undefined : view.revision,
          )
          if (answer && answer.ok) return { ok: true }
          const message = answer && answer.error && answer.error.message ? answer.error.message : 'settings/refused'
          return { ok: false, message }
        } catch (error) {
          return { ok: false, message: error instanceof Error ? error.message : String(error) }
        }
      }

      /**
       * Adopt one catalog entry wholesale.
       *
       * `model` alone is not enough: this plugin talks to `{baseURL}/images/generations`,
       * and a model that is served by a *different* provider needs that provider's
       * endpoint and credential reference too. Writing the three together is what
       * makes the endpoint follow the model pick — otherwise the dropdown changes
       * while the address keeps pointing at whatever the profile patch last set.
       *
       * A provider that declares no `baseURL` of its own (the adapter resolves one
       * from its own catalog) leaves the field alone and falls back to the plugin
       * patch value; the page says so instead of pretending.
       *
       * @param entry - catalog entry, or `undefined` for "use the plugin default".
       */
      function writeSelection(entry) {
        if (entry === undefined || entry.id === '') {
          return writeOps([
            { op: 'unset', path: ['model'] },
            { op: 'unset', path: ['baseURL'] },
            { op: 'unset', path: ['apiKeyEnv'] },
          ])
        }
        const ops = [{ op: 'set', path: ['model'], value: entry.id }]
        ops.push(
          entry.baseURL === undefined || entry.baseURL === ''
            ? { op: 'unset', path: ['baseURL'] }
            : { op: 'set', path: ['baseURL'], value: entry.baseURL },
        )
        if (typeof entry.apiKeyEnv === 'string' && entry.apiKeyEnv !== '') {
          ops.push({ op: 'set', path: ['apiKeyEnv'], value: entry.apiKeyEnv })
        }
        return writeOps(ops)
      }

      /**
       * Where each configured provider points, and which credential it names.
       *
       * `modelCatalog()` carries no endpoint, so this is the only honest source:
       * `llm.listConfigurableProviders()` names each provider's settings namespace
       * and the path its profile lives at, and `settings.describe()` carries that
       * namespace's layered value (the profile patch included). The walk is the
       * same one the shipped Models page performs for `apiKeyEnv`.
       *
       * @returns a lookup `provider -> { baseURL, apiKeyEnv }`, empty when either
       *   read is unavailable — a page that cannot resolve endpoints must still
       *   render its dropdown.
       */
      async function loadProviderProfiles() {
        const llm = remote('llm')
        const settings = remote('settings')
        if (
          llm === undefined ||
          typeof llm.listConfigurableProviders !== 'function' ||
          settings === undefined ||
          typeof settings.describe !== 'function'
        ) {
          return new Map()
        }
        let entries
        let views
        try {
          const listed = await llm.listConfigurableProviders()
          entries = listed && listed.ok && Array.isArray(listed.value) ? listed.value : []
        } catch {
          return new Map()
        }
        try {
          const answer = await settings.describe()
          views = answer && answer.ok && answer.value && Array.isArray(answer.value.namespaces) ? answer.value.namespaces : []
        } catch {
          return new Map()
        }
        const byNs = new Map()
        for (const view of views) {
          if (view !== null && typeof view === 'object') byNs.set(String(view.ns), view)
        }
        const out = new Map()
        for (const entry of entries) {
          if (entry === null || typeof entry !== 'object' || typeof entry.provider !== 'string') continue
          const view = byNs.get(String(entry.settingsNs))
          if (view === undefined) continue
          let node = view.value
          for (const segment of Array.isArray(entry.settingsPath) ? entry.settingsPath : []) {
            if (node === null || typeof node !== 'object') {
              node = undefined
              break
            }
            node = node[segment]
          }
          if (node === null || typeof node !== 'object') continue
          out.set(entry.provider, {
            baseURL: typeof node.baseURL === 'string' ? node.baseURL : '',
            apiKeyEnv: typeof node.apiKeyEnv === 'string' ? node.apiKeyEnv : '',
          })
        }
        return out
      }

      /**
       * The models already configured in this install, in catalog order, each
       * carrying the endpoint and credential reference of its own provider.
       * `modelCatalog()` is the composer's own source; provider discovery is the
       * fallback for an install whose catalog came back empty.
       *
       * Dedup keys on `provider + id`, never on `id` alone: one profile can advertise
       * the same model id behind several providers (for example a vendor gateway and
       * an internal mirror both serving `glm-5.3-flash`), and dropping by id alone
       * would silently hide most of the directory — which is exactly what makes a
       * freshly added provider look like it was never added.
       */
      async function loadModels() {
        const out = []
        const seen = new Set()
        const profiles = await loadProviderProfiles()
        const push = (provider, id, name, group) => {
          if (typeof id !== 'string' || id === '') return
          const owner = typeof provider === 'string' ? provider : ''
          const key = owner + '\u0000' + id
          if (seen.has(key)) return
          seen.add(key)
          const profile = profiles.get(owner)
          out.push({
            provider: owner,
            id,
            name: typeof name === 'string' && name !== '' ? name : id,
            group: typeof group === 'string' && group !== '' ? group : owner,
            baseURL: profile === undefined ? '' : profile.baseURL,
            apiKeyEnv: profile === undefined ? '' : profile.apiKeyEnv,
          })
        }

        // The catalog moved out of the Session namespace in DSH 0.3.
        // Keep the legacy method for 0.2 and discovery as the last fallback.
        for (const [namespace, method] of [['models', 'catalog'], ['session', 'modelCatalog']]) {
          try {
            const service = namespace === 'models' ? modelsRemote() : remote(namespace)
            if (typeof service?.[method] !== 'function') continue
            const answer = await service[method]()
            if (answer && answer.ok && answer.value && Array.isArray(answer.value.groups)) {
              for (const group of answer.value.groups) {
                const models = Array.isArray(group.models) ? group.models : []
                for (const model of models) push(group.id, model.id, model.name, group.name)
              }
            }
          } catch {
            /* try the next catalog or fall through to discovery */
          }
          if (out.length > 0) break
        }

        const llm = remote('llm')
        if (out.length === 0 && llm !== undefined && typeof llm.listConfigurableProviders === 'function' && typeof llm.discoverModels === 'function') {
          try {
            const listed = await llm.listConfigurableProviders()
            const entries = listed && listed.ok && Array.isArray(listed.value) ? listed.value : []
            for (const entry of entries) {
              try {
                const found = await llm.discoverModels(entry.settingsNs, {})
                const models = found && found.ok && Array.isArray(found.value) ? found.value : []
                for (const model of models) push(entry.provider, model.id, model.name, entry.displayName || entry.provider)
              } catch {
                /* one provider failing discovery must not hide the others */
              }
            }
          } catch {
            /* no discovery available */
          }
        }

        return out
      }

      /**
       * The provider topology moved: a model was added, removed or reconfigured.
       * Settings → 模型 and the composer's own picker both re-read the catalog on
       * these events, so this page must too — otherwise a model configured after
       * the page was opened never shows up in the dropdown until a reload.
       *
       * `llm/adapters-updated` is the registry fan-out for exactly that ("the
       * configurable-provider directory gained or lost entries"); the document and
       * credential events cover a model whose declared modalities or route were
       * edited in place, and `connection/reset` covers a Host restart.
       *
       * @param listener - called once per invalidation.
       * @returns a disposer releasing every subscription made.
       */
      function onCatalogChanged(listener) {
        const root = remote()
        if (root === undefined || root === null || typeof root.$on !== 'function') return () => {}
        const disposers = []
        const forward = (name) => {
          try {
            const off = root.$on(name, listener)
            if (typeof off === 'function') disposers.push(off)
          } catch {
            /* one unforwarded event must not disable the rest */
          }
        }
        for (const name of [
          'llm/adapters-updated',
          'settings/document-updated',
          'credentials/record-updated',
          'credentials/reference-updated',
        ]) {
          forward(name)
        }
        if (typeof ctx.on === 'function') {
          try {
            const off = ctx.on('connection/reset', listener)
            if (typeof off === 'function') disposers.push(off)
          } catch {
            /* optional */
          }
        }
        return () => {
          for (const dispose of disposers) dispose()
        }
      }

      return {
        read,
        subscribe,
        writeSelection,
        writeVisionSelection,
        saveVisionPick,
        loadModels,
        loadVisionStory,
        loadVisionRoutesInPage,
        onCatalogChanged,
      }
    }

    /**
     * The bridge's model story, straight from the host route this plugin
     * registers (`GET api/dsh-auto-image/vision`). The host answers with the
     * REAL modalities — the admission patch never touches this read — so the
     * dropdown and the bridge can never disagree about what "vision model"
     * means. Document-relative, mirroring how the usage family routes are
     * addressed (the GUI is served with `<base href="./">`).
     * @returns a promise of `{ ok, current, configured, auto, visionBridge,
     *   routes }`, or `{ ok:false }` when the route is unreachable.
     */
    async function loadVisionStory() {
      try {
        const response = await fetch('api/dsh-auto-image/vision', {
          signal: AbortSignal.timeout(20_000),
        })
        if (!response.ok) return { ok: false, message: 'HTTP ' + response.status }
        const body = await response.json()
        if (body === null || typeof body !== 'object' || body.ok !== true) {
          return { ok: false, message: 'route refused' }
        }
        return body
      } catch (error) {
        return { ok: false, message: messageOf(error) }
      }
    }

    /**
     * Every configured vision route, read in the BROWSER.
     *
     * The host route behind `loadVisionStory` answers the same question, but it
     * sits behind the GUI's session gate: once the token is missing or stale the
     * page gets a 401, `loadVisionStory` turns that into `{ ok:false }`, and the
     * dropdown keeps saying 「识图路由读取失败」 with nothing selectable — the form
     * looks frozen even though the settings mirror is perfectly writable. The
     * browser can enumerate the same directory itself: `llm.listConfigurableProviders`
     * names each route and the settings namespace it is configured in, and
     * `llm.discoverModels` answers that namespace's models together with
     * `inputModalities` - the very field the host route filters on. Neither call
     * goes through this plugin's HTTP surface, so the control stays usable even
     * while that surface refuses the page.
     *
     * @returns `{ routes: [{provider, providerName, model, modelName}] }`, or
     *   `{ message }` when the remote surface is unavailable.
     */
    async function loadVisionRoutesInPage() {
      const llm = remote('llm')
      if (
        llm === undefined ||
        typeof llm.listConfigurableProviders !== 'function' ||
        typeof llm.discoverModels !== 'function'
      ) {
        return { message: 'llm/unavailable' }
      }
      let entries
      try {
        const listed = await llm.listConfigurableProviders()
        entries = listed && listed.ok && Array.isArray(listed.value) ? listed.value : []
      } catch (error) {
        return { message: messageOf(error) }
      }
      const routes = []
      const seen = new Set()
      for (const entry of entries) {
        if (entry === null || typeof entry !== 'object' || typeof entry.provider !== 'string') continue
        const provider = entry.provider
        if (typeof entry.error === 'string' && entry.error !== '') continue
        let models
        try {
          const found = await llm.discoverModels(entry.settingsNs, {})
          models = found && found.ok && Array.isArray(found.value) ? found.value : []
        } catch {
          // One provider failing discovery must not hide the others.
          continue
        }
        for (const model of models) {
          if (model === null || typeof model !== 'object' || typeof model.id !== 'string' || model.id === '') continue
          const modalities = model.inputModalities
          // Absent means "unknown", not "no images": keep an undeclared model out
          // of a list that promises image input rather than guessing for the user.
          if (!Array.isArray(modalities) || !modalities.includes('image')) continue
          const key = provider + '\u0000' + model.id
          if (seen.has(key)) continue
          seen.add(key)
          routes.push({
            provider,
            providerName:
              typeof entry.displayName === 'string' && entry.displayName !== '' ? entry.displayName : provider,
            model: model.id,
            modelName: typeof model.name === 'string' && model.name !== '' ? model.name : model.id,
          })
        }
      }
      return { routes }
    }

    /**
     * Persist the vision pick through this plugin's OWN route.
     *
     * `POST api/dsh-auto-image/vision` with `{provider, model}`, or `{}` to
     * clear the pick and hand the seat back to the automatic scan. The answer is
     * the route's fresh story, so a single round trip both saves the pick and
     * repaints the dropdown.
     *
     * This exists because the settings form is not a reliable write path for
     * this namespace: `form().mutate()` swallows its failure and returns false,
     * the raw `remote.settings.mutate()` fallback then runs with the same stale
     * revision, and the only visible result was "选完就卡住". The plugin owns the
     * file behind this route, so the pick always lands.
     *
     * @returns a promise of `{ ok:true, story }` or `{ ok:false, message }`.
     */
    async function saveVisionPick(entry) {
      try {
        const response = await fetch('api/dsh-auto-image/vision', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(entry === undefined ? {} : { provider: entry.provider, model: entry.model }),
          signal: AbortSignal.timeout(20_000),
        })
        const body = await response.json().catch(() => undefined)
        if (body === null || typeof body !== 'object' || body.ok !== true) {
          const detail =
            body !== null && typeof body === 'object' && typeof body.error === 'string'
              ? body.error
              : 'HTTP ' + response.status
          return { ok: false, message: detail }
        }
        return { ok: true, story: body }
      } catch (error) {
        return { ok: false, message: messageOf(error) }
      }
    }

    /** Write visionProvider + visionModel together through the shared form. */
    function writeVisionSelection(entry) {
      if (entry === undefined) {
        return writeOps([
          { op: 'unset', path: ['visionProvider'] },
          { op: 'unset', path: ['visionModel'] },
        ])
      }
      return writeOps([
        { op: 'set', path: ['visionProvider'], value: entry.provider },
        { op: 'set', path: ['visionModel'], value: entry.model },
      ])
    }

    /**
     * The vision-model selector: reads the host's honest vision-route
     * directory, shows which route the bridge would use RIGHT NOW (auto or
     * pinned), and writes an explicit pick through the same shared settings
     * form the image-model control uses.
     *
     * @param props - `t` (translate), `api` (this plugin's settings face).
     */
    function VisionControl(props) {
      const t = props.t
      const api = props.api
      const [story, setStory] = React.useState(undefined)
      const [fallback, setFallback] = React.useState(undefined)
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState(undefined)
      // A pick is committed here, from the browser. The mirror may lag behind it
      // (the shared form folds the answer in asynchronously, and on an install
      // whose token expired the write goes through the raw settings call instead),
      // so a successful write is also remembered locally — otherwise the
      // dropdown keeps rendering the OLD value and the control looks stuck.
      const [draft, setDraft] = React.useState(undefined)

      // Re-read on mount and whenever the settings mirror changes (a pick
      // just written rewrites visionProvider/visionModel, and the story must
      // follow), plus the same catalog-invalidations the model control uses.
      React.useEffect(() => {
        let alive = true
        const reload = () => {
          api
            .loadVisionStory()
            .then((next) => {
              if (!alive) return
              setStory(next)
              // The host route is the honest answer; the in-page scan is the
              // fallback for a session-gated GUI where that route answers 401.
              if (next !== undefined && next.ok === true) {
                setFallback(undefined)
                return
              }
              return api.loadVisionRoutesInPage().then((found) => {
                if (alive) setFallback(found)
              })
            })
            .catch(() => {
              /* the initial undefined state renders the loading row */
            })
        }
        reload()
        const off = api.subscribe(reload)
        const offCatalog =
          typeof api.onCatalogChanged === 'function' ? api.onCatalogChanged(reload) : () => {}
        return () => {
          alive = false
          if (typeof off === 'function') off()
          if (typeof offCatalog === 'function') offCatalog()
        }
      }, [api])

      // The pinned value: this control's own last successful write wins over the
      // mirror until the mirror catches up with it, then the mirror decides again.
      const initial = api.read()
      // The route's `picked` is the durable answer — it is what the host will
      // actually use. The settings mirror only decides when the route is silent
      // (first paint) or names nothing, so a refused settings write can no
      // longer leave the dropdown showing the old seat.
      const storedPick =
        story !== undefined && story.ok === true && story.picked !== null && typeof story.picked === 'object'
          ? story.picked
          : null
      const pickProvider = storedPick !== null && typeof storedPick.provider === 'string' ? storedPick.provider : ''
      const pickModel = storedPick !== null && typeof storedPick.model === 'string' ? storedPick.model : ''
      const mirroredProvider = initial.visionProvider ? String(initial.visionProvider) : pickProvider
      const mirroredModel = initial.visionModel ? String(initial.visionModel) : pickModel
      const caughtUp =
        draft !== undefined && draft.provider === mirroredProvider && draft.model === mirroredModel
      if (caughtUp) {
        // The mirror has folded this pick in, so the local copy has done its job.
        // Dropping it keeps the control honest if the value is later changed from
        // somewhere else (the row in General settings, a hand-edited patch file).
        // Deferring it to the next tick avoids a set-state-during-render loop.
        Promise.resolve().then(() => setDraft(undefined))
      }
      // `draft` is the pick committed before this render; `caughtUp` means the
      // mirror already holds it, so it can be ignored. React re-renders after
      // `setDraft` below, which means `draft` is never read as stale state.
      const effective =
        draft !== undefined && !caughtUp ? draft : { provider: mirroredProvider, model: mirroredModel }
      const pinnedProvider = effective.provider
      const pinnedModel = effective.model

      // The story may not have arrived yet; render states degrade gracefully.
      const storyOk = story !== undefined && story.ok === true
      const storyRoutes = storyOk && Array.isArray(story.routes) ? story.routes : []
      const localRoutes =
        fallback !== undefined && Array.isArray(fallback.routes) ? fallback.routes : undefined
      const routes = storyRoutes.length > 0 ? storyRoutes : (localRoutes ?? storyRoutes)
      const current =
        storyOk && story.current !== null && typeof story.current === 'object' ? story.current : null
      const configured = storyOk && story.configured === true
      const bridgeOn = storyOk ? story.visionBridge !== false : true

      const commit = (entry) => {
        setBusy(true)
        setNotice(undefined)
        api
          .saveVisionPick(entry)
          .then((result) => {
            if (result.ok) {
              if (result.story !== null && typeof result.story === 'object') setStory(result.story)
              setDraft(entry === undefined ? { provider: '', model: '' } : entry)
              setNotice({ kind: 'ok', text: t('vision.saved') })
              return undefined
            }
            // The plugin route is loopback-only; on a profile that reached the
            // page through a proxy it refuses. Keep the settings form as a
            // last resort so those installs are no worse off than before.
            return api.writeVisionSelection(entry).then((legacy) => {
              if (legacy.ok) {
                setDraft(entry === undefined ? { provider: '', model: '' } : entry)
                setNotice({ kind: 'ok', text: t('vision.saved') })
              } else setNotice({ kind: 'error', text: t('vision.saveFailed', { message: result.message }) })
            })
          })
          .catch((error) => setNotice({ kind: 'error', text: t('vision.saveFailed', { message: messageOf(error) }) }))
          .then(() => setBusy(false))
      }

      const keyOf = (entry) => (entry.provider || '') + '\u0000' + entry.model
      const pinnedKey = pinnedProvider === '' && pinnedModel === '' ? '' : pinnedProvider + '\u0000' + pinnedModel
      const routeKeyOf = (key) => {
        if (key === '') return undefined
        return routes.find((entry) => keyOf(entry) === key)
      }

      // The value shown in the dropdown: the pinned route when one is set
      // (even when it is not in the honest list — the host trusts the user's
      // explicit config), else the automatic seat.
      const shownKey =
        pinnedKey !== '' && routes.some((entry) => keyOf(entry) === pinnedKey)
          ? pinnedKey
          : pinnedKey !== ''
            ? '__unlisted__'
            : '__auto__'

      const groups = (() => {
        const grouped = new Map()
        const seen = new Set()
        for (const entry of routes) {
          // The honest list and the in-page scan can both contain the same
          // route; one `<option>` per provider+model is what the value key
          // assumes, so duplicates are dropped rather than shown twice.
          const key = keyOf(entry)
          if (seen.has(key)) continue
          seen.add(key)
          const label = entry.providerName || entry.provider
          const bucket = grouped.get(label)
          if (bucket === undefined) grouped.set(label, [entry])
          else bucket.push(entry)
        }
        return [...grouped.entries()]
      })()

      const select = h(
        'select',
        {
          className: 'dai-select',
          value: shownKey,
          disabled: busy,
          'aria-label': t('vision.title'),
          onChange: (event) => {
            if (event.target.value === '__auto__') commit(undefined)
            else if (event.target.value === '__unlisted__') return
            else commit(routeKeyOf(event.target.value))
          },
        },
        [
          h('option', { key: '__auto__', value: '__auto__' }, t('vision.auto')),
          pinnedKey !== ''
            ? h(
                'option',
                { key: '__unlisted__', value: '__unlisted__' },
                t('vision.unlisted', { provider: pinnedProvider, model: pinnedModel }),
              )
            : null,
          ...groups.map(([label, entries]) =>
            h(
              'optgroup',
              { key: label, label },
              entries.map((entry) =>
                h(
                  'option',
                  { key: keyOf(entry), value: keyOf(entry) },
                  (entry.modelName === entry.model ? entry.model : entry.modelName + ' · ' + entry.model) +
                    (current !== null && entry.provider === current.provider && entry.model === current.model && !configured
                      ? ' ✓'
                      : ''),
                ),
              ),
            ),
          ),
        ],
      )

      const statusLine = (() => {
        if (story === undefined) return h('div', { className: 'dai-note' }, t('vision.loading'))
        if (story.ok !== true) {
          // The host route failed (typically a 401 once the GUI's session token
          // went stale). If the in-page scan found the same directory anyway the
          // control is still fully usable, so say so instead of parking an error
          // above an empty dropdown — that error is what looked like a freeze.
          if (routes.length > 0) {
            return h(
              'div',
              { className: 'dai-note' },
              t('vision.localRoutes', { count: String(routes.length) }) +
                (configured
                  ? ' · ' + t('vision.pinned', { provider: pinnedProvider, model: pinnedModel })
                  : ''),
            )
          }
          return h('div', { className: 'dai-error' }, t('vision.error', { message: story.message || '' }))
        }
        if (!bridgeOn) return h('div', { className: 'dai-note' }, t('vision.off'))
        if (!configured && current !== null) {
          const label =
            current.modelName === current.model ? current.model : (current.modelName || '') + ' · ' + current.model
          return h('div', { className: 'dai-note' }, t('vision.autoPicked', { model: label }))
        }
        if (!configured && current === null) return h('div', { className: 'dai-note' }, t('vision.autoEmpty'))
        if (configured && current === null) return h('div', { className: 'dai-note' }, t('vision.noRoute'))
        return null
      })()

      const noticeNode =
        notice === undefined
          ? null
          : h('div', { className: notice.kind === 'ok' ? 'dai-ok' : 'dai-error' }, notice.text)

      return h('div', { className: 'dai-field' }, [
        h('div', { key: 'head' }, [
          h('div', { key: 'title', className: 'dai-title' }, t('vision.title')),
          h('div', { key: 'desc', className: 'dai-desc' }, t('vision.description')),
        ]),
        h('div', { key: 'select', className: 'dai-control' }, select),
        statusLine,
        noticeNode,
      ])
    }

    /** Human-readable text for a thrown value. */
    function messageOf(error) {
      return error instanceof Error ? error.message : String(error)
    }

    /**
     * The selector: a grouped dropdown over the models this install has
     * configured. There is deliberately no free-text box — a hand-typed name
     * cannot carry the endpoint and credential reference that the request needs,
     * so it would silently keep talking to whatever address was there before.
     *
     * @param props - `t` (translate), `api` (this plugin's settings face),
     *   `layout` (`page` for the row's own configuration page, `row` for the
     *   General-settings row, which draws its own label and value).
     */
    function ModelControl(props) {
      const t = props.t
      const api = props.api
      const layout = props.layout
      const initial = api.read()
      const [models, setModels] = React.useState([])
      const [model, setModel] = React.useState(initial.model)
      const [baseURL, setBaseURL] = React.useState(initial.baseURL)
      const [reading, setReading] = React.useState(true)
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState(undefined)

      React.useEffect(() => {
        let alive = true
        const reload = () => {
          api
            .loadModels()
            .then((found) => {
              if (!alive) return
              setModels(found)
              setReading(false)
            })
            .catch(() => {
              if (alive) setReading(false)
            })
        }
        reload()
        const off = api.subscribe(() => {
          const next = api.read()
          setModel(next.model)
          setBaseURL(next.baseURL)
        })
        const offCatalog =
          typeof api.onCatalogChanged === 'function' ? api.onCatalogChanged(reload) : () => {}
        return () => {
          alive = false
          if (typeof off === 'function') off()
          if (typeof offCatalog === 'function') offCatalog()
        }
      }, [api])

      /**
       * The catalog entry the current value names, when the catalog lists it.
       * The same model id can sit behind several providers, so an entry whose
       * endpoint matches the one already configured wins — that is the provider
       * the stored value came from.
       */
      const picked = React.useMemo(() => {
        const candidates = models.filter((entry) => entry.id === model)
        if (candidates.length === 0) return undefined
        return candidates.find((entry) => entry.baseURL !== '' && entry.baseURL === baseURL) ?? candidates[0]
      }, [models, model, baseURL])

      /**
       * Save the whole selection. Passing the catalog entry (not just its id)
       * is what carries the endpoint and credential reference along, so the
       * address shown below is the one the next request will actually use.
       */
      const commit = React.useCallback(
        (entry) => {
          setBusy(true)
          setNotice(undefined)
          const nextModel = entry === undefined ? '' : entry.id
          const nextBase = entry === undefined || entry.baseURL === '' ? baseURL : entry.baseURL
          api
            .writeSelection(entry)
            .then((result) => {
              if (result.ok) {
                setModel(nextModel)
                setBaseURL(nextBase)
                setNotice({ kind: 'ok', text: t('field.saved') })
              } else {
                setNotice({ kind: 'error', text: t('field.saveFailed', { message: result.message }) })
              }
            })
            .catch((error) => setNotice({ kind: 'error', text: t('field.saveFailed', { message: messageOf(error) }) }))
            .then(() => setBusy(false))
        },
        [api, t, baseURL],
      )

      /** Catalog order, grouped by provider; the live value is never dropped. */
      const groups = React.useMemo(() => {
        const list = models.slice()
        if (model !== '' && !list.some((entry) => entry.id === model)) {
          list.unshift({ provider: '', id: model, name: model, group: t('field.unlisted'), baseURL: '', apiKeyEnv: '' })
        }
        const grouped = new Map()
        for (const entry of list) {
          const key = entry.group || t('field.other')
          const bucket = grouped.get(key)
          if (bucket === undefined) grouped.set(key, [entry])
          else bucket.push(entry)
        }
        return [...grouped.entries()]
      }, [models, model, t])

      /**
       * One option per `provider + model`, because the same model id can be
       * served by several providers at different endpoints — that is precisely
       * the case this control exists to get right. The persisted config holds
       * only the model id, so the selected key is resolved back from the first
       * catalog entry that names it.
       */
      const keyOf = (entry) => (entry.provider || '') + '\u0000' + entry.id
      const selectedKey = picked === undefined ? (model === '' ? '' : '\u0000' + model) : keyOf(picked)
      const entryOfKey = (key) => {
        if (key === '') return undefined
        const found = models.find((entry) => keyOf(entry) === key)
        return found === undefined ? { provider: '', id: model, name: model, baseURL: '', apiKeyEnv: '' } : found
      }

      const select = h(
        'select',
        {
          className: 'dai-select',
          value: selectedKey,
          disabled: busy,
          'aria-label': t('field.title'),
          onChange: (event) => commit(entryOfKey(event.target.value)),
        },
        [
          h('option', { key: '__default__', value: '' }, t('field.default')),
          ...groups.map(([label, entries]) =>
            h(
              'optgroup',
              { key: label, label },
              entries.map((entry) =>
                h(
                  'option',
                  { key: keyOf(entry), value: keyOf(entry) },
                  entry.name === entry.id ? entry.id : entry.name + ' · ' + entry.id,
                ),
              ),
            ),
          ),
        ],
      )

      const noticeNode =
        notice === undefined
          ? null
          : h('div', { className: notice.kind === 'ok' ? 'dai-ok' : 'dai-error' }, notice.text)

      /**
       * Where the next request will actually go.
       *
       * The selected model's own provider endpoint wins, because picking a model
       * is what picks the route; the plugin's own `baseURL` is only the fallback
       * for a provider that declares no endpoint of its own (the adapter then
       * resolves one) or for a value the catalog does not list. Either way this
       * line is read out of the live settings mirror, never hard-coded.
       */
      const endpointLine = (() => {
        if (picked !== undefined && picked.baseURL !== '') {
          return h('div', { key: 'endpoint', className: 'dai-hint' }, t('field.endpoint') + ': ' + picked.baseURL)
        }
        if (baseURL === '') return null
        if (picked !== undefined && picked.provider !== '') {
          return h(
            'div',
            { key: 'endpoint', className: 'dai-hint' },
            t('field.endpoint') + ': ' + baseURL + ' — ' + t('field.endpointFallback', { provider: picked.provider }),
          )
        }
        return h('div', { key: 'endpoint', className: 'dai-hint' }, t('field.endpoint') + ': ' + baseURL)
      })()

      /** Only the full page has room for a reset affordance. */
      const extras =
        layout === 'row' || model === ''
          ? null
          : h('div', { className: 'dai-control' }, [
              h(
                'button',
                {
                  key: 'reset',
                  type: 'button',
                  className: 'dai-btn',
                  disabled: busy,
                  onClick: () => commit(undefined),
                },
                t('field.reset'),
              ),
            ])

      const status =
        layout === 'row'
          ? noticeNode
          : h('div', { className: 'dai-field' }, [
              reading
                ? h('div', { key: 'reading', className: 'dai-note' }, t('field.loading'))
                : models.length === 0
                  ? h('div', { key: 'empty', className: 'dai-note' }, t('field.empty'))
                  : null,
              noticeNode,
              endpointLine,
            ])

      if (layout === 'row') {
        return h('div', { className: 'dai-row' }, [
          h('div', { key: 'main', className: 'dai-rowMain' }, [
            h('div', { key: 'title', className: 'dai-title' }, t('row.title')),
            h('div', { key: 'desc', className: 'dai-desc' }, t('row.description')),
            status,
          ]),
          h('div', { key: 'control', className: 'dai-control' }, select),
        ])
      }

      return h('div', { className: layout === 'section' ? 'dai-field dai-fieldSection' : 'dai-field' }, [
        layout === 'section'
          ? null
          : h('div', { key: 'head' }, [
              h('div', { key: 'title', className: 'dai-title' }, t('field.title')),
              h('div', { key: 'desc', className: 'dai-desc' }, t('field.description')),
            ]),
        h('div', { key: 'select', className: 'dai-control' }, select),
        extras,
        status,
      ])
    }

    /** Media types the platform's image loader accepts; anything else is not renderable. */
    const IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

    /** A positive integer — the same check the shipped image view performs. */
    function positiveInt(value) {
      return typeof value === 'number' && Number.isInteger(value) && value > 0
    }

    /**
     * Collect the image references out of a finished tool result.
     *
     * The host writes the very same entry shape that the shipped `read_image` view
     * validates and then hands to `loadImage`, so we re-validate it here: a
     * malformed reference must degrade to text, never to a broken `<img>`.
     * @param content - the result node's `content` blocks.
     */
    function imageRefsOf(content) {
      if (!Array.isArray(content)) return []
      const refs = []
      for (const block of content) {
        if (!block || block.type !== 'image') continue
        const ref = block.attachment
        if (!ref || typeof ref.attachmentId !== 'string' || ref.attachmentId === '') continue
        if (!IMAGE_MEDIA_TYPES.includes(ref.mediaType)) continue
        if (!positiveInt(ref.bytes) || !positiveInt(ref.width) || !positiveInt(ref.height)) continue
        refs.push(ref)
      }
      return refs
    }

    /** Every well-formed text block of a result, joined. */
    function textOf(content) {
      if (!Array.isArray(content)) return ''
      const parts = []
      for (const block of content) {
        if (block && block.type === 'text' && typeof block.text === 'string' && block.text !== '') parts.push(block.text)
      }
      return parts.join('\n').trim()
    }

    /**
     * One image, loaded through the platform's own attachment loader.
     *
     * `load(attachment)` resolves to a displayable URL, and the loader carries a
     * synchronous `peek` for an already-cached attachment — using it first keeps a
     * re-render from flashing a placeholder over an image that is already there.
     */
    function GeneratedImage(props) {
      const { attachment, load, t } = props
      const [url, setUrl] = React.useState(() => {
        if (typeof load.peek !== 'function') return null
        try {
          return load.peek(attachment) || null
        } catch {
          return null
        }
      })
      const [failed, setFailed] = React.useState(false)

      React.useEffect(() => {
        if (url !== null || failed) return undefined
        let live = true
        Promise.resolve(load(attachment)).then(
          (next) => {
            if (live) setUrl(next)
          },
          () => {
            if (live) setFailed(true)
          },
        )
        return () => {
          live = false
        }
      }, [attachment, load, url, failed])

      const state = failed ? t('image.unavailable') : t('image.loading')
      return h(
        'div',
        { className: 'dai-img' },
        url === null
          ? h('div', { className: 'dai-imgState' }, state)
          : h('img', { className: 'dai-imgEl', src: url, alt: t('image.alt') }),
      )
    }

    /**
     * Collect this turn's finished `generate_image` results, in call order.
     *
     * A completed Turn folds its Tool rows into the 「已完成」 disclosure
     * (`TURN_PROCESS_INDEPENDENT_KINDS` excludes `tool-call`, so such a row is a
     * process member and hides while the group is shut). The Turn-level
     * `conversation.chat.turnTail` seat is NOT a process member, so a card placed
     * there stays visible — that is the whole reason this second seat exists.
     *
     * The Turn's own nodes are read straight out of the Chat snapshot, exactly as
     * the shipped turn-tail view and the shipped AgentTeams turn card do, because
     * this seat is not handed the Tool row's `loadImage`/`block` owner props.
     *
     * A `tool-call` Chat node carries `data.root`, the *projected* Tool block
     * (`{...root, subCalls}`): `root.kind === 'tool-result'` once the call
     * settled, and a `{phase:'start'}` object while it is still running.
     *
     * @param nodes - the Chat node store (`useChat((value) => value.nodes)`).
     * @param locations - the Chat Location index (`useChat((value) => value.locations)`).
     * @param turn - the closing Turn number, or null.
     */
    function turnImages(nodes, locations, turn) {
      if (turn === null || !nodes || !locations) return []
      if (typeof nodes.get !== 'function' || typeof locations.getTurn !== 'function') return []
      const keys = locations.getTurn(turn)
      if (!Array.isArray(keys) || keys.length === 0) return []

      // A replayed window can hold the result without its `tool/call` sibling, so
      // `call` is `null` and only the callId identifies the tool. Index the turn's
      // calls first so those results still match.
      const names = new Map()
      for (const key of keys) {
        const node = nodes.get(key)
        const root = node && node.kind === 'tool-call' && node.data ? node.data.root : undefined
        if (!root || typeof root.callId !== 'string') continue
        if (typeof root.name === 'string') names.set(root.callId, root.name)
      }

      const found = []
      for (const key of keys) {
        const node = nodes.get(key)
        const root = node && node.kind === 'tool-call' && node.data ? node.data.root : undefined
        if (!root || root.kind !== 'tool-result') continue
        if (root.isError === true) continue
        const name = root.call && typeof root.call.name === 'string' ? root.call.name : names.get(root.callId)
        if (name !== TOOL_NAME) continue
        const refs = imageRefsOf(root.content)
        if (refs.length === 0) continue
        found.push({
          key: node.key,
          refs,
          path: root.meta && typeof root.meta.path === 'string' ? root.meta.path : '',
        })
      }
      return found
    }

    /** Stand-in store used only when the owner did not hand this seat `useChat`. */
    const NO_CHAT = { nodes: undefined, locations: undefined }

    /**
     * Build (once per Session) a loader that mirrors the shipped `loadImage`: an
     * async resolve plus a synchronous `peek`, both backed by `uiConversation`'s
     * per-Session URL cache. Caching the loader keeps its identity stable, so
     * `GeneratedImage`'s effect does not re-fire on every parent render.
     *
     * @param conversation - the `uiConversation` service.
     * @param sessionId - the owning Session.
     */
    const loaderCache = new Map()
    function loaderFor(conversation, sessionId) {
      const cached = loaderCache.get(sessionId)
      if (cached !== undefined && cached.conversation === conversation) return cached.load
      const fail = () => Promise.reject(new Error('uiConversation.imageUrl is unavailable'))
      const load = (attachment) =>
        typeof conversation.imageUrl === 'function' ? conversation.imageUrl(sessionId, attachment) : fail()
      load.peek = (attachment) => {
        if (typeof conversation.peekImageUrl !== 'function') return undefined
        try {
          return conversation.peekImageUrl(sessionId, attachment)
        } catch {
          return undefined
        }
      }
      loaderCache.set(sessionId, { conversation, load })
      return load
    }

    /**
     * The `conversation.chat.turnTail` card: this turn's pictures, outside the fold.
     *
     * `loadImage` is not an owner prop here, so the URL comes from the
     * `uiConversation` service by session id. That service face is the same one
     * the shipped Chat owner wires into `loadImage`, so the two seats share one
     * cache and never read the attachment bytes twice.
     *
     * Both subscriptions select a stable sub-object of the snapshot and the
     * derived list is memoized. A selector that returned a fresh array would make
     * `useSyncExternalStore` re-render forever, since it compares with `Object.is`.
     *
     * @param props - owner props `turn`, `seq`, `openFile`; standard `useChat`,
     *   `sessionId`; and this plugin's `t` and `load`.
     */
    function GeneratedImagesTail(props) {
      const t = props.t
      const turn = props.turn
      const load = props.load
      const openFile = props.openFile
      const useChat = typeof props.useChat === 'function' ? props.useChat : (select) => select(NO_CHAT)
      const turnNumber = turn && typeof turn.turn === 'number' ? turn.turn : null
      const nodes = useChat((snapshot) => snapshot.nodes)
      const locations = useChat((snapshot) => snapshot.locations)
      const images = React.useMemo(() => turnImages(nodes, locations, turnNumber), [nodes, locations, turnNumber])
      const [openError, setOpenError] = React.useState(null)
      // This seat exists to put the picture where the fold cannot reach it, and
      // the fold is what a COMPLETED Turn does. The shipped AgentTeams card gates
      // the same way; a Turn whose result is still streaming belongs in the Tool
      // row above, which is not folded while it runs.
      if (turn === undefined || turn.status !== 'closed' || images.length === 0) return null

      const children = []
      for (const entry of images) {
        for (let index = 0; index < entry.refs.length; index++) {
          children.push(h(GeneratedImage, { key: entry.key + '-' + index, attachment: entry.refs[index], load, t }))
        }
      }
      const paths = images.map((entry) => entry.path).filter((path) => path !== '')
      const links = []
      if (paths.length > 0 && typeof openFile === 'function') {
        for (const path of paths) {
          links.push(
            h(
              'button',
              {
                key: 'open-' + path,
                type: 'button',
                className: 'dai-link',
                onClick: () => {
                  try {
                    Promise.resolve(openFile(path)).catch((error) => setOpenError(messageOf(error)))
                  } catch (error) {
                    setOpenError(messageOf(error))
                  }
                },
              },
              t('image.open'),
            ),
          )
        }
      }
      if (openError !== null) links.push(h('span', { key: 'openError', className: 'dai-genError' }, t('image.openFailed', { message: openError })))

      return h('div', { className: 'dai-tail' }, [
        h('div', { key: 'head', className: 'dai-genHead' }, t('image.tailTitle')),
        h('div', { key: 'body', className: 'dai-genBody' }, children),
        links.length === 0 ? null : h('div', { key: 'links', className: 'dai-genLinks' }, links),
      ])
    }

    /**
     * The `tool.call.toolview` view for this plugin's own tool, dispatched by the
     * wire name `generate_image`.
     *
     * Why this seat is required rather than nice to have: the shipped generic row
     * only promotes a tool result to a picture when the tool is literally named
     * `read_image` **and** its output text matches the `<path>/<type>image</type>/
     * <content>` envelope. Our tool has a different name, so the shipped path
     * flattens the whole result to JSON and the user reads a file path instead of
     * seeing the picture. Registering this key draws the image here.
     *
     * `tool.call.images` is deliberately NOT reused: a child slot may be declared
     * by exactly one entry and a second declaration throws at load. Rendering the
     * `<img>` directly needs no child slot and no session scope adapter.
     *
     * @param props - the owner props: `phase`, `block`, `loadImage`, `openFile`,
     *   `t`, `cwd`.
     */
    function GenerateImageRow(props) {
      const t = props.t || props.fallbackT
      const result = props.phase === 'result' ? props.block : null
      const load = props.loadImage
      const openFile = props.openFile
      const [openError, setOpenError] = React.useState(null)
      const failed = Boolean(result && result.isError)
      const text = result ? textOf(result.content) : ''
      // `result` is null while the call is still running. Every other read is
      // guarded by `result ?` / `result &&`; this one must be too, or the very
      // first render (phase 'start') throws and the seat is retired.
      const refs = result === null || failed || load === undefined ? [] : imageRefsOf(result.content)
      const path =
        result && result.meta && typeof result.meta.path === 'string' && result.meta.path !== '' ? result.meta.path : ''

      const children = [
        h(
          'div',
          { key: 'head', className: 'dai-genHead' },
          result === null ? t('image.generating') : failed ? t('image.failed') : t('image.title'),
        ),
      ]

      if (refs.length > 0) {
        children.push(
          h(
            'div',
            { key: 'body', className: 'dai-genBody' },
            refs.map((ref, index) => h(GeneratedImage, { key: 'image-' + index, attachment: ref, load, t })),
          ),
        )
      } else if (text === '') {
        const label = result === null ? t('image.generating') : failed ? t('image.failed') : t('image.empty')
        children.push(
          h('div', { key: 'body', className: 'dai-genBody' }, h('div', { className: 'dai-img' }, h('div', { className: 'dai-imgState' }, label))),
        )
      }

      if (text !== '') {
        children.push(h('div', { key: 'text', className: failed ? 'dai-genError' : 'dai-genMeta' }, text))
      }
      // The path is a fallback for when nothing could be drawn; the openable link
      // below is the real affordance and is offered whenever the tool named a file.
      if (path !== '' && refs.length === 0) children.push(h('div', { key: 'path', className: 'dai-genMeta' }, path))

      // "Open file": the owner hands us `openFile`, the same callback the shipped
      // tool row turns into its summary link. It routes an absolute path through
      // `dsh-resource://file/session/<sessionId>/<path>` and opens the sidebar
      // viewer, which knows how to render an image — so the picture is reachable
      // even while its inline preview is still loading.
      if (path !== '' && typeof openFile === 'function') {
        children.push(
          h(
            'div',
            { key: 'links', className: 'dai-genLinks' },
            h(
              'button',
              {
                type: 'button',
                className: 'dai-link',
                onClick: () => {
                  try {
                    Promise.resolve(openFile(path)).catch((error) => setOpenError(messageOf(error)))
                  } catch (error) {
                    setOpenError(messageOf(error))
                  }
                },
              },
              t('image.open'),
            ),
            openError === null ? null : h('span', { className: 'dai-genError' }, t('image.openFailed', { message: openError })),
          ),
        )
      }

      return h('div', { className: 'dai-gen' }, children)
    }

    /**
     * This plugin's own seat in the settings navigation, next to 通用设置.
     *
     * `settings.section` is a root-scope list slot: the shell maps every
     * registration to a nav row (ordering by `order`) and renders the component
     * into the content column when that row is selected. The component owns its
     * whole panel — the owner props carry only `close` — which is exactly how the
     * third-party `bili` and `xmanrui-dsh-im` seats are built. No icon API is
     * needed: the shell falls back to the settings gear for an unknown id.
     *
     * @param props - `t` (translate), `api` (this plugin's settings face),
     *   `close` (leave the settings dialog).
     */
    function SettingsSection(props) {
      const t = props.t
      return h('div', { className: 'dai-section' }, [
        h('div', { key: 'title', className: 'dai-title' }, t('section.title')),
        h('div', { key: 'desc', className: 'dai-desc' }, t('section.description')),
        h(ModelControl, { key: 'control', t, api: props.api, layout: 'section' }),
        h(VisionControl, { key: 'vision', t, api: props.api }),
      ])
    }

    /**
     * Plugin body: dictionaries, then the seats. `ctx.slots.inject` waits for
     * each seat's declaration, so no version check is needed — a host without a
     * seat simply never runs that registration.
     * @param ctx - client root context.
     */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-auto-image: dictionaries')
      const t = ctx.locale.bind(NS)
      let modelsScope
      // Older hosts do not publish remote.models. Waiting in a child scope
      // keeps it from becoming a hard dependency of all the client slots.
      ctx.inject(['remote', 'remote.models'], (scope) => {
        modelsScope = scope
        scope.effect(() => () => { modelsScope = undefined })
      })
      const api = createApi(ctx, () => modelsScope?.remote?.models)

      ctx.slots.inject('tool.call.toolview', () =>
        ctx.slots.register({ name: 'tool.call.toolview', key: TOOL_NAME, locale: NS }, (ownerProps) =>
          h(GenerateImageRow, Object.assign({}, ownerProps || {}, { fallbackT: t })),
        ),
      )

      // The picture has to survive the Turn's process fold: a completed Turn
      // collapses its Tool rows into 「已完成」 by default, which hides the row
      // above. `conversation.chat.turnTail` is a Turn-level list seat that is NOT
      // a process member, so a card there stays in the transcript. The owner does
      // not hand this seat `loadImage`, but it does hand the standard `sessionId`
      // and `useChat`, which is everything the card needs.
      ctx.slots.inject('conversation.chat.turnTail', () =>
        ctx.slots.register(
          { name: 'conversation.chat.turnTail', id: 'dsh-auto-image-images', order: 60, locale: NS },
          (ownerProps) => {
            const sessionId = ownerProps && ownerProps.sessionId
            if (typeof sessionId !== 'string' || sessionId === '') return null
            const conversation = ctx.uiConversation
            if (conversation === undefined) return null
            return h(GeneratedImagesTail, Object.assign({}, ownerProps, { t, load: loaderFor(conversation, sessionId) }))
          },
        ),
      )

      ctx.slots.inject('plugins.row.config', () =>
        ctx.slots.register({ name: 'plugins.row.config', key: ROW_KEY, locale: NS }, (ownerProps) => {
          if (ownerProps && ownerProps.view === 'summary') {
            const current = api.read().model
            return t('summary', { model: current === '' ? 'image-01' : current })
          }
          return h(ModelControl, { t, api, layout: 'page' })
        }),
      )

      ctx.slots.inject('settings.section', () =>
        ctx.slots.register(
          { name: 'settings.section', id: 'dsh-auto-image', order: 22, label: () => t('nav'), locale: NS },
          (ownerProps) => h(SettingsSection, Object.assign({}, ownerProps || {}, { t, api })),
        ),
      )
    }

    module.exports.apply = apply
    /**
     * Hard dependencies only: the seats, translation, the settings face, and the
     * two remote namespaces this page reads the model directory and the provider
     * profiles from. Both are declared because activation order is not
     * constrained — reading a namespace that was never injected is what would
     * silently leave the endpoint line empty.
     */
    module.exports.inject = [
      'slots',
      'locale',
      'uiConversation',
      'remote',
      'remote.session',
      'remote.llm',
      'remote.settings',
      'configForms',
    ]
    return module.exports
  },
})
