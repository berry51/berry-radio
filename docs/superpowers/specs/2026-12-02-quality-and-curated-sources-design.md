# Berry Radio · 音质下限与精选源（0.10.0）设计

- 日期：2026-12-02
- 状态：待批准
- 关联：`DESIGN.md`（视觉与功能锚）、`manifest.json`（0.9.2）

## 1. 意图与原因

现状：插件只播 radio-browser 目录里的直播流，默认 `country = "CN"`。用户的真实感受是"频道单调、音质差"，原话是"想加入一些网络上更多的音频"。

实测证据（2026-12-02 直接调 radio-browser 接口取得）：

- CN 区按热度前 500 台：**423 台 bitrate = 0**，仅 22 台 >128kbps，233 台是 HLS（多为县级 FM 转播与电视台伴音）。
- 同一目录里存在大量高音质源：SomaFM 320k MP3、Radio Paradise 320k AAC、NTS 256k、KEXP 162k AAC、Radio Swiss 192k AAC。
- 这些源被三处逻辑挡住：`RadioDirectory.search()` **无条件带 `countrycode`**；`rankCandidates()` 的打分**不含码率**；请求**未传码率下限**。

结论：这不是"缺内容源"，是"查询策略把好内容挡在门外"。因此本次不引入新的内容平台，只修查询策略，并补一份人工核验过的精选源。

## 2. 目标 / 非目标 / 反目标

**目标**

1. 默认列表里出现高码率音乐台，且码率在列表里可见。
2. 一次点击能在"全球高音质"与"本地电台"之间切换。
3. 提供一份不依赖目录接口的精选集（30 台，全部实测可播），断网时仍能列出名字。
4. **中文台与国际台在列表里分开呈现，任何模式下都不混排。**

**非目标**

- 不做点播（单曲、专辑、歌单），不做进度条与拖动，不做本地文件播放。
- 不接 YouTube、Spotify、Apple Music 等需要登录或版权授权的内容平台。
- 不改 `src/player.ts`，不改控制区布局。

**反目标**（技术上能做到，但算失败）

- 精选集变成第二套播放器或第二套控制区。
- 为了高码率把中文电台挤出列表，让用户找不到原来的台（**中国之声的 `bitrate` 就是 0**，见 §4.4 的处理）。
- 出现"码率达标但列表为空"的状态。

## 3. 约束

- `DESIGN.md` 是唯一视觉锚：all-sharp、单一强调色 `#d86d43`、控制区恒定一行、没有上一曲/下一曲。本次不新增圆角、不新增颜色、不动控制区。
- `manifest.isDesktopOnly: false`：移动端必须可用，精选集必须是纯静态数据，不得依赖 Node API。
- 目录是公共免费服务，请求量保持克制，沿用现有 5 分钟缓存。
- 播放器刻意不设 `crossorigin`，不得因精选源改动这一决定。

## 4. 实现方案

考虑过三条：

| 方案 | 内容 | 取舍 | 结论 |
|---|---|---|---|
| **A. 修目录 + 精选集** | 放开地域、加码率下限与码率排序、内置静态精选源 | 不碰播放器与设计契约，一天量级；仍只有"台"的概念 | **选定** |
| B. A + 本地音频文件 | 把库里的 mp3/flac 当来源 | 无损、离线、零版权风险；但需要进度条/拖动/曲目切换，与"直播流没有进度"的功能契约冲突，设计成本约为 A 的三倍 | 本轮不做，记为后续独立项目 |
| C. YouTube | iframe 官方播放器 / 直取音频流 | iframe 引入第二播放实例，音量与状态失控；取流违反服务条款且签名频繁失效；音质无改善（常规档约 128kbps Opus） | 放弃 |

选 A 的理由：直接命中"单调"与"音质"两个痛点，且不触碰播放器代码与设计契约。

### 4.1 数据模型（`src/types.ts`）

```ts
export type StationSource = "directory" | "curated";

export interface Station {
  // …现有字段不变
  source: StationSource;   // 新增，必填
  language: string;        // 新增，必填；目录的 language 字段小写化，缺省为 ""
}
```

`source` 必填而非可选：`main.playStation()` 目前会拿台名回目录找镜像（`resolveCandidates`），精选台若走这条路会退化成同名低码率 FM。精选台必须直接用自己记下的地址。

### 4.2 码率归一化（`src/query.ts`）

```ts
export function normalizeBitrate(codec: string, raw: number): number;
```

目录里部分台把 bps 当 kbps 上报（实测 `128000`、`512000`）。规则：`raw >= 32000` 视为 bps，除以 1000 取整；其余原样返回。`1441`（FLAC）、`2560`（HLS 电视）不受影响。

`directory.toStation()` 与 `labels.describeStation()` 都必须走这个函数，否则列表会出现"128000kbps"。

### 4.3 打分（`src/query.ts`）

`reliabilityScore()` 增加码率项：

```ts
score += Math.min(normalizeBitrate(codec, bitrate), 320) * 0.5;
```

128k 加 64 分，320k 加 160 分。不足以推翻 `ok`（+1000）与直连编码（+300），只在"都能播"的台之间分出音质高低。码率未知（0）不加分。

### 4.4 目录查询（`src/directory.ts`）

`SearchOptions` 增加两个字段：

```ts
scope: "global" | "country";   // global 时不传 countrycode
minBitrate: number;            // 0 = 不限
```

行为：

- **一律按热度取窗口**（`order=clickcount`）。不得按码率排序：实测全球按原始码率倒序的前 180 条**全部**是把 bps 当 kbps 上报的台（512000/128000）与电视伴音（2560/10000），真实的高码率音乐台反而进不了窗口。码率只用于客户端打分与过滤。
- 设了下限时把窗口放大到 `max(limit * 3, 180)`，保证过滤后仍有足够的样本。
- **全球模式并入默认地区**：先取全球窗口，再用 `countrycode` 取一次默认地区窗口，合并去重。原因是中文台在全世界范围里排不进前几十（实测全球热度前 180 里只有 8 台中文台，按打分排完只剩 2 台在前 60），不并进来「中文」段会长期为空。
- **码率未知不排除**：过滤条件写成 `bitrate === 0 || bitrate >= minBitrate`。理由：`bitrate = 0` 表示"目录不知道"，不等于"低码率"；CN 区 423/500 台属于这一类，其中包含中国之声这类主力台。它们按质量分 0 沉到列表底部，但始终可见。
- 兜底：过滤后少于 5 条时，用 `minBitrate = 0` 重取一次，返回 `relaxed: true`。
- 缓存 key 加入 `scope` 与 `minBitrate`。

返回值改为 `{ stations: Station[]; relaxed: boolean }`。调用方共三处：`radio-view.ts`、`ui/picker.ts`、`directory.resolveCandidates()`，都要取 `.stations`。

### 4.5 `country` 与 `scope` 的关系

两个字段各管一件事，互不覆盖：

- `country`：**用户所在的地区**，只用于 `scope === "country"` 时的 `countrycode`，以及代码块解析的默认地区。切换 `scope` 不改写它。
- `scope`：本次搜索是否限制在该地区。

因此「全球」不是"清空国家"，而是一个独立开关；用户从全球切回本地时，原来选的地区还在。

`resolveCandidates(query, country)` **签名不变**，内部固定 `minBitrate: 0`（按名字解析不该被音质下限过滤），解析顺序：

1. 先按 `scope: "country"` + 传入的 `country` 搜索；
2. 结果为空时，用 `scope: "global"` 重试一次。

第 2 步是为了让"在全球列表里选中的非本地台"写进笔记后仍能解析出来，代价是一次额外请求，且只发生在失败路径上。

### 4.6 精选集（新增 `src/curated.ts`）

30 台 `Station` 常量，`source: "curated"`、`ok: true`、`clicks: 0`、`id: "curated:<slug>"`、`favicon: ""`。

**以下是已核验的最终清单，可直接照抄。** 核验方式：2026-12-02 用完整 Chrome UA `curl -r 0-2048` 请求，检查状态码与 `Content-Type`；下表 30 条全部通过。

| 组 | 台名（即代码块里写的名字） | URL | 编码 | 码率 |
|---|---|---|---|---|
| 电子 / 氛围 | SomaFM Groove Salad | `https://ice1.somafm.com/groovesalad-256-mp3` | MP3 | 256 |
| 电子 / 氛围 | SomaFM Drone Zone | `https://ice5.somafm.com/dronezone-256-mp3` | MP3 | 256 |
| 电子 / 氛围 | SomaFM Suburbs of Goa | `https://ice6.somafm.com/suburbsofgoa-128-aac` | AAC | 128 |
| 电子 / 氛围 | SomaFM Beat Blender | `https://ice5.somafm.com/beatblender-128-aac` | AAC | 128 |
| 电子 / 氛围 | SomaFM Fluid | `https://ice6.somafm.com/fluid-128-mp3` | MP3 | 128 |
| 电子 / 氛围 | SomaFM Deep Space One | `https://ice5.somafm.com/deepspaceone-128-mp3` | MP3 | 128 |
| 电子 / 氛围 | SomaFM Lush | `https://ice4.somafm.com/lush-128-mp3` | MP3 | 128 |
| 独立 / 另类 | NTS Radio 1 | `https://stream-relay-geo.ntslive.net/stream` | MP3 | 256 |
| 独立 / 另类 | SomaFM Indie Pop Rocks | `https://ice5.somafm.com/indiepop-128-aac` | AAC | 128 |
| 独立 / 另类 | WFMU | `https://stream0.wfmu.org/freeform-extrahigh-primary.aac` | AAC+ | 256 |
| 独立 / 另类 | ByteFM | `https://bytefm.stream14.radiohost.de/bytefm-mainhq_mp3-320` | MP3 | 320 |
| 独立 / 另类 | SomaFM PopTron | `https://ice2.somafm.com/poptron-128-mp3` | MP3 | 128 |
| 综合音乐 | Radio Paradise Main Mix | `https://stream.radioparadise.com/aac-320` | AAC | 320 |
| 综合音乐 | Radio Paradise Mellow Mix | `https://stream.radioparadise.com/mellow-320` | AAC | 320 |
| 综合音乐 | Radio Paradise Rock Mix | `https://stream.radioparadise.com/rock-320` | AAC | 320 |
| 综合音乐 | Radio Paradise Global Mix | `https://stream.radioparadise.com/global-320` | AAC | 320 |
| 爵士 / 古典 | Radio Swiss Jazz | `https://stream.srg-ssr.ch/srgssr/rsj/aac/192` | AAC | 192 |
| 爵士 / 古典 | Radio Swiss Classic | `https://stream.srg-ssr.ch/srgssr/rsc_de/aac/192` | AAC | 192 |
| 爵士 / 古典 | Radio Swiss Pop | `https://stream.srg-ssr.ch/srgssr/rsp/aac/192` | AAC | 192 |
| 爵士 / 古典 | Jazz24 | `https://knkx-live-a.edge.audiocdn.com/6285_256k` | AAC | 256 |
| 爵士 / 古典 | SomaFM Sonic Universe | `https://ice6.somafm.com/sonicuniverse-256-mp3` | MP3 | 256 |
| 怀旧 / 摇滚 | Radio Caroline | `https://happy.rcgoldserver.nl/listen/classic_rock/radio320.mp3` | MP3 | 320 |
| 怀旧 / 摇滚 | SomaFM Underground 80s | `https://ice6.somafm.com/u80s-256-mp3` | MP3 | 256 |
| 怀旧 / 摇滚 | SomaFM Left Coast 70s | `https://ice5.somafm.com/seventies-320-mp3` | MP3 | 320 |
| 怀旧 / 摇滚 | SomaFM Boot Liquor | `https://ice5.somafm.com/bootliquor-320-mp3` | MP3 | 320 |
| 怀旧 / 摇滚 | SomaFM Metal Detector | `https://ice2.somafm.com/metal-128-aac` | AAC | 128 |
| 怀旧 / 摇滚 | SomaFM Illinois Street Lounge | `https://ice2.somafm.com/illstreet-128-mp3` | MP3 | 128 |
| 公共广播 | KEXP | `https://kexp.streamguys1.com/kexp160.aac` | AAC | 162 |
| 公共广播 | KCRW | `https://streams.kcrw.com/news24_aac` | AAC | 256 |
| 公共广播 | KUTX | `https://streams.kut.org/4428_192.mp3` | MP3 | 192 |

`tags` 用现有分类 key，保证 chips 过滤能命中：电子与另类给 `["music"]`，爵士给 `["music","jazz"]`，古典给 `["music","classical"]`，公共广播给 `["music","public radio"]`。

**三个已知风险，写在文档里而不是藏着：**

1. **SomaFM 对 User-Agent 敏感**：裸 `Mozilla/5.0` 与 curl 默认 UA 返回 403，完整 Chrome UA 返回 206。Electron 的 `<audio>` 使用 Obsidian 的完整 UA，理论上可用，但**必须在真机验一次**。若不可用，把 SomaFM 那 15 条从数组里删掉即可，不改任何代码结构。
2. **Radio Paradise 的 FLAC 是 Ogg FLAC**（`Content-Type: application/ogg`），Chromium 对 Ogg 容器内 FLAC 的支持存疑，因此一律用 **320k AAC**。**本版不提供无损。**
3. **FIP（法国广播电台）被排除**：`icecast.radiofrance.fr` 在本次核验环境内连不通（TLS 连接失败），`direct.fipradio.fr` 返回 404。不作为精选源，留待用户在自有网络验证后再考虑。

精选台在笔记代码块里的解析顺序（`src/views/radio-block.ts` 的 `resolve()`）：先按名字精确匹配 `CURATED`（忽略大小写与首尾空白），未命中再走 `directory.resolveCandidates()`。这样精选台在断网时也能解析出来。

### 4.7 设置（`src/settings.ts`）

```ts
scope: "global" | "country";   // 默认 "global"
minBitrate: number;            // 默认 128
```

- 设置页"电台"分组新增两项：「搜索范围」（全球 / 仅默认地区）、「最低码率」（不限 / 96 / 128 / 192 / 320）。
- 老用户升级：`mergeSettings()` 对缺失字段回落默认，即 `global` + `128`。**这是一次有意的默认值变更**，需在 README 与设置说明里写清楚，用户可在两处一键改回。
- 改这两项时调用 `directory.clear()`，与现有国家切换一致。
- **`minBitrate` 只作用于目录搜索，不过滤精选集。** 精选集是人工挑的"每台最好的可用档"，不是搜索结果的子集；用它来过滤只会让"精选"变空，与目标 3 冲突。

### 4.8 界面（`src/views/radio-view.ts`）

- chips 首位增加「精选」，排在「全部」之后，作为与 `favorites` / `recent` 并列的 `mode: "curated"`，直接渲染 `CURATED`，不发请求。
- 国家下拉首项增加「全球」（值 `""`），与 `settings.scope` 联动：选「全球」即 `scope: "global"`，选具体国家即 `scope: "country"` 并把该值写入 `settings.country`。
- 行内 meta 沿用 `describeStation()`，归一化后自然显示 `320kbps`。
- 列表按 §4.10 分「中文 / 国际」两段渲染，中文在前。
- `relaxed` 为真时，列表顶部一条 `br-hint`：「没有找到 128kbps 以上的电台，已放宽限制」。
- 不新增图标、不新增颜色、不新增圆角。

### 4.9 选台弹窗（`src/ui/picker.ts`）

`StationPicker` 用于"插入电台"命令与状态栏的"搜索电台…"。改动：

- 用设置里的 `scope` 与 `minBitrate` 查目录，与列表行为保持一致（配合 §4.4 的"码率未知不排除"，搜索"中国之声"仍然能命中）。
- 先在 `CURATED` 里做名字包含匹配（忽略大小写），命中的置顶，再追加目录结果，总数仍截到 24。这样精选台有"可插入"路径，不必手写精确台名。

### 4.10 语言分离（中文 / 国际）

**要求（用户明确提出）**：中文台不能和其它台混在一起，必须单独分离出来。

**前置事实**（2026-12-02 实测）：`language=chinese` 且 `hidebroken` 的 60 台里，按码率倒序，除 HLS 电视伴音（bitrate 虚标 2560/10000）外，最高的中文台只有 128kbps；主流是 `qtfm.cn/…/64k.mp3` 这类 64k 转播。**中文侧不存在可放进"精选"的高音质源。** 因此分离只能靠分组呈现，不能靠给中文组补精选。

**判定规则**（`src/query.ts`，导出 `isChineseStation(station)`）：

按优先级，命中任一即为中文：

1. `language` 含 `chinese` 或 `cantonese`；
2. `country` ∈ {`China`, `Hong Kong`, `Taiwan`, `Macao`, `Macau`}；
3. `name` 含 CJK 字符（`/[\u4e00-\u9fa5]/`）。

第 3 条是兜底：目录里大量中文台的 `language` 字段是空的（实测 423/500 台码率未知，`language` 同样普遍缺失），只看字段会漏。

**呈现方式**：

- 浏览列表（`mode: "browse"`）与精选列表都按 `中文` → `国际` 两段渲染，**中文在前**。
- 段与段之间只用一条 11px / 500 / `--text-muted` 的小标题分隔，不新增卡片、不新增背景块、不新增颜色——与 `DESIGN.md` §5"层级靠字号+字重+颜色"一致。
- 某一段为空时整段不渲染（不出现空标题）。
- 精选模式下中文段为空，渲染一行说明：`中文电台目前最高 128kbps，切到「全部」按目录查看`。这是事实陈述，不是错误态。
- `favorites` / `recent` 两种模式同样分组，规则一致。
- 搜索有关键词时也分组：中文命中在前，国际命中在后。

**不做的事**：不新增「中文 / 国际」两个 chip（chips 已有 15 个，再加会挤成两行，且与"分组标题"重复表达同一件事）。

### 4.11 版本与文档

- `manifest.json` / `package.json` → `0.10.0`；`versions.json` 追加 `"0.10.0": "1.7.2"`。
- `README.md` 功能列表加"精选高音质电台"、"码率下限"、"中文与国际台分组"。
- `DESIGN.md` §2 补两句：电台来源分目录与精选两类，精选台不参与同名镜像回退；列表按中文/国际分段，段标题为 11px 弱化文字。

## 5. 用户已经定下的部分

- 走 A，不接 YouTube，不做点播。
- 精选集是本版核心交付之一，不是可选彩蛋。

## 6. 留给建造者决定

- 精选集的分组归属（上表已定名字、URL、码率，组名可微调）。
- `relaxed` 提示的措辞与位置细节。
- 是否给 `scope` / `minBitrate` 做设置页之外的快捷切换（本轮建议不做）。
- 测试粒度：至少覆盖 `normalizeBitrate`、带码率权重的 `rankCandidates`、`search()` 的 URL 构造与兜底分支、`resolveCandidates` 的全局重试。
