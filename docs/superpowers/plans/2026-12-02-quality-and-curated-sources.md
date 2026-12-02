# 音质下限与精选源（0.10.0）实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 subagent-driven-development（推荐）或 executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 让 Berry Radio 的列表默认出现高码率音乐台，并把中文台与国际台分开呈现，同时内置一份实测可播的精选集。

**架构：** 不引入新播放器、不改 `src/player.ts`。改动集中在查询层（`directory` / `query`）：新增搜索范围与码率下限、码率归一化与加权、语言判定；数据层新增静态精选源 `curated.ts`；呈现层（`radio-view` / `picker` / `radio-block`）按语言分组并接入精选源。

**技术栈：** TypeScript 5.9、Obsidian Plugin API 1.14（`requestUrl`）、esbuild、Vitest 2.1 + jsdom。

**规格：** `docs/superpowers/specs/2026-12-02-quality-and-curated-sources-design.md`（执行者两份都要读）

## 全局约束

- `src/player.ts` 一行不改；不设 `crossorigin`。
- 不新增 `border-radius`、不新增颜色、不新增图标；`--br-accent` 仍只有 `#d86d43` 一个值。
- 控制区恒定一行，不允许因为任何新增控件换行。
- 精选源必须是纯静态数据（`manifest.isDesktopOnly: false`，移动端要能跑），只用 `https://`。
- 目录请求沿用 5 分钟缓存，缓存 key 必须包含 `scope` 与 `minBitrate`。
- 版本号 `0.9.2` → `0.10.0`，`minAppVersion` 保持 `1.7.2`。
- 所有中文文案用简体中文，标点用全角。

## 文件结构

| 文件 | 职责 | 动作 |
|---|---|---|
| `src/types.ts` | `Station` 加 `source` / `language`；`ListMode` 加 `"curated"` | 修改 |
| `src/query.ts` | 纯函数：码率归一化、语言判定、分组、镜像回退判定、候选打分 | 修改 |
| `src/curated.ts` | 30 台精选源常量 + 按名查找 | 新建 |
| `src/directory.ts` | 目录查询：范围、码率下限、兜底、语言映射 | 修改 |
| `src/labels.ts` | `describeStation()` 走归一化码率 | 修改 |
| `src/settings.ts` | `scope` / `minBitrate` 字段、默认值、设置页两项 | 修改 |
| `src/views/radio-view.ts` | 精选入口、全球选项、语言分组渲染、放宽提示 | 修改 |
| `src/views/radio-block.ts` | 代码块先匹配精选源 | 修改 |
| `src/ui/picker.ts` | 精选匹配置顶、适配新的 `search()` 返回值 | 修改 |
| `src/main.ts` | 精选台跳过同名镜像回退 | 修改 |
| `tests/obsidian-stub.ts` | `requestUrl` 可注入响应并记录请求 | 修改 |
| `tests/query.test.ts` | 归一化、语言、分组、打分 | 修改 |
| `tests/curated.test.ts` | 精选集数据契约 | 新建 |
| `tests/directory.test.ts` | URL 构造、过滤、兜底、缓存 | 新建 |
| `tests/settings.test.ts` | 默认值与类型收敛 | 新建 |
| `tests/radio-block.test.ts` | 精选台不发目录请求 | 修改 |

## 审查重点（Review Focus）

1. **中文台被码率下限清空**：目录里 423/500 台 `bitrate = 0`（中国之声就在其中）。设 128 下限后，用户必须仍能在列表里看到这些台，而不是列表里只剩外国台。
2. **码率单位误判**：部分台把 bps 当 kbps 上报（`128000`）。用户看到的必须是 `128kbps`，排序也必须按 128 而不是 128000。
3. **精选台被同名镜像回退降级**：从精选里选 `SomaFM Groove Salad`，不得因为回目录找同名台而变成某台 64kbps 的中文 FM。
4. **分组后点错台**：列表分组渲染后，点击行必须播它自己，不能因为下标错位播到隔壁段落的台。
5. **中文台被判成国际台**：大量中文台的 `language` 字段为空，只靠字段判断会让它们跑进「国际」段。

---

### 任务 1：Station 类型扩展与纯函数层

**文件：**
- 修改：`src/types.ts`
- 修改：`src/query.ts`
- 修改：`src/labels.ts`
- 测试：`tests/query.test.ts`、`tests/labels.test.ts`

**Interfaces：**
```ts
// src/types.ts
export type StationSource = "directory" | "curated";
export type ListMode = "browse" | "favorites" | "recent" | "curated";
export interface Station { /* 原字段 */ source: StationSource; language: string; }

// src/query.ts
export function normalizeBitrate(codec: string, raw: number): number
export function isChineseStation(station: Pick<Station, "language" | "country" | "name">): boolean
export function splitByLanguage(stations: Station[]): { chinese: Station[]; intl: Station[] }
export function shouldResolveMirror(station: Station): boolean

// src/labels.ts
export function describeStation(station: { name: string; tags: string[]; codec: string; bitrate: number }): string
```

- [ ] **步骤 1：编写失败的测试**

在 `tests/query.test.ts` 的 `station()` 工厂里补默认值 `source: "directory", language: ""`，然后新增：

```ts
describe("normalizeBitrate", () => {
  it("把 bps 上报的码率折回 kbps", () => {
    expect(normalizeBitrate("MP3", 128000)).toBe(128);
    expect(normalizeBitrate("AAC", 512000)).toBe(512);
  });
  it("kbps 值原样保留", () => {
    expect(normalizeBitrate("MP3", 320)).toBe(320);
    expect(normalizeBitrate("OGG", 1441)).toBe(1441);
    expect(normalizeBitrate("UNKNOWN", 2560)).toBe(2560);
    expect(normalizeBitrate("MP3", 0)).toBe(0);
  });
});

describe("isChineseStation", () => {
  it("language 命中即中文", () => {
    expect(isChineseStation({ language: "chinese,tibetan", country: "China", name: "x" })).toBe(true);
    expect(isChineseStation({ language: "cantonese,chinese", country: "Hong Kong", name: "x" })).toBe(true);
  });
  it("language 为空时按国家兜底", () => {
    expect(isChineseStation({ language: "", country: "Taiwan, Republic of China", name: "x" })).toBe(true);
  });
  it("language 与国家都缺失时按 CJK 台名兜底", () => {
    expect(isChineseStation({ language: "", country: "", name: "上海经典音乐广播" })).toBe(true);
    expect(isChineseStation({ language: "", country: "The United States Of America", name: "KEXP" })).toBe(false);
  });
});

describe("splitByLanguage", () => {
  it("中文在前、各自保持原有相对顺序", () => {
    const a = station({ id: "a", name: "KEXP", country: "United States" });
    const b = station({ id: "b", name: "中国之声", language: "chinese" });
    const c = station({ id: "c", name: "NTS", country: "United Kingdom" });
    const d = station({ id: "d", name: "广东音乐之声" });
    expect(splitByLanguage([a, b, c, d])).toEqual({ chinese: [b, d], intl: [a, c] });
  });
});

describe("shouldResolveMirror", () => {
  it("精选台不做同名镜像回退", () => {
    expect(shouldResolveMirror(station({ source: "curated" }))).toBe(false);
    expect(shouldResolveMirror(station({ source: "directory" }))).toBe(true);
  });
});
```

在 `rankCandidates` 的 describe 块里新增一条：

```ts
it("同等情况下一律 320k 排在 64k 前", () => {
  const low = station({ id: "low", bitrate: 64 });
  const high = station({ id: "high", bitrate: 320 });
  expect(rankCandidates([low, high])[0].id).toBe("high");
});
```

在 `tests/labels.test.ts` 新增：

```ts
it("把 bps 上报的码率显示成 kbps", () => {
  expect(describeStation({ name: "x", tags: [], codec: "MP3", bitrate: 128000 })).toBe("MP3 · 128kbps");
});
```

- [ ] **步骤 2：运行测试验证失败**

运行：`npm test -- tests/query.test.ts tests/labels.test.ts`
预期：FAIL，`normalizeBitrate is not a function` / 类型报错。

- [ ] **步骤 3：实现**

`src/types.ts`：加 `StationSource`、`Station` 两个必填字段、`ListMode` 增加 `"curated"`。

`src/query.ts`：
- `normalizeBitrate(codec, raw)`：`raw >= 32000` 时返回 `Math.round(raw / 1000)`，否则原样返回；非有限数返回 0。
- `isChineseStation()`：按 `language` 含 `chinese`/`cantonese` → `country` 命中 `China`/`Hong Kong`/`Taiwan`/`Macao`/`Macau`（`includes` 判断，兼容 `"Taiwan, Republic of China"`）→ `name` 命中 `/[\u4e00-\u9fa5]/` 的顺序返回。
- `splitByLanguage()`：单次遍历，保持相对顺序。
- `shouldResolveMirror()`：`station.source !== "curated"`。
- `reliabilityScore()` 增加 `score += Math.min(normalizeBitrate(station.codec, station.bitrate), 320) * 0.5`。

`src/labels.ts`：`describeStation()` 里显示码率前先调 `normalizeBitrate(station.codec, station.bitrate)`。

- [ ] **步骤 4：运行全量测试与类型检查**

运行：`npm run typecheck && npm test`
预期：typecheck 报出所有缺 `source`/`language` 的 `Station` 字面量。逐个补齐：`src/directory.ts` 的 `toStation()` 返回 `source: "directory"`、`language: text(raw["language"]).toLowerCase()`；`tests/store.test.ts` 与 `tests/radio-block.test.ts` 里的字面量补 `source: "directory", language: ""`。补齐后再次运行，预期全绿。

- [ ] **步骤 5：Commit**

```bash
git add -A && git commit -m "feat: 码率归一化与中文台判定"
```

---

### 任务 2：精选源数据

**文件：**
- 创建：`src/curated.ts`
- 测试：`tests/curated.test.ts`

**Interfaces：**
```ts
export const CURATED: readonly Station[]
export function findCurated(name: string): Station | null
```

- [ ] **步骤 1：编写失败的测试**

`tests/curated.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { CURATED, findCurated } from "../src/curated";

describe("CURATED", () => {
  it("恰好 30 台", () => { expect(CURATED).toHaveLength(30); });
  it("id 与 url 都不重复", () => {
    expect(new Set(CURATED.map((s) => s.id)).size).toBe(30);
    expect(new Set(CURATED.map((s) => s.url)).size).toBe(30);
  });
  it("全部 https、非 HLS、已知码率、标记为 curated 且可用", () => {
    for (const s of CURATED) {
      expect(s.url.startsWith("https://")).toBe(true);
      expect(s.isHls).toBe(false);
      expect(s.bitrate).toBeGreaterThan(0);
      expect(s.ok).toBe(true);
      expect(s.source).toBe("curated");
      expect(s.id.startsWith("curated:")).toBe(true);
      expect(s.name.trim().length).toBeGreaterThan(0);
    }
  });
});

describe("findCurated", () => {
  it("忽略大小写与首尾空白", () => {
    expect(findCurated("  somafm groove salad ")?.id).toBe("curated:somafm-groove-salad");
  });
  it("未命中返回 null", () => { expect(findCurated("不存在的台")).toBeNull(); });
});
```

- [ ] **步骤 2：运行测试验证失败**

运行：`npm test -- tests/curated.test.ts`
预期：FAIL，`Cannot find module '../src/curated'`。

- [ ] **步骤 3：实现 `src/curated.ts`**

照抄规格 §4.6 表格的 30 条，`id` 用 `curated:<kebab-slug>`，`favicon: ""`、`clicks: 0`、`ok: true`、`source: "curated"`、`isHls: false`、`country` 用目录里的国家名（US / GB / DE / CH）。`tags` 按规格：电子与另类 `["music"]`，爵士 `["music","jazz"]`，古典 `["music","classical"]`，公共广播 `["music","public radio"]`。

`findCurated(name)`：`name.trim().toLowerCase()` 后与 `CURATED` 逐条比较，命中返回该条，否则 `null`。

- [ ] **步骤 4：运行测试验证通过**

运行：`npm test -- tests/curated.test.ts`
预期：PASS（6 条）。

- [ ] **步骤 5：Commit**

```bash
git add src/curated.ts tests/curated.test.ts && git commit -m "feat: 内置 30 台实测可播精选源"
```

---

### 任务 3：目录查询的范围、码率下限与兜底

**文件：**
- 修改：`src/directory.ts`
- 修改：`tests/obsidian-stub.ts`
- 测试：`tests/directory.test.ts`（新建）

**Interfaces：**
```ts
export interface SearchOptions {
  query?: string; country?: string; tag?: string; limit?: number;
  scope?: "global" | "country";
  minBitrate?: number;
}
export interface SearchResult { stations: Station[]; relaxed: boolean }
export class RadioDirectory {
  async search(options?: SearchOptions): Promise<SearchResult>
  async resolveCandidates(query: string, country: string): Promise<Station[]>
  clear(): void
}
```

- [ ] **步骤 1：让测试能控制 `requestUrl`**

修改 `tests/obsidian-stub.ts`：

```ts
export const __requests: string[] = [];
let handler: ((url: string) => unknown) | null = null;
export function __setHandler(fn: ((url: string) => unknown) | null): void { handler = fn; }
export async function requestUrl(params: { url: string }): Promise<{ json: unknown }> {
  __requests.push(params.url);
  return { json: handler ? handler(params.url) : [] };
}
```

- [ ] **步骤 2：编写失败的测试**

`tests/directory.test.ts`：用 `__setHandler` 按 URL 返回不同 payload，`beforeEach` 里 `__requests.length = 0`。

```ts
it("global 不带 countrycode，country 带", async () => { /* 断言 __requests[0] 不含/含 countrycode=CN */ });
it("minBitrate 大于 0 时按码率倒序请求", async () => {
  /* 断言 URL 含 order=bitrate、reverse=true、limit>=120 */
});
it("码率未知的台不被下限排除", async () => {
  /* payload 含 bitrate 0 与 bitrate 64 两条，minBitrate 128，结果只剩 bitrate 0 那条 */
});
it("过滤后不足 5 条时放宽并标记 relaxed", async () => {
  /* 首次返回 2 条低于下限，二次返回充足；expect(res.relaxed).toBe(true) 且 __requests.length === 2 */
});
it("language 缺失时归一为空串", async () => { /* payload 无 language 字段 → station.language === "" */ });
it("相同参数命中缓存，不再发请求", async () => { /* 连续两次 search，__requests.length === 1 */ });
it("缓存按 minBitrate 区分", async () => { /* 128 与 0 各发一次 */ });
```

- [ ] **步骤 3：运行测试验证失败**

运行：`npm test -- tests/directory.test.ts`
预期：FAIL，`search()` 返回的不是 `{ stations, relaxed }`。

- [ ] **步骤 4：实现**

- `toStation()` 增加 `source: "directory"`、`language: text(raw["language"]).toLowerCase()`、`bitrate: normalizeBitrate(codec, num(raw["bitrate"]))`。
- `search()` 返回 `SearchResult`；`scope` 默认 `"global"`，只有 `"country"` 且 `country` 非空时才 `params.set("countrycode", ...)`。
- `minBitrate > 0` 时：`params.set("order", "bitrate")`、`params.set("reverse", "true")`、`limit` 用 `Math.max(limit * 3, 120)`；请求后过滤 `station.bitrate === 0 || station.bitrate >= minBitrate`，再 `rankCandidates`，再 `slice(0, limit)`。
- 过滤后 `length < 5`：用 `minBitrate: 0` 递归调用一次（加内部参数避免死循环），返回 `{ stations: 第二次结果, relaxed: true }`。
- 缓存 key 加 `scope` 与 `minBitrate`。
- `resolveCandidates(query, country)` 固定 `minBitrate: 0`；先 `scope: "country"` 搜索，结果为空时用 `scope: "global"` 重试，仍为空返回 `[]`。

- [ ] **步骤 5：运行测试验证通过**

运行：`npm test -- tests/directory.test.ts`
预期：PASS（7 条）。

- [ ] **步骤 6：Commit**

```bash
git add src/directory.ts tests/directory.test.ts tests/obsidian-stub.ts && git commit -m "feat: 目录支持搜索范围与码率下限"
```

---

### 任务 4：设置项

**文件：**
- 修改：`src/settings.ts`
- 测试：`tests/settings.test.ts`（新建）

**Interfaces：**
```ts
export type SearchScope = "global" | "country";
export interface BerryRadioSettings { /* 原字段 */ scope: SearchScope; minBitrate: number; }
export const MIN_BITRATES: ReadonlyArray<readonly [number, string]>;
```

- [ ] **步骤 1：编写失败的测试**

`tests/settings.test.ts`：

```ts
it("缺字段时回落到 global + 128", () => {
  const s = mergeSettings({ country: "CN" });
  expect(s.scope).toBe("global");
  expect(s.minBitrate).toBe(128);
});
it("非法 scope 回落 global，非法码率回落 128", () => {
  expect(mergeSettings({ scope: "x", minBitrate: "高" }).scope).toBe("global");
  expect(mergeSettings({ scope: "x", minBitrate: "高" }).minBitrate).toBe(128);
});
it("合法值原样保留", () => {
  expect(mergeSettings({ scope: "country", minBitrate: 320 }).minBitrate).toBe(320);
});
```

- [ ] **步骤 2：运行测试验证失败**

运行：`npm test -- tests/settings.test.ts`
预期：FAIL，`s.scope` 为 `undefined`。

- [ ] **步骤 3：实现**

- `SearchScope`、`MIN_BITRATES = [[0,"不限"],[96,"96kbps"],[128,"128kbps"],[192,"192kbps"],[320,"320kbps"]]`。
- `DEFAULT_SETTINGS` 加 `scope: "global"`、`minBitrate: 128`。
- `mergeSettings()` 加收敛：`raw["scope"] === "country" ? "country" : "global"`；`minBitrate` 取数字且属于 `MIN_BITRATES` 的取值，否则 128。
- 设置页"电台"分组，在国家下拉之后插入两个 `new Setting`：「搜索范围」下拉（全球 / 仅默认地区）、「最低码率」下拉（遍历 `MIN_BITRATES`）；两者 `onChange` 都先写 `settings`、`this.plugin.directory.clear()`、`await saveSettings()`、`this.plugin.refreshViews()`。

- [ ] **步骤 4：运行测试验证通过**

运行：`npm test -- tests/settings.test.ts`
预期：PASS（3 条）。

- [ ] **步骤 5：Commit**

```bash
git add src/settings.ts tests/settings.test.ts && git commit -m "feat: 设置项支持搜索范围与最低码率"
```

---

### 任务 5：列表视图（精选入口、全球选项、语言分组）

**文件：**
- 修改：`src/views/radio-view.ts`
- 测试：手动验收（分组逻辑已在任务 1 单测）

**Interfaces：**
- 使用 `splitByLanguage()`、`CURATED`、`SearchResult`；`fetchStations()` 内部改为 `const { stations, relaxed } = await this.plugin.directory.search(...)`。

- [ ] **步骤 1：接入新的 `search()` 返回值**

`fetchStations()` 里解构 `{ stations, relaxed }`，新增私有字段 `private relaxed = false`，用于渲染提示。

- [ ] **步骤 2：加「精选」入口**

`renderChips()` 在「全部」之后插入 `add("精选", this.mode === "curated", ...)`，点击设 `mode = "curated"` 并 `fetchStations()`。`fetchStations()` 开头对 `mode === "curated"` 直接赋值 `this.stations = [...CURATED]`、`this.status = "idle"`、`renderList()`，不发请求。

- [ ] **步骤 3：国家下拉加「全球」**

`build()` 里创建 `<select>` 时先插入 `option` 值 `""`、文案「全球」，并按 `settings.scope` 决定选中项；`change` 处理改为：`value === ""` → `scope = "global"`；否则 `scope = "country"` 且 `settings.country = value`。都要 `directory.clear()`、`saveSettings()`、`fetchStations()`。

- [ ] **步骤 4：分组渲染**

`renderList()` 改为：`const { chinese, intl } = splitByLanguage(this.stations)`，依次渲染两段。**必须保留原始下标**——先 `const indexed = this.stations.map((station, index) => ({ station, index }))`，再按 `isChineseStation(station)` 分成两组，`buildRow(station, index)` 传原始 `index`，保证 `playStations(this.stations, index)` 点谁播谁。段标题用 `this.listEl.createDiv({ cls: "br-group", text: "中文" })`，空段不渲染。

- [ ] **步骤 5：放宽提示**

`renderList()` 在列表最前面，`this.relaxed && this.mode === "browse"` 时渲染 `createDiv({ cls: "br-hint", text: \`没有找到 ${this.plugin.settings.minBitrate}kbps 以上的电台，已放宽限制\` })`。

- [ ] **步骤 6：补样式**

`styles.css` 增加 `.br-group`：`font-size: 11px; font-weight: 500; color: var(--text-muted); padding: 10px 0 4px; letter-spacing: 0.02em;`。**不得有 `border-radius`、不得有背景色。**

- [ ] **步骤 7：手动验收**

运行：`npm run build`，把 `main.js` / `manifest.json` / `styles.css` 拷进测试库，打开侧栏，逐条核对：精选 30 台可播、切「全球」列表变成国际台、「中文」段在前且点行播的是该行、最低码率设 320 后中文段仍在（码率未知的台保留）。
预期：全部符合；控制台零报错。

- [ ] **步骤 8：Commit**

```bash
git add src/views/radio-view.ts styles.css && git commit -m "feat: 列表按中文与国际分组并接入精选源"
```

---

### 任务 6：代码块与选台弹窗接入精选源

**文件：**
- 修改：`src/views/radio-block.ts`
- 修改：`src/ui/picker.ts`
- 修改：`src/main.ts`
- 测试：`tests/radio-block.test.ts`

**Interfaces：**
- `findCurated(name)`、`shouldResolveMirror(station)`、`CURATED`。

- [ ] **步骤 1：编写失败的测试**

`tests/radio-block.test.ts` 新增：

```ts
it("台名命中精选源时不请求目录", async () => {
  /* 用 query = "SomaFM Groove Salad" 挂载 block，等待 resolve 完成
     expect(host.directory.resolveCandidates).not.toHaveBeenCalled();
     且渲染出的台名包含 "SomaFM Groove Salad" */
});
```

- [ ] **步骤 2：运行测试验证失败**

运行：`npm test -- tests/radio-block.test.ts`
预期：FAIL，`resolveCandidates` 被调用。

- [ ] **步骤 3：实现**

- `radio-block.ts` 的 `resolve()`：先 `const curated = findCurated(query)`；命中则 `this.candidates = [curated]`、`applyStation(curated)`、设 `data-state="ready"`、`sync()`，直接 return，不走目录。
- `picker.ts` 的 `getSuggestions()`：解构 `{ stations }`；`const local = CURATED.filter(s => s.name.toLowerCase().includes(trimmed.toLowerCase()))`；返回 `[...local, ...stations].slice(0, 24)`。`trimmed` 为空时只返回目录结果，避免一打开就刷 30 条。
- `main.ts` 的 `playStation()`：`if (!shouldResolveMirror(station)) { await this.playStationCandidates([station]); return; }` 放在最前面。

- [ ] **步骤 4：运行测试验证通过**

运行：`npm test`
预期：全绿。

- [ ] **步骤 5：Commit**

```bash
git add src/views/radio-block.ts src/ui/picker.ts src/main.ts tests/radio-block.test.ts && git commit -m "feat: 代码块与选台弹窗支持精选源"
```

---

### 任务 7：版本与文档

**文件：**
- 修改：`manifest.json`、`package.json`、`versions.json`、`README.md`、`DESIGN.md`

- [ ] **步骤 1：改版本号**

`manifest.json` 与 `package.json` 的 `version` 改 `0.10.0`；`versions.json` 追加 `"0.10.0": "1.7.2"`。

- [ ] **步骤 2：改 README**

功能列表加三条：精选高音质电台（30 台，最高 320kbps）、最低码率下限、中文与国际台分组。并在升级说明里写明：**默认搜索范围由「仅默认地区」改为「全球」，默认最低码率 128kbps**，两处都可在设置里改回。

- [ ] **步骤 3：改 DESIGN.md**

§2 补两句：电台来源分目录与精选两类，精选台不参与同名镜像回退；列表按中文/国际分段，段标题为 11px 弱化文字，不是卡片。

- [ ] **步骤 4：全量验收**

运行：`npm run build && npm test`
预期：build 通过、测试全绿。再运行 `node scripts/verify-shape.cjs`（若需 Obsidian 环境则跳过并记录），确认 `border-radius` 违规数为 0。

- [ ] **步骤 5：Commit**

```bash
git add -A && git commit -m "0.10.0: 音质下限、精选源与中文台分组"
```

---

## 自检记录

- 规格覆盖：§4.1 → 任务 1；§4.2 → 任务 1；§4.3 → 任务 1；§4.4 → 任务 3；§4.5 → 任务 3；§4.6 → 任务 2；§4.7 → 任务 4；§4.8 → 任务 5；§4.9 → 任务 6；§4.10 → 任务 1（判定）+ 任务 5（渲染）；§4.11 → 任务 7。无遗漏。
- 审查重点 1 → 任务 3 步骤 2「码率未知的台不被下限排除」；2 → 任务 1 步骤 1「normalizeBitrate」+ labels 断言；3 → 任务 1「shouldResolveMirror」+ 任务 6 步骤 1；4 → 任务 5 步骤 4 明确保留原始下标；5 → 任务 1「language 为空时按国家兜底」「CJK 台名兜底」。
