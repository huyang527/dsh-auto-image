# 自动生图 (dsh-auto-image)

在对话中自动调用图片模型生成图片，并把生成的图片**直接内联显示**在对话里。

## 它做什么

插件向宿主注册两样东西：

1. 一个 `generate_image` 工具 —— 模型在用户要求画图时自行调用；
2. 一段 system prompt —— 告诉模型「用户要图时就用这个工具，提示词自己写」。

生成的图片会存进 DSH 附件库，同时写一份到磁盘，然后以 `image` 内容块返回，
由宿主的图片展示插件内联渲染。

## 安装

必须打包成 tarball 再装，**不要**直接把目录交给 plugin_manager（目录方式只会建一个 `link:`
软链，依赖不会被物化，宿主启动时会报 `failed to import`）。

```powershell
# 1) 装依赖（宿主在 profile 之外解析 bare 包名时会回到这个源码目录找 node_modules）
pnpm install

# 2) 打包
pnpm pack
# → local-dsh-auto-image-1.6.5.tgz
```

然后在 DSH 里调 `plugin_manager`：

```
action: install_bundle
target: <源码目录>\local-dsh-auto-image-1.6.5.tgz
```

装完 `node_modules/@local/dsh-auto-image/` 会被物化，条目进入 profile 的
`dependencies` 与 `dsh.profile.bundles`。

> **宿主一半何时真正生效**：首次安装时 fiber 激活会当场执行 `apply`，即时生效。
> 但**升级**一个已在运行的插件时，dshmarket 标记的「已热加载（bundle patch）」只说明
> 条目就位 —— 宿主主进程里已经 import 过的模块**不会重新执行 `apply`**，宿主一半的
> 新代码要等宿主重启才跑起来。判断方法：比对宿主主进程启动时间与已安装文件的 mtime
> （宿主更早 = 仍在跑旧代码）。1.6.0 → 1.6.1 实测：宿主未重启时，新注册的
> `/api/dsh-auto-image/vision` 一直 401（请求落到 `/api` 前缀网关），重启宿主后路由
> 才出现。客户端一半（`client.js`）不受此影响：重装 tgz 后**刷新页面**即可。

> 升级同一版本号时 pnpm 会认为「Already up to date」而不覆盖旧代码：改版本号，
> 或先 `remove_bundle` 再装。

## 兼容性声明（`dsh.compatibility`）

宿主安装和启动按 `package.json` 的 `engines.dsh` 校验版本。`dsh.compatibility`
保留同样的范围，并单独记录桌面版的逐版本验证状态。允许加载不代表已完成端到端验证。

```json
"dsh": {
  "compatibility": {
    "dsh": ">=0.2.2-rc.5 <0.3.0-0 || 0.3.0-rc.2",
    "profiles": ["desktop"],
    "dshReleases": {
      "0.2.2-rc.5": "compatible",
      "0.3.0-rc.2": "unknown"
    }
  }
}
```

| 字段 | 含义 |
| --- | --- |
| `dsh` | 宿主版本区间。下限钉在被验证过的那一版，不用 README 或相邻版本推断。 |
| `profiles` | 当前只验证了 `desktop`，未验证独立的 `web` profile。 |
| `dshReleases` | `compatible` 表示已确认兼容；`unknown` 表示验证尚未完成。 |

原有 0.2.x 范围不变。0.3.x 仅放行 `0.3.0-rc.2`，不自动包含其他候选版或正式版。

**Windows Desktop `0.3.0-rc.2`（2026-12-15）**：已装的 `1.6.3` 能加载，已确认图卡插槽注册，
`generate_image` 能调用，但当前未配置 `baseURL`，没有完成真实生图和内联显示验证；未认证的识图路由探测返回 `401`。
`1.6.5` 将设置页迁移到 `remote.models.catalog()` 并保留旧目录回退。
`node _admission_test.mjs` 的 47 项离线断言通过，覆盖新旧目录、贴图准入、识图桥接、模拟生图与附件输出。

## 配置

所有字段都在 DSH 的插件设置页里可改（Schemastery `Config`，无需重启即可生效）：

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 关掉后不再注册工具与提示词 |
| `baseURL` | 空 | OpenAI 兼容的图片接口根地址，例如 `https://your-endpoint.example/v1`。**必填**，留空时工具会明确报 `baseURL is not configured` |
| `apiKeyEnv` | `IMAGE_API_KEY` | 密钥凭据引用名（见下） |
| `model` | `image-01` | 图片模型名。`image-01` 返回 URL，`gpt-image-2` 返回 base64 |
| `size` | `1024x1024` | 传给接口的 `size` |
| `quality` | 空 | 传给接口的 `quality`（留空则不发送） |
| `extraParams` | 空 | 额外 JSON，合并进请求体 |
| `outputDir` | `dsh-auto-image/images` | 磁盘副本目录；绝对路径按原样用，相对路径基于 `DSH_HOME` |
| `autoInvoke` | `true` | 是否注入自动调用的 system prompt 段落 |
| `timeoutMs` | `180000` | 请求超时；工具超时自动加 30 秒缓冲 |

`baseURL` / `apiKeyEnv` / `model` 的默认值是空的或占位的 —— 真实端点属于部署信息，
不该写进代码。推荐把它放在 **profile 补丁层**里（这个文件每台机器各不相同，不进仓库）：

```yaml
# ~/.dsh/profiles/<profile>/cordis.patch.yml
- id: dsh-auto-image
  disabled: false
  config:
    baseURL: https://your-endpoint.example/v1
    apiKeyEnv: YOUR_IMAGE_API_KEY
    model: image-01
```

这三行会在插件自己的 `Config` 之后合并（`loader/volatile-update` 热生效），
所以界面里仍能看到、也能改这些字段。

### 密钥

`apiKeyEnv` 填的是**凭据引用名**，不是密钥本身。取值顺序：

1. DSH 凭据库 `ctx.credentials.resolve(ref)`（`~/.dsh/.credentials.yaml` 的 `refs:`）；
2. 回落到同名环境变量 `process.env[ref]`。

默认引用名 `IMAGE_API_KEY`。想复用 profile 里某个 LLM provider 已经配好的密钥，
把这里填成那个 provider 的 `apiKeyEnv` 即可。

### 换模型

`baseURL` + `model` 可指向任意 OpenAI 兼容的 `POST /images/generations` 服务。
响应体两种形态都支持：

- `data[0].b64_json` （base64 图片，如 `gpt-image-2`）
- `data[0].url` （图片直链，如 `image-01`）

图片类型靠魔数嗅探（PNG / JPEG / GIF / WebP），不信任接口声明的格式。

### 在界面上选模型

插件带一个**浏览器一半**（`client.js`），它把 `model` 从手填文本变成一个下拉框，
选项来自**这台机器已经配置好的模型**——就是输入框旁模型选择器用的那份目录
（`remote.session.modelCatalog()`，按 provider 分组）。

**没有手填输入框，这是有意的。** 光写一个 `model` 字段是不够的：请求打到
`{baseURL}/images/generations`，模型换了但 `baseURL` 没换，就会拿新模型名去问旧端点，
要么 404，要么更糟——被旧端点当成别的模型接单。所以选中一个模型时，
`model` / `baseURL` / `apiKeyEnv` 三个字段是一次性一起写的：模型的 provider 是谁，
就把那个 provider 的端点和密钥引用一起写进插件配置。手填的模型名带不了这份归属信息，
留着它等于留一个「看着换了、其实没换」的入口。

provider 的端点从哪来：`modelCatalog()` 只给 `{id, name}`，没有端点字段，所以端点要另找一份
真相 —— `remote.llm.listConfigurableProviders()` 给出每个 provider 的
`settingsNs` 与 `settingsPath`（pi-ai 是 `['providers', provider]`），
`remote.settings.describe()` 给出该 namespace 的分层取值，按路径走到底就是 provider 自己的
`baseURL` / `apiKeyEnv`。这与官方「设置 → 模型」页读 `apiKeyEnv` 走的是同一条路
（asar `:480318-480327`）。

provider 自己没声明 `baseURL` 时（适配器按自己的目录去解析，例如 `minimax-cn`），
这一格不写，回落到插件配置里的地址，界面上会明说「提供商「X」没有声明接口地址，
仍用插件配置的地址」，而不是假装那个地址就是它的。

两个入口，同一个控件：

| 入口 | 位置 | 说明 |
| --- | --- | --- |
| 插件行配置页 | 设置 → 插件 → `@local/dsh-auto-image` 那一行 → **配置** | 通过 `plugins.row.config` 槽位注册，键为 `@local/dsh-auto-image#dsh-auto-image` |
| 独立设置页 | 设置左侧导航 → 「自动生图」（与「通用设置」同级） | 通过 `settings.section` 槽位注册，`id: 'dsh-auto-image'`、`order: 22` |

`settings.section` 是 root 作用域的 list 槽位：壳层把每个注册映射成一条左侧导航行
（按 `order` 排序），选中后把组件渲染进右侧内容列，所以这个组件整列自画（owner props
只有 `{close}`）。图标不需要注册任何 API —— 壳层对未知 id 回落到设置齿轮图标
（`ui-settings-general/lib/client.js:244-269`）。占用顺序：account -10 / general 0 /
models 10 / plugins 15 / archived-sessions 18 / agent-presets 20 / xmanrui-dsh-im 21 /
**dsh-auto-image 22** / market 40 / bili 100。

模型下拉框按 **`provider + id`** 去重，不按 `id` 去重：一个 profile 里可以有几个 provider
都挂着同名的 `glm-5.3-flash` 与 `deepseek-flash`（例如厂商网关与内部镜像各挂一份），
只按 id 去重会把大部分目录静默隐藏 —— 表现就是「新加的 provider 好像从没加上」。
选项的 value 也是 `provider + id`：同一个 id 在两个 provider 下就是两个选项，
否则选中的那个永远解析回第一个同名项。
页面同时订阅 `llm/adapters-updated` / `settings/document-updated` /
`credentials/record-updated` / `credentials/reference-updated` 与宿主的
`connection/reset`，provider 拓扑一变就重读目录，不必刷新页面。

### 「web」不等于「另做一个网页」

这是最容易误会的一点。`dsh.client` 里的 `"platform": "web"` 是 DSH 对**渲染那一半**
的命名（指「跑在浏览器引擎里的普通 JS」），**不是**「网页版」，更不是「跟桌面版并列的
第二个界面」。桌面版就是它：

1. `@deepseek-ai/dsh-desktop-host` 用 desktop profile 起一个 web 服务，在
   `http://127.0.0.1:19387` 上跑（`lib/index.js:337` 取
   `ctx.connection.authenticatedUrl(...)`）；
2. 它把这个 URL 通过 `process.send({ type: "ready", url, injections })` 交给 Electron；
3. Electron 主进程 `await view.webContents.loadURL(url.href)`（`lib/main.js:6097`）
   把这个 URL **加载进自己的窗口**。

所以注册在 `platform: "web"` 这一半里的槽位，渲染出来就是桌面版窗口里的界面 ——
只有一套 UI，没有第二套。官方自己也按这个前提写代码：`ui-settings-models` 里
`if (!("dshDesktop" in globalThis))` 才注册登录引导，`dshDesktop` 是 Electron preload
注入的桥，只用来加**桌面专属**能力（快捷键、自动更新、原生手势）。

这个下拉框写 `model` + `baseURL` + `apiKeyEnv` 三个字段，其余字段
（`size` / `quality` / `outputDir`…）仍在插件设置里改。「使用插件默认值」等于清掉这三个
用户级取值，回落到 `Config` 默认。

> `plugins.row.config` 正是 DSH 给「包自己的配置」的槽位；注册它之后那一行才会
> 出现「配置」控件（宿主不会自动渲染 schema 表单，这个槽位只有占用者渲染）。
> 写入走宿主设置服务（`configForms` / `remote.settings.mutate`），不是插件自建的 HTTP 路由。

> **首次加入客户端一半后需要重启 DSH**：宿主在启动时扫描过本包一次，当时它还没有
> `dsh.client` 声明，这个「没有」被按包名+解析基址缓存了（`pkgMeta`），热重载不会
> 让它重新解析。重启后刷新页面即可；此后改 `client.js`（重建 shell 除外）刷新页面就能生效。

客户端这一半不引入任何 `@deepseek-ai/*` 运行时依赖：React 由平台以 `require("react")`
提供，样式靠 `--dsw-alias-*` 主题 token。它在桌面版窗口里渲染，但代码本身不引用
Electron 桥（`dshDesktop`），所以同一份代码在纯浏览器打开时也照常工作。

### 改 `client.js` 后怎么生效

profile 里装的是 tarball，`node_modules/@local/dsh-auto-image/client.js` 是 **pnpm 存储区
的硬链接**（`LinkType: HardLink`），不是符号链接 —— 改源码目录的文件**不会**影响已安装的
副本。必须重新打包并重装：

```powershell
cd <源码目录>
# 1) 改 package.json 的 version（同版本号 pnpm 认为是 no-op）
pnpm pack
# 2) 把新 tgz 装回 profile（profile 的 dependencies 里钉的是 tgz 路径，也要一起改）
pnpm install --dir "$env:DSH_PROFILE_DIR"
```

装完**刷新页面**即可看到新的 `client.js`（`pkgMeta` 缓存的是这份包有没有 `dsh.client`，
这个答案不会因换文件而变，所以不必再重启）。只有**第一次**给一个原本没有客户端一半的包
加上 `dsh.client` 时才需要重启。

## 看图（模型读图）

DSH 里图片有两种来路，插件对两者的处理不一样：

| 图片在哪 | 处理方式 | 为什么 |
| --- | --- | --- |
| **用户消息**里（输入框粘贴/拖拽） | 不动，原样发给模型 | 上游认这个位置，实测六个模型路由全对 |
| **工具结果**里（`generate_image`、内置 `read_image`） | 请求时把图片**搬到工具结果后面的一条 user 消息**里 | 上游会**忽略** `function_call_output` 里嵌套的图，实测 9/9 失败；搬出来 9/9 正确 |

第二种是 **1.4.1** 加的：插件在 `llm/stream` 上挂一个监听器，发现 `role: 'tool'` 的
内容里有 `image` 块，就把图提取出来、追加一条 `user` 消息（抬头是固定字符串），然后
短路并重新发一次请求。要点：

- **只改请求副本**，绝不写回会话日志。宿主的 `image/offload` 通道按 `seq + 图片序号`
  定位原始事件，角色永不改变，所以搬迁只能发生在请求投影层。
- 空文本的纯图工具结果会保留一句固定说明（不是路径、不是 sha256），保证那条消息自身
  在协议上仍然可表达。
- 已经被 offload 的图（`offloaded: true`）不动，留在原处。
- 没有可搬的图时**原样透传同一个对象**，不制造无意义的副本。
- 这条路**零额外模型调用、零延迟、全保真** —— 比「叫一个视觉模型转述」严格更好，所以
  模型自己能看到图时默认走这条。
- **前提是模型真的能看到图**（`inputModalities` 含 `image`）。声明看不到图的模型走下面
  的兜底。

## 看图兜底（`visionBridge`）

模型自己声明不看图时（`inputModalities` 明确不含 `image`），图根本到不了它手里：宿主会
把每个图片块改写成一句 `` [image omitted because this model accepts text only; …] ``，
所以改提示词没用。`visionBridge`（默认开）因此在 **`llm/stream` 上做请求投影**：先把每个
图片块交给一个真正能看图的模型描述成文字，再**用你原本选的那个 provider 和模型**重新发
一次请求。

- **不注册任何 adapter 路由**。选择器列出的是 adapter 表里的路由，所以注册会让界面多出
  一批需要你手动去选的「模型名 (看图)」孪生项 —— 这条路径刻意避开了它：**你选什么就跑
  什么**。
- 模型声明能看图时**不**做转述（零开销）；想看图的工具结果仍然走上面的搬迁。
- 每次请求最多转述 `bridgeMaxImages` 张（默认 4），同一张图只读一次。
- 失败一律折叠成固定句子（不写路径、不写 sha256、不写错误原文），避免污染提示词缓存、
  也避免诱导模型自己去翻文件。
- `bridgeModels` 是给「配置里声明了 `input: [text, image]`、实际却读不了图」的模型用的
  逃生口：按 id 点名后强制走转述。
- 全部关掉：`visionBridge: false`。此时纯文本模型下的图片仍然会被搬迁，但会由宿主改写成
  上面那句 stub。

> 入站拦截已由插件自己放开：加载时会把宿主的 `llm.resolveModelInfo` 包一层，给所有
> 「开了 `visionBridge` 且确实存在可用看图路由」情况下的纯文本模型补上 `image` 输入
> 声明，所以往输入框里粘图不会再被 `` session/attachment-invalid `` 拒掉。实际发出去的
> 请求不受影响（dsh-llm 内部走自己的解析路径），转述也照旧按真实能力判定。若
> `visionBridge: false`、或找不到任何能看图的路由，则不再伪装，宿主的诚实报错照常
> 出现；「声明能看图但实际读不了」的模型仍可用 `bridgeModels` 点名强制转述。

### 识图模型的选择与查看（1.6.0）

设置页（自动生图 → 识图模型）现在会展示并允许改选桥接用的识图模型：

- 插件在宿主 webServer 上注册只读路由 `GET /api/dsh-auto-image/vision`（回环围栏：socket
  回环 + 回环 Host + 同源浏览器标记，带转发头一律拒绝），返回
  `{ ok, current, configured, auto, visionBridge, routes }`。
- `routes` 是用 **pristine resolver**（补丁前捕获的原版 `resolveModelInfo`）扫出的
  真实识图路由目录 —— 与 `pickVision` 同一判据，所以下拉框和桥接实际派发永远不会
  打架；`current` 是 `chooseVision` 对当前配置的实时回答。
- 下拉默认「自动选择」；固定某个模型时同时写入 `visionProvider` + `visionModel`
  （经共享 `configForms`，与生图模型选择器同一通道），桥接与入站放行立即跟随。
- `visionBridge: false` 或没有任何识图路由时，界面如实显示，不再伪装。

**1.6.1 修复 —— 路由注册不再有条件**：1.6.0 把注册包在
`if (typeof ctx?.webServer?.register === 'function')` 里，结果 dshmarket 热重载路径
给 `apply` 的 scope 上没有 `webServer` 服务，注册被静默跳过 —— 路由不存在，浏览器请求
落到 `dsh-client-connection` 的 `/api` 前缀网关上，返回 401 `unauthorized`（不是 403，
403 是围栏拒绝；401 说明路由压根没注册）。修复分两半：

1. `webServer` 加进 `inject` 声明（`['tools', 'attachments', 'credentials',
   'systemPrompt', 'webServer']`），fiber 在**根作用域**上等待服务齐了才跑 `apply`；
2. 注册代码去掉 `if` 包裹，无条件执行 —— `inject` 已经保证服务在场，再包一层只会
   把「服务缺失」从加载期硬错误降级成运行期静默缺失，正是 1.6.0 踩的坑。

provider 拓扑变化（增删模型、改配置）经 `face.invalidate` 同时清掉
`chooseVision` 的 memoize 缓存与 `SEES_IMAGES`，`llm/adapters-updated` 事件与
路由每次读取都会触发，设置页因此永远看到新鲜目录。

**1.6.2 修复 —— 下拉不再「选完就卡住」**：症状是选中一个识图模型后下拉停在原地、
列表为空、无法再切换。三个原因叠在一起：

1. **目录只有一个来源，且它在会话门后面**。整个 `<select>` 的选项都来自
   `GET /api/dsh-auto-image/vision`；设置面板刷新丢 token、或宿主重启后 token 过期时，
   这个请求变成 401，`loadVisionStory` 折成 `{ ok: false }`，界面只剩一行
   「识图路由读取失败」，下拉里一个可选项都没有 —— 看上去就是卡死。现在
   `loadVisionRoutesInPage()` 在浏览器端用 `llm.listConfigurableProviders` +
   `llm.discoverModels`（读 `inputModalities` 里的 `image`）自己枚举同样的目录，
   两个调用都不走插件的 HTTP 面，所以门关着也能选。状态行改为
   「已改用当前会话内的路由列表（N 个识图模型）」，不再报错。
2. **写成功但显示不回退**。`commit()` 之前只 `setNotice`，选中值仍读 settings mirror；
   mirror 未及时刷新时下拉继续渲染旧值。现在成功写入同时记一份本地 `draft`，
   mirror 追上后自动丢弃，改由 mirror 说话。
3. **选项可能有重复**。原目录与本页扫描会同时列出同一 `provider + model`，
   现在按 key 去重，一个路由只出现一次。

写路径本身没变（仍经共享 `configForms`，失败回退裸 `settings.mutate`），所以设置页
401/403 时选择会被如实报为保存失败，而不是假装成功。

**1.6.3 修复 —— 选择真正落盘（1.6.2 不够）**：1.6.2 之后下拉能列出模型了，但选完仍然
不生效。实测证据：宿主每次重启后 `GET /api/dsh-auto-image/vision` 都回
`configured: false`，而整个 `%USERPROFILE%\.dsh` 里**没有任何文件**出现过
`visionProvider` —— 也就是说这个值从头到尾没写成功过，1.6.2 只修了"读"，没修"写"。

写失败的原因在宿主侧：插件的 `form().mutate()`（`ConfigFormController`）在失败时
**吞掉异常**并 `return false`，随后回退的裸 `remote.settings.mutate()` 又拿着同一个
已经过期的 revision 再试一次，于是宿主回 `settings/conflict`（或 `settings/rejected`），
而 UI 只会看到"保存失败"或者干脆什么都不显示。这条链上 server 端还叠着三层校验
（`No configurable plugin entry` / `has no volatile fields` / `is not volatile` /
`Configuration for "<id>" is overridden by a home patch`），任何一层都足以让写入静默死掉。

1.6.3 不再依赖那条链：识图模型的选择由**插件自己**持久化。

- 宿主侧新增 `POST /api/dsh-auto-image/vision`，body `{provider, model}`（`{}` 表示
  清除选择、交回自动扫描），写到 `<DSH_HOME>/dsh-auto-image/vision.json`（和生成图片
  同一个目录），原子替换 + 按 mtime 缓存，读它只花一次 `stat`。
- `live()` 现在分三层，最显式的层优先：**本页存下的 pick** → settings 广播过的值 →
  profile 里的 config。因此 `configured` / `auto` / `current` 立刻反映用户的选择，
  重启后依然在。
- `GET` 的返回里多了 `picked`，前端下拉优先用它决定"当前选中的是哪一项"，settings
  mirror 只在路由还没答话时才说话 —— 于是"写不进去"再也不会表现成"下拉卡住"。
- `commit()` 走 `saveVisionPick`（一次 POST，返回的新 story 直接 `setStory`，
  保存与重绘一个来回完成）；只有 POST 被围栏拒绝时（例如从代理后面访问页面）才回退到
  原来的 settings 写入，那些环境的处境不比以前更差。
- 围栏仍要求 socket + Host 都是 loopback，但**非 http(s) 的 origin 放行**：桌面版把
  设置页放在 `dsh-app://app` 下，纯粹比较 host 会把用户自己的写请求挡在门外。

于是这个下拉终于闭环：选 → POST → 落盘 → `configured: true` → 下拉显示所选 → 重启仍在。

## 输出

工具返回：

```json
{
  "prompt": "…",
  "model": "image-01",
  "summary": "…",
  "path": "<DSH_HOME>/dsh-auto-image/images/…",
  "source": "url" or "b64_json",
  "image": { "attachmentId": "…", "mediaType": "image/jpeg", "bytes": 12345, "width": 1024, "height": 1024 }
}
```

`image` 会被渲染成内联图片块；`path` 是同样的图片在磁盘上的副本。

## 注意

- 工具声明 `isConcurrencySafe: () => false`，同一轮里不会并发调用。
- 只依赖 `@deepseek-ai/schemastery`（用于原生 `Config`）；工具是手写的 raw `ToolDefinition`，
  不依赖 `@deepseek-ai/dsh-tools` 的内部 `defineTool`。
- 内联图片由客户端这一半自己的 `tool.call.toolview`（键 `generate_image`）渲染。
  不复用宿主的 `tool.call.images`：子槽位只能被一个 entry 声明，第二次声明会在加载时抛错。
- **折叠**：一轮结束后，`tool-call` 类型的 Chat Node 属于 Turn 的 process 成员
  （`TURN_PROCESS_INDEPENDENT_KINDS` 里没有 `tool-call`），默认折叠进「已完成」里。所以
  1.4.7 在 Turn 级的 `conversation.chat.turnTail` 列表槽位（id `dsh-auto-image-images`，
  order 60）再画一份：它不属于 process，折叠关着时依然可见。这个槽位没有 `loadImage`
  owner prop，改用 `useChat` 取本轮的 `tool-call` 节点（`data.root` 才是投影后的工具块），
  再用 `sessionId` + `uiConversation.imageUrl/peekImageUrl` 取图 —— 与宿主同一个
  per-session URL 缓存，不重复读字节。
- `tool.call.toolview` 的 owner props 里有 `openFile(path)`，与官方工具行摘要链接走同一条路
  （`dsh-resource://file/session/<sessionId>/<path>` → 侧边栏资源查看器）。图旁边因此有一个
  「打开文件」按钮；`openFile` 抛错或被拒时按钮旁显示原因，不会把这一行打崩。
  `conversation.chat.turnTail` 同样收到 `openFile`，所以折叠后那个按钮也还在。
- **别让模型再贴一次路径**（1.4.8）：宿主把 Markdown 图片的 destination 交给它的
  micromark 解析器，而 CommonMark 会吃掉反斜杠转义 —— `\` 后跟 ASCII 标点就只留标点。
  于是 `![alt](C:\Users\Administrator\.dsh\...jpg)` 里的 `\.` 变成 `.`，解析后路径成了
  `C:\Users\Administrator.dsh\...jpg`，`/api/file` 回 404 `FS_NOT_FOUND`，`<img>` 触发
  `onError`，宿主就画出灰色斜体 `图片无法预览 · <alt>`（宿主的 `image.failed` 文案，
  不是本插件的字符串）。实测：原样反斜杠路径 404，同样内容的正斜杠路径 200 且字节一致。
  因此 1.4.8 做两件事：工具结果文本里的路径统一用正斜杠（`markdownSafePath`，Node 与
  DSH 路径助手都认），并且在 system prompt 里明确禁止把保存路径写成 `![](...)` 或
  `<img>`（图本来就由工具内联渲染，重复贴只会多出一个失败的占位）。
  `presentationMeta.path` 仍保留原生反斜杠形式，`openFile` 走的是它。
- `Config` 全部字段标了 `.volatile()`：设置页改完即生效，不重启、不重载。
- 改了 `client.js` 后**刷新页面**即可；只有替换已安装的 JS 文件才需要重启 DSH。
- 源码目录必须保留 `node_modules/`（见「安装」）。

## 验收记录

2026-10-03 实测（DSH 0.2.0-rc.2 / desktop profile）：

| 验收项 | 结果 |
| --- | --- |
| 插件自动生成图片 | ✅ `generate_image` 出现在宿主工具清单，`fiberPhase: active` |
| 模型可由用户配置 | ✅ `Config` 经宿主 `listConfigs` 校验为 `status: schema`；默认 `image-01`，`gpt-image-2` 实测可换 |
| 模型可从界面选择 | ✅ 客户端一半注册 `plugins.row.config`（键 `@local/dsh-auto-image#dsh-auto-image`）与 `settings.section`（id `dsh-auto-image`、order 22，与「通用设置」同级），下拉框数据源为 `remote.session.modelCatalog()`，按 provider+id 去重 |
| 接口地址跟着模型走 | ✅ 1.4.6：选中模型时一次性写 `model` + `baseURL` + `apiKeyEnv`，端点由 provider 的 `settingsNs`/`settingsPath` 解析而来；`_probe_load.mjs` 实测三个 provider 各自解析出正确端点，未声明端点的 provider 明确回退并在界面上标注 |
| 对话中自动调用 | ✅ 模型按 system prompt 自行调用，无需用户点名工具 |
| 图片内联显示 | ✅ 1.4.7：返回的 `image` 内容块由本插件的 `tool.call.toolview`（键 `generate_image`）渲染成 `<img>`；因一轮结束后该行会被折进「已完成」，同一张图另由 `conversation.chat.turnTail`（id `dsh-auto-image-images`、order 60）在折叠外再画一份，`cordis_inspect_query` 实测两个槽位 occupant 均 `active: true` |
| 图片有可打开的链接 | ✅ 1.4.2：行内「打开文件」按钮走 owner prop `openFile(path)` |
| 不再出现「图片无法预览」 | ✅ 1.4.8：模型曾把保存路径写成 `![猫狗打架](C:\...\.dsh\...jpg)`，CommonMark 吃掉 `\.` 转义后路径变成 `C:\Users\Administrator.dsh\...`，`/api/file` 404，宿主画灰字占位。1.4.8 让工具结果文本输出正斜杠路径并在 system prompt 禁止 `![](...)`；`_probe_mdpath.mjs` 实测 61/61：11 个真实文件的原生反斜杠路径全 404、正斜杠路径全 200 且字节一致 |
| 工具结果里的图可被模型读懂 | ✅ 1.4.1：请求时搬到相邻 user 消息；实测 3 provider × 3 model × 3 形状 = 9/9 正确，搬之前同形状 8/9 失败（对照组） |
| 模型选择器里不出现插件自己的路由 | ✅ 1.4.9：看图不再注册 adapter 路由，改在 `llm/stream` 里做请求投影，所以 `modelCatalog()` 里没有「模型名 (看图)」孪生项；离线 `_bridge_test.mjs` 把 `llm.registerAdapter()` 换成抛异常，**45/45** 断言通过，证明全程零注册 |
| 纯文本模型下粘图不再被入站拒绝 | ✅ 1.5.0：宿主入站闸门（`session/attachment-invalid`，横幅「当前模型不支持图片，请切换支持图片的模型」）调的是**公开** `llm.resolveModelInfo`，而 dsh-llm 内部派单走 `resolveModelInfoFor`，二者可分开。插件加载时把公开方法包一层：`visionBridge` 开且确有可用看图路由时给纯文本模型的 `inputModalities` 补 `image`，闸门放行；转述判定用加载前捕获的原方法，仍按真实能力转述。`visionBridge: false` 或无看图路由时不伪装，横幅照常 |
| 设置页可见并可改选识图模型 | ✅ 1.6.0：宿主注册只读回环路由 `GET /api/dsh-auto-image/vision` 返回 `{current, configured, auto, visionBridge, routes}`；`routes` 用 pristine resolver 扫真实识图路由（与 `pickVision` 同判据），`current` 是 `chooseVision` 对当前配置的实时回答。设置页「识图模型」下拉默认自动、可固定任一全模态模型（写 `visionProvider`+`visionModel`）；`visionBridge: false` 或无路由时如实显示。离线 `_admission_test.mjs` **40/40** 通过（含路由围栏 4 项：非回环 Host / 转发头 / 跨站标记 / 无路由诚实回退） |
| 升级后路由 401 → 重启宿主后 200 | ✅ 1.6.1：1.6.0 的条件注册在热重载 scope 下静默跳过 → 路由缺失 → `/api` 前缀网关答 401。1.6.1 把 `webServer` 加入 `inject` 并无条件注册；离线测试同步加 10 项路由断言（**40/40**）。注意：宿主主进程里已 import 的模块不会因重装 tgz 重新执行 `apply`，宿主一半的新代码需重启宿主 —— 判据 = 宿主主进程启动时间早于已装文件 mtime |

| 宿主 0.2.2-rc.5 上声明兼容 | ✅ 1.6.4：宿主 `release.version = 0.2.2-rc.5`（内嵌在 `resources/app.asar` 的 release manifest 里），desktop profile 装的是 1.6.3 且 `cordis.patch.yml` 中 `dsh-auto-image` 为 `disabled: false`；`GET /api/dsh-auto-image/vision` 返回 `200 {"ok":true,...}` 且 `routes` 非空 → 宿主一半在 rc.5 上实测可用。manifest 同时声明 `dsh.compatibility.dsh = ">=0.2.2-rc.5 <0.3.0"` 与 `dshReleases["0.2.2-rc.5"] = "compatible"`。只把实测过的那一版写成 `compatible`，rc.5 之前的 0.2.x 未逐一复测，因此不进声明范围、也不写 `compatible` |

两次端到端实跑：

- `image-01` → `1024x1024 image/jpeg`，`dsh-auto-image/images/generated-2026-10-03T06-04-52-889Z.jpg`
- `gpt-image-2` → `1254x1254 image/jpeg`，`dsh-auto-image/images/generated-2026-10-03T06-07-12-105Z.jpg`
