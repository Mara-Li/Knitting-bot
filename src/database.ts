import { Locale } from "discord.js";
import Enmap from "enmap";
import { LRUCache } from "lru-cache";
import {
	DEFAULT_CONFIGURATION,
	DEFAULT_IGNORE_FOLLOW,
	type IgnoreFollow,
	type IgnoreFollowKey,
	type PaginatedIdsState,
	type RoleInPaginationState,
	type ServerData,
} from "./interfaces";
import { EMOJI, MESSAGE_CACHE_LIMIT } from "./interfaces/constant";

const messageCaches = new Map<string, LRUCache<string, string>>();

function getDefaultServerData(): ServerData {
	return {
		configuration: { ...DEFAULT_CONFIGURATION },
		follow: { ...DEFAULT_IGNORE_FOLLOW },
		ignore: { ...DEFAULT_IGNORE_FOLLOW },
		messageCache: {},
	};
}

export default {
	/**
	 * In-memory Enmap to track last update timestamps for caches
	 */
	cacheUpdateTimestamps: new Enmap<{ lastUpdate: number }>({
		inMemory: true,
	}),
	messageToStateKey: new Enmap<string>({
		inMemory: true,
	}),
	globalPaginationStates: new Enmap<PaginatedIdsState>({
		inMemory: true,
	}),
	roleInStates: new Enmap<RoleInPaginationState>({
		inMemory: true,
	}),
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
		messageCaches.delete(guildId);
		this.settings.set(guildId, {}, "messageCache");
	},
	/** Drop the in-memory LRU of a guild (when its data is deleted) */
	releaseMessageCache(guildId: string): void {
		messageCaches.delete(guildId);
	},
	getCachedMessage(guildId: string, threadId: string): string | undefined {
		return this.messageLru(guildId).get(threadId);
	},
	rememberMessage(guildId: string, threadId: string, messageId: string): void {
		const lru = this.messageLru(guildId);
		if (lru.get(threadId) === messageId) return;
		lru.set(threadId, messageId);
		this.saveMessageCache(guildId, lru);
	},
	forgetMessage(guildId: string, threadId: string): void {
		const lru = this.messageLru(guildId);
		if (lru.delete(threadId)) this.saveMessageCache(guildId, lru);
	},
	/**
	 * Per-guild LRU of placeholder message ids, loaded from the database on first use.
	 * The database keeps the entries from least to most recently used.
	 */
	messageLru(guildId: string): LRUCache<string, string> {
		let lru = messageCaches.get(guildId);
		if (lru) return lru;
		lru = new LRUCache<string, string>({ max: MESSAGE_CACHE_LIMIT });
		const stored = this.settings.get(guildId, "messageCache") ?? {};
		// Path deletes leave empty keys behind
		for (const [threadId, messageId] of Object.entries(stored))
			if (messageId) lru.set(threadId, messageId);
		messageCaches.set(guildId, lru);
		if (Object.keys(stored).length !== lru.size) this.saveMessageCache(guildId, lru);
		return lru;
	},
	saveMessageCache(guildId: string, lru: LRUCache<string, string>): void {
		this.settings.set(guildId, Object.fromEntries(lru.rentries()), "messageCache");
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
