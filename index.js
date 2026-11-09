/**
 * dsh-auto-image — generate images from the conversation and show them inline.
 *
 * A prompt goes to an OpenAI-compatible `POST {baseURL}/images/generations`
 * endpoint; everything after that is shared with the rest of DSH:
 *   1. the bytes are saved through `ctx.attachments.saveImage`, which is what
 *      lets the card (and the session log) reference the image at all;
 *   2. a durable copy is written under `<DSH_HOME>/dsh-auto-image/images/`;
 *   3. the tool result carries `{ type: 'image', attachment }`, so the image
 *      renders in the conversation.
 *
 * The conversational model is told about the tool through
 * `ctx.systemPrompt.section`, so it calls `generate_image` on its own.
 *
 * A second, independent piece is request-level only: `role: 'tool'` pictures
 * are lifted into a synthetic user message right behind the tool result, because
 * the OpenAI-compatible upstreams behind this profile ignore an image nested in
 * `function_call_output`. See the note further down.
 *
 * The host half registers a raw ToolDefinition on purpose: it keeps the package
 * free of every `@deepseek-ai/*` runtime dependency except the schema library,
 * so it does not have to track the bundled runtime's internal helpers.
 * @module dsh-auto-image
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import z from '@deepseek-ai/schemastery'

/** Services this plugin needs before `apply` runs. */
export const inject = ['tools', 'attachments', 'credentials', 'systemPrompt', 'webServer']

/** Plugin configuration, editable from the Settings page while the host runs. */
export const Config = z.object({
  enabled: z
    .boolean()
    .description('Master switch. When off, the tool reports that image generation is disabled.')
    .default(true)
    .volatile(),
  baseURL: z
    .string()
    .description(
      'OpenAI-compatible API root; `/images/generations` is appended to it. Required. The Settings dropdown rewrites this together with `model` and `apiKeyEnv` so the address follows the chosen model.',
    )
    .default('')
    .volatile(),
  apiKeyEnv: z
    .string()
    .role('credential-ref')
    .description('Credential name resolved through ctx.credentials, then process.env. Kept in step with `model` by the Settings dropdown.')
    .default('IMAGE_API_KEY')
    .volatile(),
  model: z
    .string()
    .description('Image model to request, for example image-01 or gpt-image-2. Pick it in Settings to carry its provider endpoint along.')
    .default('image-01')
    .volatile(),
  size: z
    .string()
    .description('Requested image size, for example 1024x1024.')
    .default('1024x1024')
    .volatile(),
  quality: z
    .string()
    .description('Optional quality hint; an empty value omits the parameter entirely.')
    .default('')
    .volatile(),
  extraParams: z
    .string()
    .description('Optional JSON object merged into the request body for provider-specific fields.')
    .default('')
    .volatile(),
  outputDir: z
    .string()
    .description('Directory for durable copies, relative to DSH_HOME (or absolute).')
    .default('dsh-auto-image/images')
    .volatile(),
  autoInvoke: z
    .boolean()
    .description('Tell the model about generate_image through the system prompt.')
    .default(true)
    .volatile(),
  timeoutMs: z
    .number()
    .min(1000)
    .max(900000)
    .step(1)
    .description('Per-request timeout in milliseconds.')
    .default(180000)
    .volatile(),
  visionBridge: z
    .boolean()
    .description(
      'Let a model that cannot see pictures still answer about them: every picture in the request is described by a vision model first, and the description is sent to the model you selected.',
    )
    .default(true)
    .volatile(),
  visionModel: z
    .string()
    .description('Model that reads pictures for the bridge. Empty picks the first configured model that accepts images.')
    .default('')
    .volatile(),
  visionProvider: z
    .string()
    .description('Provider of visionModel. Empty searches every provider for it.')
    .default('')
    .volatile(),
  bridgeModels: z
    .string()
    .description(
      'Extra model ids to convert for, comma-separated, for a model that already declares image input but cannot really read one.',
    )
    .default('')
    .volatile(),
  visionTimeoutMs: z
    .number()
    .min(1000)
    .max(900000)
    .step(1)
    .description('How long one picture may take to read, in milliseconds.')
    .default(120000)
    .volatile(),
  bridgeMaxImages: z
    .number()
    .min(1)
    .max(16)
    .step(1)
    .description('Most pictures the bridge reads from a single request.')
    .default(4)
    .volatile(),
})

const MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

/**
 * A compiled (raw JSON Schema) description of `ImageAttachmentRef`, exactly as
 * `ctx.attachments.saveImage` returns it. `ctx.tools.register` validates
 * `output.schema` as raw JSON Schema, so `required` is a string array here
 * rather than the boolean form the authoring DSL uses.
 */
const IMAGE_VALUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['attachmentId', 'mediaType', 'bytes', 'width', 'height'],
  properties: {
    attachmentId: { type: 'string' },
    mediaType: { type: 'string', enum: MEDIA_TYPES },
    bytes: { type: 'integer' },
    width: { type: 'integer' },
    height: { type: 'integer' },
    name: { type: 'string' },
    originalDimensions: {
      type: 'object',
      additionalProperties: false,
      required: ['width', 'height'],
      properties: { width: { type: 'integer' }, height: { type: 'integer' } },
    },
  },
}

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['prompt', 'model', 'summary', 'path', 'image'],
  properties: {
    prompt: { type: 'string' },
    model: { type: 'string' },
    summary: { type: 'string' },
    path: { type: 'string' },
    source: { type: 'string', enum: ['b64_json', 'url'] },
    image: IMAGE_VALUE_SCHEMA,
  },
}

const PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    prompt: {
      type: 'string',
      description: 'What the picture should show. Be concrete: subject, style, lighting, composition.',
    },
    size: {
      type: 'string',
      description: 'Optional size override such as 1024x1024; defaults to the configured size.',
    },
    model: {
      type: 'string',
      description: 'Optional image model override; defaults to the configured model.',
    },
  },
  required: ['prompt'],
}

/** Detect an image media type from the leading bytes, mirroring the host sniff. */
function sniffMediaType(data) {
  const bytes = data
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61) return 'image/gif'
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp'
  return undefined
}

const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }

/** Join a configured directory onto DSH_HOME unless it is already absolute. */
function resolveOutputDir(configured) {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  const dir = configured.trim() || 'dsh-auto-image/images'
  return /^([A-Za-z]:[\\/]|[\\/])/.test(dir) ? dir : join(home, dir)
}

/**
 * The persisted vision pick, on the same shelf as the durable image copies.
 *
 * It is deliberately NOT the profile config: writing `visionProvider` through
 * the settings form needs a live form revision on the client and a writable
 * volatile namespace on the host, and on the desktop profile those writes were
 * refused while the UI reported nothing, so `configured` stayed false across
 * every restart. One small JSON file has no such dependency, and a stat on it
 * is cheaper than trusting a mirror that may never refresh.
 */
function createPickStore() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  const path = join(home, 'dsh-auto-image', 'vision.json')
  // `null` means "the file is not there". A NaN sentinel cannot do that job:
  // `Object.is(NaN, NaN)` is true, so a cleared pick would keep answering the
  // value that was just deleted.
  const cache = { stamp: null, value: null }
  const normalize = (value) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
    const provider = typeof value.provider === 'string' ? value.provider.trim() : ''
    const model = typeof value.model === 'string' ? value.model.trim() : ''
    return provider === '' || model === '' ? null : { provider, model }
  }
  return {
    path,
    read() {
      let stamp = null
      try {
        stamp = statSync(path).mtimeMs
      } catch {
        stamp = null
      }
      if (stamp !== cache.stamp) {
        let value = null
        if (stamp !== null) {
          try {
            value = normalize(JSON.parse(readFileSync(path, 'utf8'))?.pick)
          } catch {
            value = null
          }
        }
        cache.stamp = stamp
        cache.value = value
      }
      return cache.value
    },
    write(pick) {
      cache.stamp = null
      if (pick === null) {
        cache.value = null
        try {
          unlinkSync(path)
        } catch {
          /* already gone */
        }
        return
      }
      mkdirSync(dirname(path), { recursive: true })
      const staged = path + '.' + process.pid + '.tmp'
      writeFileSync(staged, JSON.stringify({ pick, savedAt: new Date().toISOString() }, null, 2) + '\n', 'utf8')
      renameSync(staged, path)
    },
  }
}

/** Read one small JSON request body; `undefined` when it is not valid JSON. */
async function readJsonBody(req, limit = 8192) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) return undefined
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (text === '') return {}
  try {
    const parsed = JSON.parse(text)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

/** Copy a resolved plugin config into plain data, unwrapping volatile refs. */
function plainConfig(value, seen = new Set()) {
  if (value === null || typeof value !== 'object') return value
  if (typeof value.get === 'function' && !Array.isArray(value)) return value.get()
  if (value instanceof Date) return value
  if (seen.has(value)) return undefined
  seen.add(value)
  if (Array.isArray(value)) return value.map((entry) => plainConfig(entry, seen))
  const out = {}
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'function') continue
    out[key] = plainConfig(entry, seen)
  }
  return out
}

/** Parse the optional provider-specific JSON fragment once per call. */
function parseExtraParams(raw) {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (text === '') return {}
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error(`extraParams is not valid JSON: ${error.message}`)
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('extraParams must be a JSON object')
  }
  return parsed
}

/** Resolve the API key through the credential store, then the environment. */
async function resolveApiKey(ctx, name) {
  const ref = typeof name === 'string' ? name.trim() : ''
  if (ref !== '') {
    try {
      const resolved = await ctx.credentials.resolve(ref)
      if (resolved !== undefined && resolved.value !== '') return resolved.value
    } catch {
      /* fall through to the environment */
    }
  }
  const env = ref !== '' ? process.env[ref] : undefined
  if (env !== undefined && env !== '') return env
  throw new Error(
    ref === ''
      ? 'no image API credential is configured: set apiKeyEnv in the dsh-auto-image settings'
      : `no credential named "${ref}" is configured: store it in DSH credentials or export it in the environment`,
  )
}

/** Turn one OpenAI-compatible response item into image bytes. */
async function readImagePayload(item, signal) {
  if (typeof item?.b64_json === 'string' && item.b64_json.length > 0) {
    return { data: new Uint8Array(Buffer.from(item.b64_json, 'base64')), source: 'b64_json' }
  }
  if (typeof item?.url === 'string' && item.url.length > 0) {
    const response = await fetch(item.url, { signal })
    if (!response.ok) throw new Error(`could not download the generated image: HTTP ${response.status}`)
    return { data: new Uint8Array(await response.arrayBuffer()), source: 'url' }
  }
  throw new Error('the image endpoint returned neither b64_json nor url')
}

/* ------------------------------------------------------------------ *
 * Reading pictures with a model that cannot see
 *
 * A request can carry `{ type: 'image', attachment }` blocks while the
 * selected model declares no `image` input — a tool result does this without
 * ever passing the composer's own check. DSH answers that by rewriting every
 * picture into a stub (`[image omitted because this model accepts text
 * only; ...]`), so the model never learns what the picture showed.
 *
 * The fix runs inside the `llm/stream` waterfall, ahead of the adapter: each
 * picture is handed to a vision model and the request is re-issued to the
 * *same* provider and model with text in its place. Nothing is registered
 * with the adapter table, which is the whole point — the model picker lists
 * registered routes, so a route would surface as a selectable
 * "model (看图)" twin the user has to pick by hand. What the user selects is
 * exactly what runs.
 *
 * The conversion runs a side call through `ctx.llm.stream` against a model
 * that really does accept images. Two rules are load-bearing:
 *   - the picture must stay a real `{ type: 'image', attachment }` block
 *     until `attachments.readImage` hands back its bytes, because a
 *     hand-built block carrying only a path or base64 is not resolvable;
 *   - a failure turns into one fixed placeholder string, never a path and
 *     never the error text, so a transient outage cannot churn the prompt
 *     cache or invite the model to read the file itself.
 * ------------------------------------------------------------------ */

const BRIDGE_MARK = 'dsh-auto-image bridge:'

const BRIDGE_PLACEHOLDER = {
  store: '[A pasted picture could not be read: the attachment store did not return it. Tell the user this one picture is unavailable.]',
  media: '[A pasted picture could not be read: its media type is not supported. Tell the user this one picture is unavailable.]',
  engine: '[A pasted picture could not be read: the vision model failed. Tell the user, and offer to try again.]',
  budget:
    '[Another pasted picture was not read because this request already reached the picture limit. Tell the user how many were read and offer to look at the rest one at a time.]',
}

const BRIDGE_QUESTION =
  'Describe this picture for a reader who cannot see it. Report what it shows, any visible text verbatim, and the dominant colours. Answer in the same language the user has been using, in at most 8 sentences. Do not mention that you are a model.'

/** Media types `attachments.readImage` can hand back, and their file extensions. */
const BRIDGE_EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

/**
 * Ask a vision model about one picture.
 *
 * `ctx.llm.stream` accepts a hand-built request — the loop-request marker is
 * an object-identity set, not a rule — so the picture travels the normal
 * adapter path with its attachment reference intact.
 */
async function describeImage(ctx, vision, ref, stored, mediaType, signal) {
  const data = stored.data
  if (data === undefined || data === null || data.byteLength === 0) {
    throw new Error('the attachment store returned no bytes')
  }

  const image = {
    type: 'image',
    attachment: {
      attachmentId: String(stored.ref?.attachmentId ?? ref.attachmentId),
      mediaType,
      bytes: Math.round(stored.ref?.bytes ?? ref.bytes),
      width: Math.round(stored.ref?.width ?? ref.width),
      height: Math.round(stored.ref?.height ?? ref.height),
      ...(ref.name === undefined ? {} : { name: ref.name }),
    },
  }

  const request = {
    provider: vision.provider,
    model: vision.model,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: BRIDGE_QUESTION },
          image,
        ],
      },
    ],
    signal,
  }

  // Marked as our own, so the relay passes it straight through. The vision
  // model is chosen precisely because it declares image input, so there is
  // nothing to convert — and without this a profile that also lists the vision
  // model in `bridgeModels` would convert the converting call for ever.
  RELOCATED.add(request)

  let text = ''
  let failure = ''
  for await (const chunk of ctx.llm.stream(request)) {
    if (chunk === null || typeof chunk !== 'object') continue
    if (chunk.type === 'text-delta') text += String(chunk.text ?? '')
    else if (chunk.type === 'finish') {
      const reason = chunk.reason
      if (reason?.kind === 'error') failure = String(reason.failure?.message ?? 'the vision call failed')
      else if (reason?.kind === 'aborted' && signal?.aborted !== true) failure = String(reason.failure?.message ?? 'the vision call was aborted')
    }
  }
  const answer = text.trim()
  if (answer === '') throw new Error(failure || 'the vision model returned no text')
  return answer
}

/**
 * Convert one request's messages, picture by picture, with a bounded budget.
 *
 * Every picture block is replaced — one that is over budget becomes a fixed
 * notice rather than staying an image — because the upstream model cannot take
 * an image at all and a leftover block would be stripped into a sha256 stub by
 * DSH's own text-only projection further down the pipeline. Pictures that share
 * an attachment are read once.
 */
function makeConverter(ctx, vision, maxImages) {
  return async function convert(messages, signal) {
    if (!Array.isArray(messages)) return messages
    const seen = new Map()
    let remaining = maxImages
    let touched = false
    const out = []

    for (const message of messages) {
      const content = message?.content
      if (!Array.isArray(content) || !content.some((block) => block?.type === 'image')) {
        out.push(message)
        continue
      }
      const next = []
      let changed = false
      for (const block of content) {
        if (block?.type !== 'image') {
          next.push(block)
          continue
        }
        const key = String(block?.attachment?.attachmentId ?? '')
        let text = seen.get(key)
        if (text === undefined) {
          if (remaining <= 0) text = BRIDGE_PLACEHOLDER.budget
          else {
            remaining -= 1
            text = await readOne(ctx, vision, block.attachment, signal)
          }
          seen.set(key, text)
        }
        changed = true
        next.push({ type: 'text', text })
      }
      if (!changed) {
        out.push(message)
        continue
      }
      touched = true
      out.push({ ...message, content: next })
    }

    return touched ? out : messages
  }
}

/**
 * One picture to text, with every failure collapsed into a fixed placeholder.
 * The bytes are read once here and handed to the vision call, so a store
 * failure and a vision failure stay distinguishable without a second read.
 */
async function readOne(ctx, vision, ref, signal) {
  let stored
  try {
    stored = await ctx.attachments.readImage(ref, signal)
  } catch {
    return BRIDGE_PLACEHOLDER.store
  }
  if (stored === undefined || stored === null || stored.data === undefined || stored.ref === undefined) {
    return BRIDGE_PLACEHOLDER.store
  }
  const mediaType = stored.ref.mediaType ?? ref.mediaType
  if (Object.hasOwn(BRIDGE_EXTENSIONS, mediaType) === false) return BRIDGE_PLACEHOLDER.media
  try {
    const answer = await describeImage(ctx, vision, ref, stored, mediaType, signal)
    return `${BRIDGE_MARK} read by ${vision.provider}/${vision.model}\n${answer}`
  } catch {
    return BRIDGE_PLACEHOLDER.engine
  }
}


/* ------------------------------------------------------------------ *
 * Pictures a tool handed back
 *
 * A tool result may carry `{ type: 'image', attachment }` — that is how
 * this plugin's own `generate_image` and the built-in `read_image` show
 * their picture. On the wire it lands inside the tool result, and the
 * OpenAI-compatible upstreams behind this profile ignore an image nested
 * there: they answer as if the tool had returned nothing, whichever model
 * is selected. The same picture inside a plain user message is read
 * correctly by every one of them.
 *
 * So one request-level projection lifts the pictures out of a tool result
 * into a synthetic user message right behind it. It runs on the request
 * copy only — nothing is ever written back to the session log, so the
 * built-in image-offload channel keeps addressing the stored original by
 * `seq` plus image index, and no message ever changes role durably.
 * ------------------------------------------------------------------ */

/** Requests this plugin has already re-issued; breaks the nested dispatch. */
const RELOCATED = new WeakSet()

/** Stable opening line for the synthetic message, never a path or a digest. */
const TOOL_IMAGE_HEADER = 'Pictures returned by the tool call above:'

/** What an image-only tool result keeps so its own turn stays representable. */
const TOOL_IMAGE_NOTE = '(this tool call returned pictures; they follow in the next message)'

/**
 * Lift every picture out of a tool result into a following user message.
 *
 * Returns `null` when there is nothing to move, so an ordinary request keeps
 * its exact original message objects and the caller can fall through. Only
 * `role === 'tool'` messages are considered: an assistant turn's pictures are
 * a different problem, and `user` messages already work.
 */
function moveToolImages(messages) {
  if (!Array.isArray(messages)) return null
  let touched = false
  const out = []

  for (const message of messages) {
    const content = message?.content
    if (message?.role !== 'tool' || !Array.isArray(content)) {
      out.push(message)
      continue
    }
    const kept = []
    const images = []
    for (const block of content) {
      // An offloaded occurrence is already a placeholder; leave it where the
      // offload channel put it instead of moving a stub into a user message.
      if (block?.type === 'image' && block.offloaded !== true) images.push(block)
      else kept.push(block)
    }
    if (images.length === 0) {
      out.push(message)
      continue
    }

    touched = true
    const text = kept.filter((block) => block?.type === 'text' && typeof block.text === 'string' && block.text !== '')
    out.push({ ...message, content: text.length > 0 ? text : [{ type: 'text', text: TOOL_IMAGE_NOTE }] })
    out.push({
      role: 'user',
      id: randomUUID(),
      content: [{ type: 'text', text: TOOL_IMAGE_HEADER }, ...images],
    })
  }

  return touched ? out : null
}

/**
 * Whether one exact route accepts pictures, remembered per provider+model.
 *
 * `resolveModelInfo` is asynchronous and a `llm/stream` listener must hand the
 * host a stream synchronously, so the answer is cached and refreshed whenever
 * the adapter table changes.
 */
const SEES_IMAGES = new Map()

/** Marks a `resolveModelInfo` this plugin already wrapped (idempotent install). */
const ADMISSION_MARK = Symbol.for('dsh-auto-image:admission-patch')

/**
 * `resolve` is the pristine resolver captured before the admission patch
 * wraps the public method, so the relay keeps deciding with the REAL
 * modalities of a route even while callers outside are told "image is fine".
 */
async function modelSeesImages(llm, provider, model, resolve) {
  const key = `${String(provider)}\u0000${String(model)}`
  if (SEES_IMAGES.has(key)) return SEES_IMAGES.get(key)
  let sees = false
  try {
    const lookup =
      typeof resolve === 'function' ? resolve : (p, m, s) => llm.resolveModelInfo(p, m, s)
    const info = await lookup(provider, model)
    sees = Array.isArray(info?.inputModalities) && info.inputModalities.includes('image')
  } catch {
    // An unresolvable route is treated as unable to see: converting is the
    // harmless direction, a stub in the transcript is not.
    sees = false
  }
  SEES_IMAGES.set(key, sees)
  return sees
}

/** Model ids this profile is told to convert for even though they claim to see. */
function forcedModels(config) {
  return new Set(
    String(config.bridgeModels || '')
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry !== ''),
  )
}

/** Does any message in this request still carry a readable picture? */
function carriesPicture(messages) {
  if (!Array.isArray(messages)) return false
  return messages.some(
    (message) =>
      Array.isArray(message?.content) &&
      message.content.some((block) => block?.type === 'image' && block.offloaded !== true),
  )
}

/**
 * Re-issue a request so the selected model receives what the pictures showed.
 *
 * A `llm/stream` listener cannot replace the dispatched request — the adapter
 * dispatch is already bound to the original argument when the prepared call
 * exists — so the only working move is to short-circuit and dispatch a new
 * request of our own. The two host invariant plugins are registered with
 * `prepend`, so they still see the untouched original first; the re-issued
 * request carries no agent-loop marker, which is exactly why the loop's own
 * reconstruction invariant lets it through.
 *
 * The listener returns an async generator synchronously, because modality
 * lookup and the vision call are both asynchronous while the host expects a
 * stream back immediately. `next()` is delegated to from inside the generator
 * when nothing needs doing.
 */
function installImageRelay(scope, live, face) {
  const llm = scope.get('llm')
  // The pristine resolver, captured before any patching: the relay and the
  // vision picker keep deciding with the REAL modalities of a route.
  const resolve =
    typeof llm?.resolveModelInfo === 'function'
      ? llm.resolveModelInfo.bind(llm)
      : undefined
  // The settings page asks which model would read pictures; handing it the
  // same llm + pristine resolver keeps the dropdown's answer identical to
  // what the bridge itself would dispatch.
  if (face !== undefined) {
    face.llm = llm
    face.resolve = resolve
  }

  let visionCache = null
  let visionKey = ''

  const chooseVision = async (config) => {
    const key = `${config.visionProvider || ''}\u0000${config.visionModel || ''}`
    if (visionCache !== null && visionKey === key) return visionCache
    const picked = await pickVision(llm, config, resolve)
    visionCache = picked
    visionKey = key
    return picked
  }

  // The settings route reports what the bridge would do; both halves must
  // observe a provider topology change together.
  if (face !== undefined) {
    face.invalidate = () => {
      visionCache = null
      visionKey = ''
      SEES_IMAGES.clear()
    }
  }

  onEvent(scope, 'llm/adapters-updated', () => {
    SEES_IMAGES.clear()
    if (face !== undefined && typeof face.invalidate === 'function') face.invalidate()
  })

  scope.on(
    'llm/stream',
    (options, next) =>
      (async function* imageRelay() {
        if (options === null || typeof options !== 'object' || RELOCATED.has(options)) {
          return yield* next()
        }
        if (typeof llm?.stream !== 'function' || !carriesPicture(options.messages)) {
          return yield* next()
        }
        const config = live()
        const sees = await modelSeesImages(llm, options.provider, options.model, resolve)
        const forced = forcedModels(config).has(options.model)

        // A model that genuinely sees pictures keeps them; only the pictures
        // inside a tool result have to be lifted out, because the upstreams
        // behind this profile ignore an image nested there.
        if (sees && !forced) {
          const relocated = moveToolImages(options.messages)
          if (relocated === null) return yield* next()
          const request = { ...options, messages: relocated }
          RELOCATED.add(request)
          return yield* llm.stream(request)
        }

        // Bridge off: still lift tool pictures, so the request stays
        // representable, but never spend a vision call.
        if (config.visionBridge === false) {
          const relocated = moveToolImages(options.messages)
          if (relocated === null) return yield* next()
          const request = { ...options, messages: relocated }
          RELOCATED.add(request)
          return yield* llm.stream(request)
        }

        const vision = await chooseVision(config)
        if (vision === undefined) {
          const relocated = moveToolImages(options.messages)
          if (relocated === null) return yield* next()
          const request = { ...options, messages: relocated }
          RELOCATED.add(request)
          return yield* llm.stream(request)
        }

        const convert = makeConverter(
          scope,
          vision,
          Math.max(1, Math.round(config.bridgeMaxImages) || 4),
        )
        let messages
        try {
          messages = await convert(options.messages, options.signal)
        } catch {
          return yield* next()
        }
        const request = { ...options, messages }
        RELOCATED.add(request)
        return yield* llm.stream(request)
      })(),
    { global: true },
  )

  // Admit pictures for text-only routes BEFORE the host gate can refuse them.
  installAdmissionPatch(llm, live, resolve, chooseVision)
  if (face !== undefined) face.chooseVision = chooseVision
}
/** `scope.on` with the event name bound, tolerating a scope without the service. */
function onEvent(scope, name, handler) {
  try {
    scope.on(name, handler)
  } catch {
    /* the event service is absent: the cache simply never refreshes */
  }
}

/**
 * Admission patch: tell the host a text-only route accepts pictures while the
 * bridge can actually read them.
 *
 * The host refuses a prompt carrying pictures BEFORE dispatch — its gate calls
 * the PUBLIC `llm.resolveModelInfo` and throws when `inputModalities` lacks
 * 'image' (session prompt, subagent spawn, `read_image`, ACP image content),
 * so the relay alone never got the chance to convert. Wrapping the public
 * method to append 'image' lets those pictures through; the actual request
 * building inside dsh-llm uses its own internal resolver, so the dispatched
 * call is untouched. The relay keeps using the pristine resolver captured in
 * `installImageRelay`, so it still knows the route really cannot see and
 * converts the pictures before dispatch.
 *
 * Faking stops whenever the bridge could not work anyway: `visionBridge`
 * turned off, or no vision route exists — then the host's honest banner is
 * the truthful answer, and `bridgeModels` remains the escape hatch that both
 * admits AND forces conversion for routes that claim image input but cannot
 * read pictures.
 */
function installAdmissionPatch(llm, live, resolve, chooseVision) {
  if (typeof llm?.resolveModelInfo !== 'function') return
  if (llm.resolveModelInfo[ADMISSION_MARK] === true) return
  const real = resolve ?? llm.resolveModelInfo.bind(llm)

  const patched = async function resolveModelInfo(provider, model, signal) {
    const info = await real(provider, model, signal)
    const modalities = Array.isArray(info?.inputModalities) ? info.inputModalities : undefined
    if (modalities === undefined || modalities.includes('image')) return info
    try {
      const config = live()
      if (config.visionBridge === false) return info
      if (String(config.visionProvider || '').trim() === '') {
        // Only auto-admit when a genuinely capable vision route exists; with
        // an explicit visionProvider/visionModel configured, trust the user.
        const vision = await chooseVision(config)
        if (vision === undefined) return info
      }
    } catch {
      return info
    }
    return { ...info, inputModalities: [...modalities, 'image'] }
  }
  try {
    Object.defineProperty(patched, ADMISSION_MARK, { value: true })
  } catch {
    /* idempotence marker is best effort */
  }
  llm.resolveModelInfo = patched
}

/**
 * Choose the model that reads pictures: the configured one, else the first
 * model anywhere that declares it accepts images.
 *
 * `resolve` is the pristine `resolveModelInfo` captured before the admission
 * patch, so a vision model is only ever picked on its REAL capabilities.
 */
async function pickVision(llm, config, resolve) {
  const wantedProvider = String(config.visionProvider || '').trim()
  const wantedModel = String(config.visionModel || '').trim()
  const candidates = []
  let providers
  try {
    providers = llm.listProviders()
  } catch {
    return undefined
  }
  for (const provider of Array.isArray(providers) ? providers : []) {
    if (typeof provider?.id !== 'string' || provider.id === '') continue
    if (wantedProvider !== '' && provider.id !== wantedProvider) continue
    let models
    try {
      models = await llm.listModels(provider.id)
    } catch {
      continue
    }
    for (const model of Array.isArray(models) ? models : []) {
      if (typeof model?.id !== 'string' || model.id === '') continue
      let info
      try {
        info = await resolve(provider.id, model.id)
      } catch {
        continue
      }
      if (!Array.isArray(info?.inputModalities) || !info.inputModalities.includes('image')) continue
      if (wantedModel !== '' && model.id !== wantedModel) continue
      candidates.push({ provider: provider.id, model: model.id })
    }
  }
  if (candidates.length === 0) return undefined
  if (wantedModel !== '') {
    return candidates.find((entry) => entry.model === wantedModel) ?? candidates[0]
  }
  return candidates[0]
}

/**
 * Loopback trust fence, same semantics as the dsh-web-shared family helpers:
 * socket loopback AND loopback Host header AND same-origin browser markers,
 * with any forwarding header refusing the request outright.
 */
function isLoopbackRequestHost(req) {
  const norm = String(req.socket?.remoteAddress ?? '').toLowerCase()
  const v4 = norm.startsWith('::ffff:') ? norm.slice(7) : norm
  const parts = v4.split('.')
  const addrOk = norm === '::1' || (parts.length === 4 && parts[0] === '127' && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255))
  if (!addrOk) return false
  if (req.headers['cf-connecting-ip'] !== undefined || req.headers['x-forwarded-for'] !== undefined) return false
  const host = req.headers.host
  if (typeof host !== 'string') return false
  let hostUrl
  try {
    hostUrl = new URL('http://' + host)
  } catch {
    return false
  }
  const hostname = hostUrl.hostname.toLowerCase()
  const hostOk = hostname === 'localhost' || hostname === '::1' || hostname.split('.')[0] === '127'
  if (!hostOk) return false
  if (req.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = req.headers.origin
  if (origin === undefined) return true
  let originUrl
  try {
    originUrl = new URL(origin)
  } catch {
    return false
  }
  // The desktop shell serves this GUI under its own scheme (`dsh-app://app`),
  // so a plain host comparison would refuse every write from the very page the
  // Settings view renders in. A non-HTTP(S) origin cannot be produced by a
  // foreign web page, and the socket plus Host header are already proven
  // loopback above, so those origins pass.
  if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return true
  return originUrl.host === hostUrl.host
}

/** Write one JSON response with the family's no-store headers. */
function writeJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
  })
  res.end(payload)
}

/**
 * Enumerate every route whose REAL modalities include 'image', using the
 * pristine resolver — the same read `pickVision` performs, exposed so the
 * Settings dropdown and the bridge can never disagree about what "vision
 * model" means. Returns [] when the relay has not installed yet.
 */
async function listVisionRoutes(face) {
  const llm = face.llm
  const resolve = face.resolve
  if (llm === undefined || typeof llm.listProviders !== 'function') return []
  let providers
  try {
    providers = llm.listProviders()
  } catch {
    return []
  }
  const out = []
  for (const provider of Array.isArray(providers) ? providers : []) {
    if (typeof provider?.id !== 'string' || provider.id === '') continue
    let models
    try {
      models = await llm.listModels(provider.id)
    } catch {
      continue
    }
    for (const model of Array.isArray(models) ? models : []) {
      if (typeof model?.id !== 'string' || model.id === '') continue
      let info
      try {
        info = await (typeof resolve === 'function'
          ? resolve(provider.id, model.id)
          : llm.resolveModelInfo(provider.id, model.id))
      } catch {
        continue
      }
      if (!Array.isArray(info?.inputModalities) || !info.inputModalities.includes('image')) continue
      out.push({
        provider: provider.id,
        providerName: typeof provider.name === 'string' && provider.name !== '' ? provider.name : provider.id,
        model: model.id,
        modelName: typeof model.name === 'string' && model.name !== '' ? model.name : model.id,
      })
    }
  }
  return out
}

/**
 * `GET /api/dsh-auto-image/vision` — the bridge's model story in one document:
 *   `{ ok, current: {provider,model}|null, configured: bool, auto: bool,
 *      visionBridge: bool, routes: [{provider,model,...}], picked: {...}|null }`
 *
 * `current` is the route `chooseVision` answers for the LIVE config right now
 * (null when none), `routes` is the full honestly-vision-capable directory,
 * and `configured`/`auto` say whether that answer came from the user's pick
 * or the auto scan. Writes never happen here.
 */
function visionRoute(face, live, pickStore) {
  const story = async () => {
    const config = live()
    // A provider topology change must be reflected immediately, not on the
    // next pick after the memoized cache goes stale.
    if (typeof face.invalidate === 'function') face.invalidate()
    const routes = await listVisionRoutes(face)
    const configured =
      String(config.visionProvider || '').trim() !== '' || String(config.visionModel || '').trim() !== ''
    let current = null
    if (config.visionBridge !== false) {
      const picked = typeof face.chooseVision === 'function' ? await face.chooseVision(config) : undefined
      if (picked !== undefined && picked !== null) current = picked
    }
    return {
      ok: true,
      current,
      configured,
      auto: !configured,
      visionBridge: config.visionBridge !== false,
      routes,
      picked: pickStore.read(),
    }
  }
  return {
    kind: 'exact',
    path: '/api/dsh-auto-image/vision',
    handler: async (req, res) => {
      if (!isLoopbackRequestHost(req)) {
        writeJson(res, 403, { ok: false, error: 'forbidden: loopback-only' })
        return
      }
      try {
        if (req.method === 'POST') {
          const body = await readJsonBody(req)
          if (body === undefined) {
            writeJson(res, 400, { ok: false, error: 'bad request: body must be a JSON object' })
            return
          }
          const provider = typeof body.provider === 'string' ? body.provider.trim() : ''
          const model = typeof body.model === 'string' ? body.model.trim() : ''
          if ((provider === '') !== (model === '')) {
            writeJson(res, 400, { ok: false, error: 'bad request: provider and model go together' })
            return
          }
          pickStore.write(provider === '' ? null : { provider, model })
          writeJson(res, 200, await story())
          return
        }
        if (req.method !== 'GET') {
          writeJson(res, 405, { ok: false, error: 'method not allowed' })
          return
        }
        writeJson(res, 200, await story())
      } catch (error) {
        writeJson(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) })
      }
    },
  }
}

export function apply(ctx, rawConfig) {
  let served = null
  const initial = plainConfig(rawConfig) ?? {}
  // Three layers, most explicit first: the pick this page stored through the
  // plugin's own route, then whatever the settings service last announced, then
  // the profile config. A pick is an explicit user choice, so it wins over a
  // hand-edited patch value rather than the other way round.
  const pickStore = createPickStore()
  const live = () => {
    const base = { ...initial, ...(served ?? {}) }
    const picked = pickStore.read()
    return picked === null ? base : { ...base, visionProvider: picked.provider, visionModel: picked.model }
  }
  // The browser half's vision-model face: filled by `installImageRelay` once
  // the llm service is mounted. Reads stay guarded so a page opened before
  // the relay installed (or on a profile without llm) degrades to "unknown",
  // never to a crash.
  const visionFace = {}

  // DSH 0.1.7+ / 0.2.x re-merge volatile profile entries in place and announce
  // the changed paths; re-reading the config through the same schema keeps the
  // Settings page edits live without a host restart.
  ctx.on('loader/volatile-update', () => {
    try {
      const row = typeof ctx.get === 'function' ? ctx.get('settings')?.describe?.() : undefined
      const found = Array.isArray(row) ? row.find((entry) => String(entry?.ns ?? '').includes('dsh-auto-image')) : undefined
      if (found?.value !== undefined) served = plainConfig(found.value) ?? null
    } catch {
      /* keep the previously served values */
    }
  })

  // A Windows path written with backslashes loses characters when it is copied
  // into Markdown image syntax: CommonMark consumes `\.` -> `.`, so
  // `...\.dsh\...` becomes `...Administrator.dsh\...` and the host's `<img>`
  // 404s into its "image.failed" placeholder. Forward slashes name the same file
  // to Node and to DSH's own path helpers, and carry no backslash escapes, so the
  // text handed to the model is emitted in that form. `presentationMeta.path`
  // keeps the native form that the "open file" affordance already resolves.
  const markdownSafePath = (path) => String(path).replace(/\\/g, '/')

  ctx.effect(
    () =>
      ctx.tools.register({
        name: 'generate_image',
        description:
          'Generate a picture from a text prompt and show it inline in the conversation. Use it when the user asks for an image, illustration, drawing, logo, or picture; write the prompt yourself from the request.',
        parameters: PARAMETERS,
        output: {
          schema: OUTPUT_SCHEMA,
          render: (_args, value) => [
            { type: 'text', text: `${value.summary}\nSaved to ${markdownSafePath(value.path)}` },
            { type: 'image', attachment: value.image },
          ],
          presentationMeta: (_args, value) => ({ path: value.path }),
        },
        isConcurrencySafe: () => false,
        timeoutMs: (live().timeoutMs || 180000) + 30000,
        async execute(args, exec) {
          const config = live()
          if (config.enabled === false) throw new Error('image generation is disabled in the dsh-auto-image settings')

          const prompt = typeof args?.prompt === 'string' ? args.prompt.trim() : ''
          if (prompt === '') throw new Error('prompt must be a non-empty string')
          const model = (typeof args?.model === 'string' && args.model.trim()) || config.model || 'image-01'
          const size = (typeof args?.size === 'string' && args.size.trim()) || config.size || '1024x1024'
          const baseURL = String(config.baseURL || '').replace(/\/+$/, '')
          if (baseURL === '') throw new Error('baseURL is not configured')

          const apiKey = await resolveApiKey(ctx, config.apiKeyEnv)
          const body = {
            model,
            prompt,
            n: 1,
            ...(size ? { size } : {}),
            ...(config.quality ? { quality: config.quality } : {}),
            ...parseExtraParams(config.extraParams),
          }

          const controller = new AbortController()
          const timer = setTimeout(() => controller.abort(new Error('image request timed out')), config.timeoutMs || 180000)
          const onAbort = () => controller.abort(exec?.signal?.reason)
          if (exec?.signal) exec.signal.addEventListener('abort', onAbort, { once: true })
          let response
          try {
            response = await fetch(`${baseURL}/images/generations`, {
              method: 'POST',
              headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
              body: JSON.stringify(body),
              signal: controller.signal,
            })
          } catch (error) {
            throw new Error(`image request to ${baseURL} failed: ${error.message}`)
          } finally {
            clearTimeout(timer)
            if (exec?.signal) exec.signal.removeEventListener('abort', onAbort)
          }

          if (!response.ok) {
            const detail = await response.text().catch(() => '')
            throw new Error(`image endpoint returned HTTP ${response.status}${detail ? `: ${detail.slice(0, 500)}` : ''}`)
          }
          const payload = await response.json().catch(() => undefined)
          const item = Array.isArray(payload?.data) ? payload.data[0] : undefined
          if (item === undefined) {
            const reason = payload?.error?.message ?? payload?.message ?? 'no image was returned'
            throw new Error(`image endpoint returned no image: ${reason}`)
          }

          const { data, source } = await readImagePayload(item, controller.signal)
          if (data.byteLength === 0) throw new Error('image endpoint returned empty image data')
          const mediaType = sniffMediaType(data)
          if (mediaType === undefined) throw new Error('the returned bytes are not a PNG/JPEG/WebP/GIF image')

          const attachments = ctx.get('attachments')
          if (attachments === undefined) throw new Error('no attachment service is mounted, so the image cannot be shown inline')
          const stamp = new Date().toISOString().replace(/[:.]/g, '-')
          const name = `generated-${stamp}.${EXTENSIONS[mediaType]}`
          const ref = await attachments.saveImage({ data, mediaType, name })

          const image = {
            attachmentId: String(ref.attachmentId),
            mediaType: ref.mediaType,
            bytes: Math.round(ref.bytes),
            width: Math.round(ref.width),
            height: Math.round(ref.height),
            ...(ref.name === undefined ? {} : { name: ref.name }),
          }

          const dir = resolveOutputDir(config.outputDir)
          mkdirSync(dir, { recursive: true })
          const path = join(dir, name)
          writeFileSync(path, data)

          return {
            prompt,
            model,
            summary: `Generated a ${image.width}x${image.height} ${image.mediaType} image with ${model}.`,
            path,
            source,
            image,
          }
        },
      }),
    'dsh-auto-image: tool generate_image',
  )

  ctx.effect(
    () =>
      ctx.systemPrompt.section({
        name: 'tool:image-generation',
        order: 121,
        text: () => {
          const config = live()
          if (config.enabled === false || config.autoInvoke === false) return ''
          return [
            'You can create pictures. When the user asks for an image, illustration, drawing, logo, diagram-as-art or any visual, call the `generate_image` tool instead of describing what the picture would look like.',
            'Write a concrete, self-contained English prompt (subject, style, lighting, composition); do not ask for confirmation first unless the request is genuinely ambiguous.',
            `The tool renders the finished image inline, so never repeat the prompt or claim you cannot produce images. Current image model: ${config.model || 'image-01'}.`,
            'Never embed the saved file path as a Markdown image (`![alt](path)`) or as inline HTML `<img>`: the picture is already shown by the tool, and a Markdown path containing backslashes is mangled by escape processing so the duplicate fails to load and the UI prints an "image unavailable" placeholder instead. Mention the file only as plain text or a normal link if a path is needed at all.',
          ].join('\n')
        },
      }),
    'dsh-auto-image: system prompt',
  )

  // Both request-level features need the LLM service, which is not part of this
  // plugin's own `inject`: they are mounted on a sub-scope so a profile without
  // `llm` simply gets neither instead of a failed load.
  ctx.inject(['llm'], (scope) => {
    installImageRelay(scope, live, visionFace)
  })

  // Same-origin read-only route the Settings page uses to show (and re-pick)
  // the model that reads pictures for the bridge. Loopback fence copied from
  // the dsh-usage family: socket loopback + loopback Host + same-origin
  // browser markers, and proxied requests are never local.
  // `webServer` is in this plugin's `inject`, so the registration runs on the
  // root scope where the exact-route table lives; without it a hot reload can
  // hand apply a scope without the service, the route never registers, and
  // every read falls to dsh-client-connection's /api prefix gate (401).
  {
    const disposers = [visionRoute].map((route) => ctx.webServer.register(route(visionFace, live, pickStore)))
    ctx.effect(() => () => {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          /* already gone */
        }
      }
    }, 'dsh-auto-image: vision route')
  }
}
