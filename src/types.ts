export type StationSource = "directory" | "curated";

export interface Station {
	id: string;
	name: string;
	url: string;
	tags: string[];
	codec: string;
	bitrate: number;
	country: string;
	favicon: string;
	isHls: boolean;
	/** radio-browser 的 lastcheckok，1 表示最近一次探测通过 */
	ok: boolean;
	clicks: number;
	/** 来源：目录搜索或插件内置的精选集。精选台不参与同名镜像回退。 */
	source: StationSource;
	/** 目录的 language 字段（小写），缺失时为空串 */
	language: string;
}

export type PlayerStatus = "idle" | "loading" | "playing" | "paused" | "error";

export interface PlayerState {
	station: Station | null;
	status: PlayerStatus;
	message: string;
}

export type ListMode = "browse" | "favorites" | "recent" | "curated";

/** 搜索范围：全球，或限制在用户选的默认地区。 */
export type SearchScope = "global" | "country";
