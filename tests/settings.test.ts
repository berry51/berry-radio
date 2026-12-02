import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, MIN_BITRATES, mergeSettings } from "../src/settings";

describe("mergeSettings", () => {
	it("缺字段时回落到 global + 128", () => {
		const settings = mergeSettings({ country: "CN" });
		expect(settings.scope).toBe("global");
		expect(settings.minBitrate).toBe(128);
	});

	it("非法 scope 回落 global，非法码率回落 128", () => {
		const settings = mergeSettings({ scope: "x", minBitrate: "高" });
		expect(settings.scope).toBe("global");
		expect(settings.minBitrate).toBe(128);
	});

	it("合法值原样保留", () => {
		const settings = mergeSettings({ scope: "country", minBitrate: 320 });
		expect(settings.scope).toBe("country");
		expect(settings.minBitrate).toBe(320);
	});

	it("空对象也用新默认值", () => {
		expect(mergeSettings(null)).toEqual(DEFAULT_SETTINGS);
	});
});

describe("MIN_BITRATES", () => {
	it("包含不限与 96/128/192/320 五档", () => {
		expect(MIN_BITRATES.map(([value]) => value)).toEqual([0, 96, 128, 192, 320]);
	});
});
