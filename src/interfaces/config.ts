import { Locale } from "discord.js";
import type { ParseKeys, TFunction } from "i18next";

export type RoleIn = {
	roleId: string;
	channelIds: string[];
};

/**
 * Interface for unified ServerData Enmap
 * Stores all server configuration data in a single Enmap
 */
export type ServerData = {
	configuration: Configuration;
	ignore: IgnoreFollow;
	follow: IgnoreFollow;
	/** @deprecated Moved to its own Enmap, only read to migrate it */
	messageCache?: Record<string, string>;
	/** Old per-guild commands removed (commands are global) */
	guildCommandsCleared?: boolean;
};

export type ConfigurationKey = keyof Configuration;

export type IgnoreFollow = {
	thread: string[];
	role: string[];
	category: string[];
	channel: string[];
	forum: string[];
	onlyRoleIn: RoleIn[];
};

export type IgnoreFollowKey = keyof IgnoreFollow;

export const DEFAULT_CONFIGURATION: Configuration = {
	followOnlyChannel: false,
	followOnlyRole: false,
	followOnlyRoleIn: false,
	language: Locale.EnglishUS,
	log: false,
	manualMode: true,
	messageToSend: "_ _",
	onChannelUpdate: false,
	onMemberUpdate: false,
	onNewMember: false,
	onThreadCreated: false,
	pin: false,
};

export const CONFIGURATION_KEYS = Object.keys(DEFAULT_CONFIGURATION);

export const DEFAULT_IGNORE_FOLLOW: IgnoreFollow = {
	category: [],
	channel: [],
	forum: [],
	onlyRoleIn: [],
	role: [],
	thread: [],
};
export type Configuration = {
	onChannelUpdate: boolean;
	onMemberUpdate: boolean;
	onNewMember: boolean;
	onThreadCreated: boolean;
	followOnlyChannel: boolean;
	followOnlyRole: boolean;
	followOnlyRoleIn: boolean;
	manualMode: boolean;
	language: Locale;
	pin: boolean;
	messageToSend: string;
	log: boolean | string;
};

export type Translation = TFunction<"translation", undefined>;
export type TranslationKey = ParseKeys<"translation">;
export type TChannel = "channel" | "thread" | "category" | "forum";

/** Result of adding a member to a thread */
export type AddResult = "added" | "skipped" | "failed";
