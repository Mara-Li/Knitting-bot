import * as Djs from "discord.js";
import type { Configuration } from "./config";
import type { CommandMode } from "./menu";

export const PANEL_PREFIX = "panel";
// Lists contain role mentions: never ping them
export const NO_MENTIONS: Djs.MessageMentionOptions = { parse: [] };

export type PanelPage = "modes" | "auto" | "lists" | "general";

export const PAGES: PanelPage[] = ["modes", "lists", "auto", "general"];
export const PAGE_EMOJI: Record<PanelPage, string> = {
	auto: "⚡",
	general: "⚙️",
	lists: "📋",
	modes: "🎯",
};

export type ToggleKey = keyof Pick<
	Configuration,
	| "followOnlyRole"
	| "followOnlyChannel"
	| "followOnlyRoleIn"
	| "manualMode"
	| "onThreadCreated"
	| "onChannelUpdate"
	| "onMemberUpdate"
	| "onNewMember"
>;

export const AUTO_KEYS = [
	"onThreadCreated",
	"onChannelUpdate",
	"onMemberUpdate",
	"onNewMember",
] as const satisfies ToggleKey[];

export const TOGGLE_KEYS: ToggleKey[] = [
	"followOnlyRole",
	"followOnlyChannel",
	"followOnlyRoleIn",
	"manualMode",
	...AUTO_KEYS,
];

export const CHANNEL_KEYS = ["category", "channel", "forum", "thread"] as const;
export type ChannelKey = (typeof CHANNEL_KEYS)[number];
/** Discord limit of values in a select */
export const MAX_SELECT = 25;
export const MAX_LINES = 15;
/** Selects in the bulk add modal */
export const BULK_FIELDS = 5;

export type ListKind = "roles" | "channels" | "roleIn";
export type ListRef = { mode: CommandMode; kind: ListKind };
export const LISTS: ListRef[] = [
	{ kind: "roles", mode: "follow" },
	{ kind: "channels", mode: "follow" },
	{ kind: "roleIn", mode: "follow" },
	{ kind: "roles", mode: "ignore" },
	{ kind: "channels", mode: "ignore" },
	{ kind: "roleIn", mode: "ignore" },
];

/** List filled by each filter */
export const FILTER_LISTS: Partial<Record<ToggleKey, ListRef>> = {
	followOnlyChannel: { kind: "channels", mode: "follow" },
	followOnlyRole: { kind: "roles", mode: "follow" },
	followOnlyRoleIn: { kind: "roleIn", mode: "follow" },
};

/** List edited by a save; `shown` are the ids displayed in the select */
export type ListTarget = { list: ListRef; roleId?: string; shown?: string[] };

export type PanelState = ListTarget & {
	page: PanelPage;
	listPage: number;
	showInactive?: boolean;
	/** Incremented at each render: a select of an older render is refused */
	render?: number;
};

/** Hard limit of a panel, even when used */
export const PANEL_LIFETIME = 15 * 60 * 1000;
export const MESSAGE_PREVIEW = 300;

export const CHANNEL_TYPES = [
	Djs.ChannelType.GuildCategory,
	Djs.ChannelType.GuildText,
	Djs.ChannelType.GuildForum,
	Djs.ChannelType.PublicThread,
	Djs.ChannelType.PrivateThread,
];

export const LOG_CHANNEL_TYPES = [
	Djs.ChannelType.GuildText,
	Djs.ChannelType.GuildAnnouncement,
	Djs.ChannelType.AnnouncementThread,
	Djs.ChannelType.PublicThread,
	Djs.ChannelType.PrivateThread,
];

export const LANGUAGES = [
	{ label: "Français", value: Djs.Locale.French },
	{ label: "English", value: Djs.Locale.EnglishUS },
];

export const DEFAULT_MESSAGE = "_ _";
