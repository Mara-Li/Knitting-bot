import { Locale } from "discord.js";
import Enmap from "enmap";
import {
	DEFAULT_CONFIGURATION,
	DEFAULT_IGNORE_FOLLOW,
	type IgnoreFollow,
	type IgnoreFollowKey,
	type ServerData,
} from "./interfaces";
import { EMOJI } from "./interfaces/constant";

const messageKey = (guildId: string, threadId: string) => `${guildId}:${threadId}`;

function getDefaultServerData(): ServerData {
	return {
		configuration: { ...DEFAULT_CONFIGURATION },
		follow: { ...DEFAULT_IGNORE_FOLLOW },
		ignore: { ...DEFAULT_IGNORE_FOLLOW },
		guildCommandsCleared: true,
	};
}

export default {
	/**
	 * In-memory Enmap to track last update timestamps for caches
	 */
	cacheUpdateTimestamps: new Enmap<{ lastUpdate: number }>({
		inMemory: true,
	}),
	/**
	 * Bot message of each thread (`guildId:threadId` → message id), kept until deleted
	 */
	messages: new Enmap<string>({ name: "Messages" }),
	/**
	 * Main Enmap for server settings
	 */
	settings: new Enmap<ServerData>({
		autoEnsure: getDefaultServerData(),
		name: "Database",
	}),
	/**
	 * Default values for new guilds
	 */
	defaultValues: {
		configuration: { ...DEFAULT_CONFIGURATION },
		follow: { ...DEFAULT_IGNORE_FOLLOW },
		ignore: { ...DEFAULT_IGNORE_FOLLOW },
	},
	/*
	  Useful methods
	 */

	clearMessageCache(guildId: string): void {
		for (const key of this.messages.keys())
			if (key.startsWith(`${guildId}:`)) this.messages.delete(key);
	},
	getCachedMessage(guildId: string, threadId: string): string | undefined {
		return this.messages.get(messageKey(guildId, threadId));
	},
	rememberMessage(guildId: string, threadId: string, messageId: string): void {
		const key = messageKey(guildId, threadId);
		if (this.messages.get(key) !== messageId) this.messages.set(key, messageId);
	},
	forgetMessage(guildId: string, threadId: string): void {
		const key = messageKey(guildId, threadId);
		if (this.messages.has(key)) this.messages.delete(key);
	},
	/** Move the message ids stored in the settings by older versions to their own Enmap */
	migrateMessageCache(): void {
		for (const guildId of this.settings.keys()) {
			const legacy = this.settings.get(guildId, "messageCache");
			if (!legacy) continue;
			for (const [threadId, messageId] of Object.entries(legacy))
				if (messageId) this.rememberMessage(guildId, threadId, messageId);
			this.settings.delete(guildId, "messageCache");
		}
	},
	getAllFollowedChannels(guildId: string): string[] {
		const follow = this.settings.get(guildId, "follow");
		if (!follow) return [];

		const combined = [
			...(follow.forum ?? []),
			...(follow.channel ?? []),
			...(follow.category ?? []),
			...(follow.thread ?? []),
		];
		return Array.from(new Set(combined));
	},
	getLanguage(guildID: string): Locale {
		const language = this.settings.get(guildID, "configuration.language");
		return language ?? Locale.EnglishUS;
	},
	getMaps(
		maps: "follow" | "ignore",
		typeName: IgnoreFollowKey,
		guildID: string
	): string[] {
		const config = this.settings.get(guildID, maps) as IgnoreFollow;

		switch (typeName) {
			case "thread": {
				return (config?.thread as string[]) ?? [];
			}
			case "category":
				return (config?.category as string[]) ?? [];
			case "channel":
				return (config?.channel as string[]) ?? [];
			case "forum":
				return (config?.forum as string[]) ?? [];
			default:
				return [];
		}
	},
	getMessageToSend(guildID: string) {
		const message = this.settings.get(guildID, "configuration.messageToSend");
		return message ?? EMOJI;
	},

	loadDBFirstTime(guild: string): void {
		if (!this.settings.has(guild)) {
			this.settings.set(guild, getDefaultServerData());
		}
	},

	setTrackedItem(
		mode: "follow" | "ignore",
		name: IgnoreFollowKey,
		guildID: string,
		value: string[]
	): void {
		/**
		 * For roleIn, use `set(guildId, value, mode.onlyRoleIn)` directly
		 */
		if (name === "onlyRoleIn") return;
		this.settings.set(guildID, value, `${mode}.${name}`);
	},
};
