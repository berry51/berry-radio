import { describe, expect, it } from "vitest";
import {
	buildBlockSource,
	dedupeByUrl,
	isChineseStation,
	isDirectAudio,
	isHlsUrl,
	isHttpUrl,
	normalizeBitrate,
	normalizeQuery,
	rankCandidates,
	groupByLanguage,
	shouldResolveMirror,
} from "../src/query";
import type { Station } from "../src/types";

function station(overrides: Partial<Station> = {}): Station {
	return {
		id: overrides.id ?? "id",
		name: overrides.name ?? "电台",
		url: overrides.url ?? "https://example.com/a.mp3",
		tags: overrides.tags ?? [],
		codec: overrides.codec ?? "MP3",
		bitrate: overrides.bitrate ?? 64,
		country: overrides.country ?? "China",
		isHls: overrides.isHls ?? false,
		ok: overrides.ok ?? true,
		clicks: overrides.clicks ?? 0,
		source: overrides.source ?? "directory",
		language: overrides.language ?? "",
	};
}

describe("normalizeQuery", () => {
	it("去掉首尾空白", () => {
		expect(normalizeQuery("  中国之声  ")).toBe("中国之声");
	});

	it("把多行折叠成空格", () => {
		expect(normalizeQuery("北京\n\n交通广播\n")).toBe("北京 交通广播");
	});

	it("去掉包裹的引号与反引号", () => {
		expect(normalizeQuery("`中国之声`")).toBe("中国之声");
	});

	it("空内容返回空串", () => {
		expect(normalizeQuery("   \n  ")).toBe("");
	});
});

describe("URL 与编码判定", () => {
	it("识别 HLS 地址", () => {
		expect(isHlsUrl("https://a/b/index.m3u8")).toBe(true);
		expect(isHlsUrl("https://a/b/index.m3u8?token=1")).toBe(true);
		expect(isHlsUrl("https://a/b/64k.mp3")).toBe(false);
	});

	it("识别 http 明文地址", () => {
		expect(isHttpUrl("http://a/b.mp3")).toBe(true);
		expect(isHttpUrl("https://a/b.mp3")).toBe(false);
	});

	it("识别直连音频编码", () => {
		expect(isDirectAudio("MP3")).toBe(true);
		expect(isDirectAudio("aac+")).toBe(true);
		expect(isDirectAudio("UNKNOWN")).toBe(false);
	});
});

describe("rankCandidates", () => {
	it("可播的 MP3 排在不可达的 HLS 之前", () => {
		const deadHls = station({ id: "dead", name: "中国之声", url: "https://dead.example/x.m3u8", codec: "UNKNOWN", isHls: true });
		const workingMp3 = station({ id: "good", name: "CNR-1 中国之声", url: "https://good.example/64k.mp3" });
		expect(rankCandidates([deadHls, workingMp3])[0]?.id).toBe("good");
	});

	it("同名电台不会因为名称完全一致而挤掉可播的源", () => {
		const exactButDead = station({ id: "exact", name: "中国之声", url: "https://dead/x.m3u8", codec: "UNKNOWN", isHls: true });
		const prefixAndAlive = station({ id: "alive", name: "CNR-1 中国之声", url: "https://good/64k.mp3" });
		expect(rankCandidates([exactButDead, prefixAndAlive])[0]?.id).toBe("alive");
	});

	it("探测未通过的源排在探测通过的源之后", () => {
		const unchecked = station({ id: "unchecked", url: "https://a/1.mp3", ok: false });
		const checked = station({ id: "checked", url: "https://a/2.mp3", ok: true });
		expect(rankCandidates([unchecked, checked])[0]?.id).toBe("checked");
	});

	it("同等条件下热度高的在前", () => {
		const cold = station({ id: "cold", url: "https://a/1.mp3", clicks: 1 });
		const hot = station({ id: "hot", url: "https://a/2.mp3", clicks: 200 });
		expect(rankCandidates([cold, hot])[0]?.id).toBe("hot");
	});

	it("按播放地址去重", () => {
		const first = station({ id: "a", url: "https://a/same.mp3", clicks: 10 });
		const second = station({ id: "b", url: "https://a/same.mp3", clicks: 5 });
		expect(rankCandidates([first, second])).toHaveLength(1);
	});

	it("空输入返回空数组", () => {
		expect(rankCandidates([])).toEqual([]);
	});

	it("同等情况下一律 320k 排在 64k 前", () => {
		const low = station({ id: "low", url: "https://a/64.mp3", bitrate: 64 });
		const high = station({ id: "high", url: "https://a/320.mp3", bitrate: 320 });
		expect(rankCandidates([low, high])[0].id).toBe("high");
	});
});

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

	it("旧版数据缺 language 字段时不抛错", () => {
		const legacy = { language: undefined as unknown as string, country: "", name: "KEXP" };
		expect(isChineseStation(legacy)).toBe(false);
	});
});

describe("groupByLanguage", () => {
	it("中文在前、各自保持原有相对顺序，并带回原始下标", () => {
		const a = station({ id: "a", name: "KEXP", country: "United States" });
		const b = station({ id: "b", name: "中国之声", language: "chinese" });
		const c = station({ id: "c", name: "NTS", country: "United Kingdom" });
		const d = station({ id: "d", name: "广东音乐之声" });

		const groups = groupByLanguage([a, b, c, d]);

		expect(groups.map((group) => group.label)).toEqual(["中文", "国际"]);
		expect(groups[0].entries.map((entry) => entry.station.id)).toEqual(["b", "d"]);
		expect(groups[0].entries.map((entry) => entry.index)).toEqual([1, 3]);
		expect(groups[1].entries.map((entry) => entry.index)).toEqual([0, 2]);
	});

	it("空的一段不出现", () => {
		const groups = groupByLanguage([station({ id: "a", name: "KEXP", country: "United States" })]);
		expect(groups.map((group) => group.label)).toEqual(["国际"]);
	});
});

describe("shouldResolveMirror", () => {
	it("精选台不做同名镜像回退", () => {
		expect(shouldResolveMirror(station({ source: "curated" }))).toBe(false);
		expect(shouldResolveMirror(station({ source: "directory" }))).toBe(true);
	});
});

describe("dedupeByUrl", () => {
	it("保留首次出现的条目", () => {
		const list = [station({ id: "1", url: "https://a" }), station({ id: "2", url: "https://a" })];
		expect(dedupeByUrl(list)).toHaveLength(1);
	});
});

describe("buildBlockSource", () => {
	it("生成可插入的 fenced 代码块", () => {
		expect(buildBlockSource("中国之声")).toBe("```radio\n中国之声\n```\n");
	});

	it("移除站名里的反引号，避免破坏代码块", () => {
		expect(buildBlockSource("a```b")).toBe("```radio\nab\n```\n");
	});
});
