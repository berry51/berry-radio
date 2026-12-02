import type { Station } from "./types";

/** 代码块正文 → 查询词。多行折叠为空格，去掉包裹的引号与反引号。 */
export function normalizeQuery(raw: string): string {
	return raw
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0)
		.join(" ")
		.replace(/^["'`]+|["'`]+$/g, "")
		.trim();
}

export function isHlsUrl(url: string): boolean {
	return /\.m3u8(?:$|[?#])/i.test(url);
}

export function isHttpUrl(url: string): boolean {
	return /^http:\/\//i.test(url);
}

const DIRECT_CODECS = new Set(["MP3", "AAC", "AAC+", "OGG", "OPUS"]);

/**
 * 目录里部分台把 bps 当 kbps 上报（实测 128000、512000）。
 * 超过 32000 的一律视为 bps，折回 kbps；1441（FLAC）与 2560（HLS 电视）不受影响。
 */
export function normalizeBitrate(codec: string, raw: number): number {
	if (!Number.isFinite(raw) || raw <= 0) return 0;
	return raw >= 32000 ? Math.round(raw / 1000) : raw;
}

const CHINESE_COUNTRIES = ["China", "Hong Kong", "Taiwan", "Macao", "Macau"];
const CJK = /[\u4e00-\u9fa5]/;

/**
 * 中文台判定。目录里大量中文台的 language 字段是空的，只靠字段会把它们漏进国际段，
 * 因此按 language → 国家 → 台名含汉字 三级兜底。
 */
export function isChineseStation(station: Pick<Station, "language" | "country" | "name">): boolean {
	// 0.9.2 存下来的收藏没有 language 字段，读回来是 undefined
	const language = (station.language ?? "").toLowerCase();
	if (language.includes("chinese") || language.includes("cantonese")) return true;
	if (CHINESE_COUNTRIES.some((country) => station.country.includes(country))) return true;
	return CJK.test(station.name);
}

export interface StationGroup {
	label: string;
	entries: Array<{ station: Station; index: number }>;
}

/**
 * 按语言分段，中文在前，空段不出现。每条都带回它在原数组里的下标——
 * 列表分组后仍要用原下标点播，否则点中文段某行会播到国际段去。
 */
export function groupByLanguage(stations: Station[]): StationGroup[] {
	const chinese: StationGroup["entries"] = [];
	const intl: StationGroup["entries"] = [];
	stations.forEach((station, index) => {
		(isChineseStation(station) ? chinese : intl).push({ station, index });
	});

	const groups: StationGroup[] = [];
	if (chinese.length > 0) groups.push({ label: "中文", entries: chinese });
	if (intl.length > 0) groups.push({ label: "国际", entries: intl });
	return groups;
}

/**
 * 是否需要拿台名回目录找同名镜像。精选台用的是核验过的地址，
 * 回目录只会把它换成同名低码率台，因此排除。
 */
export function shouldResolveMirror(station: Station): boolean {
	return station.source !== "curated";
}

/** 直连音频流（MP3/AAC 等）在 Obsidian 里比 HLS 稳定得多，排序时加权。 */
export function isDirectAudio(codec: string): boolean {
	return DIRECT_CODECS.has((codec || "").toUpperCase());
}

export function dedupeByUrl(stations: Station[]): Station[] {
	const seen = new Set<string>();
	const result: Station[] = [];
	for (const station of stations) {
		if (seen.has(station.url)) continue;
		seen.add(station.url);
		result.push(station);
	}
	return result;
}

function reliabilityScore(station: Station): number {
	let score = 0;
	if (station.ok) score += 1000;
	if (isDirectAudio(station.codec)) score += 300;
	if (!isHttpUrl(station.url)) score += 100;
	// 码率只用来在「都能播」的台之间分高低，不足以推翻可播性与编码的排序
	score += Math.min(normalizeBitrate(station.codec, station.bitrate), 320) * 0.5;
	score += Math.min(station.clicks, 300);
	return score;
}

/**
 * 候选排序只按「能不能播」和热度，不按名称相似度。
 * 搜索接口本身已经按名称过滤，再拿同名优先去排序会把可播的源挤掉。
 */
export function rankCandidates(stations: Station[]): Station[] {
	return dedupeByUrl(stations)
		.map((station, index) => ({ station, index, score: reliabilityScore(station) }))
		.sort((a, b) => (b.score - a.score) || (a.index - b.index))
		.map((entry) => entry.station);
}

/** 生成代码块正文：站名放进 fenced code block，供命令插入使用。 */
export function buildBlockSource(stationName: string): string {
	const safe = stationName.replace(/```/g, "").trim();
	return ["```radio", safe, "```", ""].join("\n");
}
