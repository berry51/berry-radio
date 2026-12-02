import { requestUrl } from "obsidian";
import type { SearchScope, Station } from "./types";
import { isHlsUrl, isHttpUrl, normalizeBitrate, rankCandidates } from "./query";

const MIRRORS = [
	"https://de1.api.radio-browser.info/json",
	"https://nl1.api.radio-browser.info/json",
	"https://fi1.api.radio-browser.info/json",
	"https://at1.api.radio-browser.info/json",
];

const CACHE_TTL = 5 * 60 * 1000;

function text(value: unknown): string {
	return typeof value === "string" ? value.trim() : "";
}

function num(value: unknown): number {
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : 0;
}

function toStation(raw: Record<string, unknown>): Station | null {
	const name = text(raw["name"]);
	const url = text(raw["url_resolved"]) || text(raw["url"]);
	if (!name || !url) return null;

	const tagSource = text(raw["tags"]);
	const tags = tagSource
		? tagSource
				.split(",")
				.map((tag) => tag.trim())
				.filter((tag) => tag.length > 0)
				.slice(0, 8)
		: [];

	const codec = text(raw["codec"]);

	return {
		id: text(raw["stationuuid"]) || url,
		name,
		url,
		tags,
		codec,
		bitrate: normalizeBitrate(codec, num(raw["bitrate"])),
		country: text(raw["country"]),
		favicon: text(raw["favicon"]),
		isHls: num(raw["hls"]) === 1 || isHlsUrl(url),
		ok: num(raw["lastcheckok"]) === 1,
		clicks: num(raw["clickcount"]),
		source: "directory",
		language: text(raw["language"]).toLowerCase(),
	};
}

export interface DirectoryOptions {
	allowHttp: () => boolean;
}

export interface SearchOptions {
	query?: string;
	country?: string;
	tag?: string;
	limit?: number;
	/** 默认 global：不限地区。 */
	scope?: SearchScope;
	/** 最低码率（kbps）。0 表示不限；码率未知（0）的台永远保留。 */
	minBitrate?: number;
}

export interface SearchResult {
	stations: Station[];
	/** 因为达标结果太少而放宽过码率下限 */
	relaxed: boolean;
}

export class RadioDirectory {
	private readonly cache = new Map<string, { at: number; result: SearchResult }>();

	constructor(private readonly options: DirectoryOptions) {}

	/** 目录搜索，返回按可播性排序的候选。 */
	async search(options: SearchOptions = {}): Promise<SearchResult> {
		const query = (options.query ?? "").trim();
		const country = options.country ?? "";
		const tag = options.tag ?? "";
		const limit = options.limit ?? 60;
		const scope: SearchScope = options.scope ?? "global";
		const minBitrate = options.minBitrate ?? 0;
		const useCountry = scope === "country" && country.length > 0;

		const key = [
			useCountry ? country : "",
			query.toLowerCase(),
			tag,
			limit,
			this.options.allowHttp() ? "http" : "https",
			scope,
			minBitrate,
		].join("|");
		const cached = this.cache.get(key);
		if (cached && Date.now() - cached.at < CACHE_TTL) return cached.result;

		const params = new URLSearchParams({
			hidebroken: "true",
			reverse: "true",
			// 设了码率下限就按码率倒序并放大抓取量，否则维持按热度
			order: minBitrate > 0 ? "bitrate" : "clickcount",
			limit: String(minBitrate > 0 ? Math.max(limit * 3, 120) : limit),
		});
		if (useCountry) params.set("countrycode", country);
		if (query) params.set("name", query.slice(0, 80));
		if (tag) {
			params.set("tag", tag);
			params.set("tagExact", "true");
		}

		const payload = await this.request(`/stations/search?${params.toString()}`);
		let stations = this.normalize(payload);
		let relaxed = false;

		if (minBitrate > 0) {
			// 码率 0 是「目录不知道」，不是「低码率」，因此不参与过滤
			stations = stations.filter((station) => station.bitrate === 0 || station.bitrate >= minBitrate);
			stations = stations.slice(0, limit);
			if (stations.length < 5) {
				const fallback = await this.search({ ...options, minBitrate: 0, scope });
				const result: SearchResult = { stations: fallback.stations.slice(0, limit), relaxed: true };
				this.cache.set(key, { at: Date.now(), result });
				return result;
			}
		} else {
			stations = stations.slice(0, limit);
		}

		const result: SearchResult = { stations, relaxed };
		this.cache.set(key, { at: Date.now(), result });
		return result;
	}

	/**
	 * 把代码块里的查询词解析成一组按优先级排列的候选，供播放器逐个尝试。
	 * 按名字解析不该被码率下限过滤；先按地区找，找不到再放开到全球。
	 */
	async resolveCandidates(query: string, country: string): Promise<Station[]> {
		const local = await this.search({
			query,
			country,
			scope: country ? "country" : "global",
			limit: 24,
			minBitrate: 0,
		});
		if (local.stations.length > 0) return local.stations;
		if (!country) return [];

		const global = await this.search({ query, scope: "global", limit: 24, minBitrate: 0 });
		return global.stations;
	}

	clear(): void {
		this.cache.clear();
	}

	private normalize(payload: unknown): Station[] {
		if (!Array.isArray(payload)) return [];
		const allowHttp = this.options.allowHttp();
		const stations: Station[] = [];
		for (const entry of payload) {
			if (typeof entry !== "object" || entry === null) continue;
			const station = toStation(entry as Record<string, unknown>);
			if (!station) continue;
			if (!allowHttp && isHttpUrl(station.url)) continue;
			stations.push(station);
		}
		return rankCandidates(stations);
	}

	private async request(path: string): Promise<unknown> {
		let lastError: unknown = null;
		for (const base of MIRRORS) {
			try {
				const response = await requestUrl({ url: `${base}${path}`, method: "GET" });
				return response.json;
			} catch (error) {
				lastError = error;
			}
		}
		const detail = lastError instanceof Error ? lastError.message : "";
		throw new Error(detail ? `无法连接电台目录（${detail}）` : "无法连接电台目录");
	}
}
