import type { Station } from "./types";

/**
 * 精选电台：人工核验过可播的高码率直连流（2026-12-02 逐条实测状态码与 Content-Type）。
 * 纯静态数据，不走目录接口，移动端与断网时同样可用。
 * 新增条目必须先实测：https、非 HLS、码率已知，否则 tests/curated.test.ts 会拦下。
 */
type CuratedRow = readonly [
	slug: string,
	name: string,
	url: string,
	codec: string,
	bitrate: number,
	country: string,
	tags: readonly string[],
];

const ROWS: readonly CuratedRow[] = [
	// 电子 / 氛围
	["somafm-groove-salad", "SomaFM Groove Salad", "https://ice1.somafm.com/groovesalad-256-mp3", "MP3", 256, "The United States Of America", ["music"]],
	["somafm-drone-zone", "SomaFM Drone Zone", "https://ice5.somafm.com/dronezone-256-mp3", "MP3", 256, "The United States Of America", ["music"]],
	["somafm-suburbs-of-goa", "SomaFM Suburbs of Goa", "https://ice6.somafm.com/suburbsofgoa-128-aac", "AAC", 128, "The United States Of America", ["music"]],
	["somafm-beat-blender", "SomaFM Beat Blender", "https://ice5.somafm.com/beatblender-128-aac", "AAC", 128, "The United States Of America", ["music"]],
	["somafm-fluid", "SomaFM Fluid", "https://ice6.somafm.com/fluid-128-mp3", "MP3", 128, "The United States Of America", ["music"]],
	["somafm-deep-space-one", "SomaFM Deep Space One", "https://ice5.somafm.com/deepspaceone-128-mp3", "MP3", 128, "The United States Of America", ["music"]],
	["somafm-lush", "SomaFM Lush", "https://ice4.somafm.com/lush-128-mp3", "MP3", 128, "The United States Of America", ["music"]],

	// 独立 / 另类
	["nts-radio-1", "NTS Radio 1", "https://stream-relay-geo.ntslive.net/stream", "MP3", 256, "The United Kingdom Of Great Britain And Northern Ireland", ["music"]],
	["somafm-indie-pop-rocks", "SomaFM Indie Pop Rocks", "https://ice5.somafm.com/indiepop-128-aac", "AAC", 128, "The United States Of America", ["music"]],
	["wfmu", "WFMU", "https://stream0.wfmu.org/freeform-extrahigh-primary.aac", "AAC+", 256, "The United States Of America", ["music"]],
	["bytefm", "ByteFM", "https://bytefm.stream14.radiohost.de/bytefm-mainhq_mp3-320", "MP3", 320, "Germany", ["music"]],
	["somafm-poptron", "SomaFM PopTron", "https://ice2.somafm.com/poptron-128-mp3", "MP3", 128, "The United States Of America", ["music"]],

	// 综合音乐
	["radio-paradise-main", "Radio Paradise Main Mix", "https://stream.radioparadise.com/aac-320", "AAC", 320, "The United States Of America", ["music"]],
	["radio-paradise-mellow", "Radio Paradise Mellow Mix", "https://stream.radioparadise.com/mellow-320", "AAC", 320, "The United States Of America", ["music"]],
	["radio-paradise-rock", "Radio Paradise Rock Mix", "https://stream.radioparadise.com/rock-320", "AAC", 320, "The United States Of America", ["music"]],
	["radio-paradise-global", "Radio Paradise Global Mix", "https://stream.radioparadise.com/global-320", "AAC", 320, "The United States Of America", ["music"]],

	// 爵士 / 古典
	["radio-swiss-jazz", "Radio Swiss Jazz", "https://stream.srg-ssr.ch/srgssr/rsj/aac/192", "AAC", 192, "Switzerland", ["music", "jazz"]],
	["radio-swiss-classic", "Radio Swiss Classic", "https://stream.srg-ssr.ch/srgssr/rsc_de/aac/192", "AAC", 192, "Switzerland", ["music", "classical"]],
	["radio-swiss-pop", "Radio Swiss Pop", "https://stream.srg-ssr.ch/srgssr/rsp/aac/192", "AAC", 192, "Switzerland", ["music"]],
	["jazz24", "Jazz24", "https://knkx-live-a.edge.audiocdn.com/6285_256k", "AAC", 256, "The United States Of America", ["music", "jazz"]],
	["somafm-sonic-universe", "SomaFM Sonic Universe", "https://ice6.somafm.com/sonicuniverse-256-mp3", "MP3", 256, "The United States Of America", ["music", "jazz"]],

	// 怀旧 / 摇滚
	["radio-caroline", "Radio Caroline", "https://happy.rcgoldserver.nl/listen/classic_rock/radio320.mp3", "MP3", 320, "The United Kingdom Of Great Britain And Northern Ireland", ["music", "oldies"]],
	["somafm-underground-80s", "SomaFM Underground 80s", "https://ice6.somafm.com/u80s-256-mp3", "MP3", 256, "The United States Of America", ["music", "oldies"]],
	["somafm-left-coast-70s", "SomaFM Left Coast 70s", "https://ice5.somafm.com/seventies-320-mp3", "MP3", 320, "The United States Of America", ["music", "oldies"]],
	["somafm-boot-liquor", "SomaFM Boot Liquor", "https://ice5.somafm.com/bootliquor-320-mp3", "MP3", 320, "The United States Of America", ["music"]],
	["somafm-metal-detector", "SomaFM Metal Detector", "https://ice2.somafm.com/metal-128-aac", "AAC", 128, "The United States Of America", ["music", "rock"]],

	// 公共广播
	["kexp", "KEXP", "https://kexp.streamguys1.com/kexp160.aac", "AAC", 162, "The United States Of America", ["music", "public radio"]],
	["kcrw", "KCRW", "https://streams.kcrw.com/news24_aac", "AAC", 256, "The United States Of America", ["music", "public radio"]],
	["kutx", "KUTX", "https://streams.kut.org/4428_192.mp3", "MP3", 192, "The United States Of America", ["music", "public radio"]],
	["somafm-illinois-street-lounge", "SomaFM Illinois Street Lounge", "https://ice2.somafm.com/illstreet-128-mp3", "MP3", 128, "The United States Of America", ["music", "oldies"]],
];

export const CURATED: readonly Station[] = ROWS.map(([slug, name, url, codec, bitrate, country, tags]) => ({
	id: `curated:${slug}`,
	name,
	url,
	tags: [...tags],
	codec,
	bitrate,
	country,
	favicon: "",
	isHls: false,
	ok: true,
	clicks: 0,
	source: "curated",
	language: "",
}));

/** 按台名精确查找（忽略大小写与首尾空白），供代码块与选台弹窗使用。 */
export function findCurated(name: string): Station | null {
	const key = name.trim().toLowerCase();
	if (!key) return null;
	return CURATED.find((station) => station.name.toLowerCase() === key) ?? null;
}
