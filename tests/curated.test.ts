import { describe, expect, it } from "vitest";
import { CURATED, findCurated } from "../src/curated";

describe("CURATED", () => {
	it("恰好 30 台", () => {
		expect(CURATED).toHaveLength(30);
	});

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

	it("未命中返回 null", () => {
		expect(findCurated("不存在的台")).toBeNull();
	});
});
