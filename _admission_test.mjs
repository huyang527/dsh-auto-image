// Offline acceptance tests for dsh-auto-image 1.5.0 admission patch + image relay.
//
// Run:  node _admission_test.mjs
//
// Assertion groups:
//   1. module shape (apply/Config/inject surface, no adapter surface)
//   2. admission patch installed exactly once per llm (ADMISSION_MARK symbol)
//   3. public resolveModelInfo fakes 'image' for text-only models ONLY when
//      visionBridge!==false AND a vision route exists (auto-picked or explicit)
//   4. relay conversion decisions use the PRISTINE resolver (patched public
//      view never fools the relay); bridgeModels forces conversion by bare id
//   5. passthrough paths never mutate untouched content
//
// Every scenario applies the plugin to a FRESH llm+scope+ctx pair, because
// live() snapshots rawConfig at apply time and chooseVision memoizes per apply.

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { runInNewContext } from 'node:vm'

// The saved vision selection takes precedence over the fixture's config.
// Never let a developer's desktop selection influence these tests.
const testHome = mkdtempSync(join(tmpdir(), 'dsh-auto-image-test-'))
process.env.DSH_HOME = testHome
process.on('exit', () => rmSync(testHome, { recursive: true, force: true }))

const here = dirname(fileURLToPath(import.meta.url))
const mod = await import('file:///' + join(here, 'index.js').replace(/\\/g, '/'))

let passed = 0
let failed = 0
function assert(cond, label) {
  if (cond) {
    passed += 1
    console.log(`  ok   ${label}`)
  } else {
    failed += 1
    console.log(`  FAIL ${label}`)
  }
}
function section(name) {
  console.log(`\n# ${name}`)
}

const ADMISSION_DESC = 'dsh-auto-image:admission-patch'
const BRIDGE_MARK = 'dsh-auto-image bridge:'

function makeModelInfo(id, modalities) {
  return { id, displayName: id, contextWindow: 65536, inputModalities: modalities }
}

const DEFAULT_PROVIDERS = {
  textco: { 'text-only-1': ['text'] },
  visionco: { 'vision-1': ['image'] },
}
const NO_VISION_PROVIDERS = {
  textco: { 'text-only-1': ['text'] },
}

function makeLlm(providers) {
  const llm = {
    dispatched: [],
    resolveModelInfo(provider, model) {
      const table = providers[provider]
      if (!table || !(model in table)) throw new Error(`unknown model ${provider}/${model}`)
      return makeModelInfo(model, table[model])
    },
    listProviders() {
      return Object.keys(providers).map((id) => ({ id }))
    },
    async listModels(providerId) {
      return Object.keys(providers[providerId] ?? {}).map((id) => ({ id }))
    },
    registerAdapter() {
      throw new Error('registerAdapter must never be called')
    },
    async *stream(request) {
      llm.dispatched.push(request)
      if (request.provider === 'visionco' && request.model === 'vision-1') {
        yield { type: 'text-delta', text: 'a picture of a cat' }
      }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  return llm
}

function makeScope(llm, listeners, events) {
  return {
    llm,
    // describeImage does ctx.llm.stream(...); readOne does ctx.attachments.readImage(...)
    attachments: {
      async readImage(ref) {
        return {
          data: Buffer.from('x'),
          ref: {
            attachmentId: ref?.attachmentId ?? 'a1',
            mediaType: 'image/png',
            bytes: 1,
            width: 1,
            height: 1,
          },
        }
      },
      async saveImage({ data, mediaType, name }) {
        return { attachmentId: 'generated-test', bytes: data.byteLength, mediaType, name, width: 1, height: 1 }
      },
    },
    get(name) {
      return name === 'llm' ? llm : undefined
    },
    on(name, handler) {
      ;(name === 'llm/stream' ? listeners : events).push(handler)
    },
    async emit() {},
  }
}

function makeCtx(scope, sinks, visionSinks) {
  return {
    inject(names, fn) {
      if (Array.isArray(names) && names.includes('llm')) fn(scope)
    },
    on() {},
    effect(fn) {
      fn()
    },
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    tools: { register(tool) { sinks.tools.push(tool) } },
    attachments: scope.attachments,
    credentials: {
      async get() { return { value: 'k' } },
      async resolve() { return { value: 'k' } },
    },
    systemPrompt: { section(s) { sinks.sections.push(s) } },
    get(name) { return name === 'attachments' ? scope.attachments : undefined },
    webServer: {
      register(route) {
        visionSinks.routes.push(route)
        return () => {}
      },
    },
  }
}

const baseConfig = {
  enabled: true,
  baseURL: 'https://example.invalid/v1',
  apiKeyEnv: 'IMAGE_API_KEY',
  model: 'image-01',
  size: '1024x1024',
  quality: 'medium',
  extraParams: {},
  outputDir: join(testHome, 'images'),
  autoInvoke: true,
  timeoutMs: 120000,
  visionBridge: true,
  visionModel: '',
  visionProvider: '',
  bridgeModels: '',
  visionTimeoutMs: 120000,
  bridgeMaxImages: 4,
}
const withConfig = (overrides = {}) => ({ ...baseConfig, ...overrides })

async function setup(overrides = {}, providers = DEFAULT_PROVIDERS) {
  const llm = makeLlm(providers)
  const listeners = []
  const events = []
  const sinks = { tools: [], sections: [] }
  const visionSinks = { routes: [] }
  const scope = makeScope(llm, listeners, events)
  const ctx = makeCtx(scope, sinks, visionSinks)
  mod.apply(ctx, withConfig(overrides))
  return { llm, listeners, events, sinks, visionSinks }
}

// Drive the captured llm/stream listener exactly like the host would:
// call listener(request, next) and drain the returned generator to completion.
// next() (called with no args by the relay) delegates to the raw llm.stream.
async function drive(listeners, request, llm) {
  assert(listeners.length === 1, 'exactly one llm/stream listener registered')
  const listener = listeners[0]
  const next = async function* () {
    yield* llm.stream(request)
  }
  const chunks = []
  for await (const chunk of listener(request, next)) chunks.push(chunk)
  return chunks
}

const imageBlock = () => ({
  type: 'image',
  attachment: { attachmentId: 'a1', mediaType: 'image/png', bytes: 1, width: 1, height: 1 },
})
const pictureRequest = (provider, model) => ({
  provider,
  model,
  messages: [
    { role: 'user', content: [{ type: 'text', text: 'what is this?' }, imageBlock()] },
  ],
})
const contentHasImage = (request) =>
  request.messages.some((m) => Array.isArray(m.content) && m.content.some((b) => b.type === 'image'))
const flatText = (request) => JSON.stringify(request.messages)

// ---------------------------------------------------------------- 1. shape

section('module shape')
assert(typeof mod.apply === 'function', 'exports apply()')
assert(typeof mod.Config !== 'undefined', 'exports Config (schemastery object)')
assert(!('registerAdapter' in mod), 'does not export registerAdapter')
assert(Array.isArray(mod.inject) && !mod.inject.includes('llm'), 'inject declares only service deps (never llm)')

// ------------------------------------------------- 2. patch installed once

section('admission patch installed')
{
  const { llm, listeners } = await setup()
  assert(typeof llm.resolveModelInfo === 'function', 'resolveModelInfo still callable after patch')
  const marked = Object.getOwnPropertySymbols(llm.resolveModelInfo).some(
    (s) => s.description === ADMISSION_DESC,
  )
  assert(marked, `patched resolveModelInfo carries ${ADMISSION_DESC} symbol`)
  assert(listeners.length === 1, 'llm/stream relay listener registered')
}

// --------------------------- 3. public gate: fake only when a route exists

section('public gate faked for text-only model when bridge route exists')
{
  const { llm } = await setup()
  const info = await llm.resolveModelInfo('textco', 'text-only-1')
  assert(
    Array.isArray(info.inputModalities) && info.inputModalities.includes('image'),
    'patched public view reports image support for text-only-1',
  )
  const pristine = makeLlm(DEFAULT_PROVIDERS)
  const real = pristine.resolveModelInfo('textco', 'text-only-1')
  assert(
    Array.isArray(real.inputModalities) && !real.inputModalities.includes('image'),
    'pristine table still reports text-only for text-only-1',
  )
}

section('vision model modalities untouched')
{
  const { llm } = await setup()
  const info = await llm.resolveModelInfo('visionco', 'vision-1')
  assert(
    info.inputModalities.length === 1 && info.inputModalities[0] === 'image',
    'vision-1 keeps exactly [image] (no duplicate append)',
  )
}

section('visionBridge:false stays honest')
{
  const { llm } = await setup({ visionBridge: false })
  const info = await llm.resolveModelInfo('textco', 'text-only-1')
  assert(!info.inputModalities.includes('image'), 'no image faked when visionBridge disabled')
}

section('no vision route stays honest')
{
  const { llm } = await setup({}, NO_VISION_PROVIDERS)
  const info = await llm.resolveModelInfo('textco', 'text-only-1')
  assert(!info.inputModalities.includes('image'), 'no image faked when no provider has an image model')
}

section('explicit visionProvider is trusted without scanning')
{
  const { llm } = await setup({ visionProvider: 'nowhere', visionModel: 'nope' })
  const info = await llm.resolveModelInfo('textco', 'text-only-1')
  assert(info.inputModalities.includes('image'), 'explicit (even unknown) vision route still fakes image')
}

section('unknown model error propagates')
{
  const { llm } = await setup()
  let rejected = false
  try {
    await llm.resolveModelInfo('textco', 'missing')
  } catch {
    rejected = true
  }
  assert(rejected, 'patched resolveModelInfo rejects unknown models')
}

// --------------------- 4. relay: pristine decisions + forced bridgeModels

section('relay converts image for text-only model (pristine resolver decides)')
{
  const { llm, listeners } = await setup()
  const request = pictureRequest('textco', 'text-only-1')
  await drive(listeners, request, llm)
  assert(llm.dispatched.length === 2, 'two dispatches: describe call + converted re-issue')
  const [describeCall, converted] = llm.dispatched
  assert(
    describeCall.provider === 'visionco' && describeCall.model === 'vision-1',
    'describe call went to visionco/vision-1',
  )
  assert(contentHasImage(describeCall), 'describe call carried the image block')
  assert(!contentHasImage(converted), 'converted request carries no image block')
  assert(
    flatText(converted).includes(BRIDGE_MARK) && flatText(converted).includes('a picture of a cat'),
    'converted text embeds bridge mark + vision answer',
  )
  // If the relay had used the PATCHED public view, text-only-1 would look
  // vision-capable and no conversion would have happened. Two dispatches
  // prove the relay used the pristine resolver.
}

section('vision model passes through untouched (no describe call)')
{
  const { llm, listeners } = await setup()
  const request = pictureRequest('visionco', 'vision-1')
  await drive(listeners, request, llm)
  assert(llm.dispatched.length === 1, 'single dispatch via next()')
  assert(llm.dispatched[0] === request, 'original request object forwarded unchanged')
}

section('bridgeModels forces conversion of a vision model (bare id)')
{
  const { llm, listeners } = await setup({ bridgeModels: 'vision-1' })
  const request = pictureRequest('visionco', 'vision-1')
  await drive(listeners, request, llm)
  assert(llm.dispatched.length === 2, 'forced model is converted despite seeing images')
  const converted = llm.dispatched[1]
  assert(!contentHasImage(converted), 'forced conversion strips the image block')
  assert(flatText(converted).includes(BRIDGE_MARK), 'forced conversion embeds bridge text')
}

// ------------------------------------------------- 5. text-only passthrough

section('plain text conversation untouched')
{
  const { llm, listeners } = await setup()
  const request = {
    provider: 'textco',
    model: 'text-only-1',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
  }
  const snapshot = JSON.stringify(request.messages)
  await drive(listeners, request, llm)
  assert(llm.dispatched.length === 1, 'single dispatch')
  assert(JSON.stringify(llm.dispatched[0].messages) === snapshot, 'messages not rebuilt or mutated')
}

// --------------------------------------- 6. vision route (settings page API)

section('vision route serves the bridge story')
{
  const { visionSinks } = await setup()
  assert(visionSinks.routes.length === 1, 'exactly one webServer route registered')
  const route = visionSinks.routes[0]
  assert(route.kind === 'exact' && route.path === '/api/dsh-auto-image/vision', 'route is exact /api/dsh-auto-image/vision')

  const serve = async (headers = {}, remoteAddress = '127.0.0.1') => {
    const req = {
      method: 'GET',
      headers,
      socket: { remoteAddress },
    }
    let status = -1
    let body = ''
    const res = {
      writeHead(code) {
        status = code
      },
      end(payload) {
        body = payload
      },
    }
    await route.handler(req, res)
    return { status, body: JSON.parse(body) }
  }

  const good = await serve({ host: '127.0.0.1:19387' })
  assert(good.status === 200 && good.body.ok === true, 'loopback same-origin request returns 200 ok')
  assert(
    good.body.routes.length === 1 &&
      good.body.routes[0].provider === 'visionco' &&
      good.body.routes[0].model === 'vision-1',
    'routes list contains only the honestly vision-capable route',
  )
  assert(
    good.body.current !== null && good.body.current.provider === 'visionco' && good.body.current.model === 'vision-1',
    'current reports the auto-picked vision route',
  )
  assert(good.body.configured === false && good.body.auto === true, 'auto flag set when no explicit config')

  const lan = await serve({ host: '192.168.7.11:19387' })
  assert(lan.status === 403, 'non-loopback Host header refused')

  const proxied = await serve({ host: '127.0.0.1:19387', 'x-forwarded-for': '1.2.3.4' })
  assert(proxied.status === 403, 'forwarded request refused even from loopback socket')

  const crossSite = await serve({ host: '127.0.0.1:19387', 'sec-fetch-site': 'cross-site' })
  assert(crossSite.status === 403, 'cross-site browser marker refused')

  // Fresh apply with NO vision providers: the route must answer honestly
  // (null current, empty routes) instead of echoing the first block's llm.
  {
    const { visionSinks: bareSinks } = await setup({}, NO_VISION_PROVIDERS)
    const bareRoute = bareSinks.routes[0]
    let status = -1
    let body = ''
    const res = {
      writeHead(code) {
        status = code
      },
      end(payload) {
        body = payload
      },
    }
    await bareRoute.handler({ method: 'GET', headers: { host: '127.0.0.1:19387' }, socket: { remoteAddress: '127.0.0.1' } }, res)
    const parsed = JSON.parse(body)
    assert(
      status === 200 && parsed.ok === true && parsed.current === null && parsed.routes.length === 0,
      'no vision providers -> null current and empty routes (fresh apply)',
    )
  }
}

section('generate_image returns an inline attachment and saves a copy')
{
  const { sinks } = await setup()
  const tool = sinks.tools.find(({ name }) => name === 'generate_image')
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZf8AAAAASUVORK5CYII='
  const data = Buffer.from(png, 'base64')
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    assert(url === 'https://example.invalid/v1/images/generations' && init.method === 'POST', 'calls the configured generation endpoint')
    assert(JSON.parse(init.body).prompt === 'test image', 'sends the prompt to the endpoint')
    return Response.json({ data: [{ b64_json: png }] })
  }
  try {
    const result = await tool.execute({ prompt: 'test image' }, {})
    const blocks = tool.output.render({}, result)
    assert(readFileSync(result.path).equals(data), 'saves the returned image bytes')
    assert(blocks.some((block) => block.type === 'image' && block.attachment === result.image), 'renders an image attachment block')
  } finally {
    globalThis.fetch = originalFetch
  }
}

section('client model catalog supports both DSH namespaces')
{
  let plugin
  runInNewContext(readFileSync(join(here, 'client.js'), 'utf8'), {
    window: { __ModuleLoader__: { load({ factory }) {
      plugin = factory(() => ({ createElement: (_component, props) => props }))
    } } },
  })
  const catalog = (id) => ({ ok: true, value: { groups: [{ id: 'provider', models: [{ id }] }] } })
  const models = async (modern, legacy) => {
    let page
    const ctx = {
      effect(fn) { fn() },
      inject(_deps, fn) { if (modern) fn({ remote: { models: modern }, effect() {} }) },
      locale: { register() {}, bind() { return (key) => key } },
      remote: { session: legacy },
      slots: {
        inject(_name, fn) { fn() },
        register({ name }, render) { if (name === 'settings.section') page = render({}) },
      },
    }
    plugin.apply(ctx)
    return page.api.loadModels()
  }
  const legacy = { async modelCatalog() { return catalog('legacy') } }
  assert((await models({ async catalog() { return catalog('modern') } }, legacy))[0]?.id === 'modern', 'prefers remote.models.catalog on new hosts')
  assert((await models(undefined, legacy))[0]?.id === 'legacy', 'uses legacy catalog on 0.2 hosts')
  assert((await models({ async catalog() { return { ok: false } } }, legacy))[0]?.id === 'legacy', 'falls back when the new catalog fails')
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
