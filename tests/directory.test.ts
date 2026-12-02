import { beforeEach, describe, expect, it } from "vitest";
import { __requests, __setHandler } from "obsidian";
import { RadioDirectory } from "../src/directory";

interface RowOptions {
	id?: string;
	name?: string;
	url?: string;
	codec?: string;
	bitrate?: number;
	country?: string;
	language?: string;
}

/** 目录接口返回的一条原始记录，字段名与 radio-browser 一致。 */
function row(overrides: RowOptions = {}): Record<string, unknown> {
	return {
		stationuuid: overrides.id ?? "id",
		name: overrides.name ?? "电台",
		url_resolved: overrides.url ?? "https://example.com/a.mp3",
		codec: overrides.codec ?? "MP3",
		bitrate: overrides.bitrate ?? 0,
		country: overrides.country ?? "China",
		language: overrides.language ?? "",
		hls: 0,
		lastcheckok: 1,
		clickcount: 0,
		tags: "",
		favicon: "",
	};
}

/** 五条各不相同的流，用来满足「过滤后至少 5 条」的兜底门槛。 */
function fiveRows(bitrate: number): Record<string, unknown>[] {
	return [1, 2, 3, 4, 5].map((n) =>
		row({ id: `s${n}`, url: `https://example.com/${n}.mp3`, bitrate, name: `台 ${n}` }),
	);
}

function directory(): RadioDirectory {
	return new RadioDirectory({ allowHttp: () => false });
}

function paramsOf(url: string): URLSearchParams {
	return new URL(url).searchParams;
}

beforeEach(() => {
	__requests.length = 0;
	__setHandler(null);
});

describe("搜索范围", () => {
	it("global 先查全球、再并入默认地区；country 只查该地区", async () => {
		const dir = directory();
		__setHandler(() => []);

		await dir.search({ scope: "global", country: "CN" });
		expect(__requests).toHaveLength(2);
		expect(paramsOf(__requests[0]).has("countrycode")).toBe(false);
		expect(paramsOf(__requests[1]).get("countrycode")).toBe("CN");

		__requests.length = 0;
		await dir.search({ scope: "country", country: "CN" });
		expect(__requests).toHaveLength(1);
		expect(paramsOf(__requests[0]).get("countrycode")).toBe("CN");
	});

	it("全球模式把默认地区的中文台并入结果", async () => {
		const dir = directory();
		let call = 0;
		__setHandler(() => {
			call += 1;
			if (call === 1) {
				// 全球窗口给足 6 条达标结果，确保不会走「放宽」兜底路径
				return fiveRows(320).concat([
					row({ id: "us", name: "KEXP", url: "https://example.com/us.mp3", bitrate: 320, country: "The United States Of America" }),
				]);
			}
			return [
				row({ id: "cn", name: "中国之声", url: "https://example.com/cn.mp3", bitrate: 0, country: "China", language: "chinese" }),
			];
		});

		const result = await dir.search({ scope: "global", country: "CN", minBitrate: 128, limit: 60 });

		expect(result.relaxed).toBe(false);
		expect(result.stations.map((station) => station.id)).toContain("cn");
	});
});

describe("码率下限", () => {
	it("设了下限仍按热度取，只放大抓取窗口", async () => {
		const dir = directory();
		__setHandler(() => fiveRows(320));

		await dir.search({ minBitrate: 128, limit: 20 });

		const params = paramsOf(__requests[0]);
		// 不能按码率排序：把 bps 当 kbps 上报的台（512000）与电视伴音会占满窗口
		expect(params.get("order")).toBe("clickcount");
		expect(Number(params.get("limit"))).toBeGreaterThanOrEqual(180);
	});

	it("码率未知的台不被下限排除", async () => {
		const dir = directory();
		__setHandler(() => [...fiveRows(0), row({ id: "low", url: "https://example.com/64.mp3", bitrate: 64 })]);

		const result = await dir.search({ minBitrate: 128, limit: 60 });

		expect(result.stations).toHaveLength(5);
		expect(result.stations.every((station) => station.bitrate === 0)).toBe(true);
	});

	it("过滤后不足 5 条时放宽并标记 relaxed", async () => {
		const dir = directory();
		let call = 0;
		__setHandler(() => {
			call += 1;
			if (call === 1) {
				return [
					row({ id: "a", url: "https://example.com/a.mp3", bitrate: 64 }),
					row({ id: "b", url: "https://example.com/b.mp3", bitrate: 48 }),
				];
			}
			return fiveRows(64);
		});

		const result = await dir.search({ minBitrate: 128, limit: 60 });

		expect(result.relaxed).toBe(true);
		expect(result.stations).toHaveLength(5);
		expect(__requests).toHaveLength(2);
		expect(paramsOf(__requests[1]).get("order")).toBe("clickcount");
	});
});

describe("字段归一", () => {
	it("language 缺失时归一为空串", async () => {
		const dir = directory();
		__setHandler(() => [{ ...row({ id: "a", url: "https://example.com/a.mp3" }), language: undefined }]);

		const result = await dir.search({ limit: 10 });

		expect(result.stations[0]?.language).toBe("");
	});

	it("把 bps 上报的码率折回 kbps", async () => {
		const dir = directory();
		__setHandler(() => [row({ id: "a", url: "https://example.com/a.mp3", bitrate: 128000 })]);

		const result = await dir.search({ limit: 10 });

		expect(result.stations[0]?.bitrate).toBe(128);
	});
});

describe("resolveCandidates", () => {
	it("本地命中时不再查全球", async () => {
		const dir = directory();
		__setHandler(() => fiveRows(128));

		const list = await dir.resolveCandidates("中国之声", "CN");

		expect(list).toHaveLength(5);
		expect(__requests).toHaveLength(1);
		expect(paramsOf(__requests[0]).get("countrycode")).toBe("CN");
	});

	it("本地为空时放开到全球重试", async () => {
		const dir = directory();
		let call = 0;
		__setHandler(() => (++call === 1 ? [] : fiveRows(128)));

		const list = await dir.resolveCandidates("KEXP", "CN");

		expect(list).toHaveLength(5);
		expect(__requests.length).toBeGreaterThan(1);
		expect(__requests.some((url) => !paramsOf(url).has("countrycode"))).toBe(true);
	});
});

describe("缓存", () => {
	it("相同参数命中缓存，不再发请求", async () => {
		const dir = directory();
		__setHandler(() => fiveRows(128));

		await dir.search({ minBitrate: 128, limit: 20 });
		await dir.search({ minBitrate: 128, limit: 20 });

		expect(__requests).toHaveLength(1);
	});

	it("缓存按 minBitrate 区分", async () => {
		const dir = directory();
		__setHandler(() => fiveRows(128));

		await dir.search({ minBitrate: 128, limit: 20 });
		await dir.search({ minBitrate: 0, limit: 20 });

		expect(__requests).toHaveLength(2);
	});
});
