import * as Djs from "discord.js";
import db from "../database";
import { getTranslation } from "../i18n";
import {
	COMMAND_MODES,
	type IgnoreFollow,
	PRUNE_INTERVAL,
	PRUNED_LISTS,
} from "../interfaces";
import { runWithConcurrency } from "./concurrency";
import { discordLogs } from "./index";

/**
 * Remove ids (roles, channels, threads…) from every follow/ignore list of a guild.
 * Returns the number of removed references.
 */
export function removeTrackedIds(guildId: string, ids: Set<string>): number {
	if (ids.size === 0) return 0;
	let removed = 0;
	for (const mode of COMMAND_MODES) {
		const data = db.settings.get(guildId, mode) as IgnoreFollow | undefined;
		if (!data) continue;
		let changed = 0;
		for (const key of PRUNED_LISTS) {
			const kept = (data[key] ?? []).filter((id) => !ids.has(id));
			changed += (data[key]?.length ?? 0) - kept.length;
			data[key] = kept;
		}
		const roleIns = data.onlyRoleIn ?? [];
		data.onlyRoleIn = roleIns
			.filter((r) => {
				if (!ids.has(r.roleId)) return true;
				changed++;
				return false;
			})
			.map((r) => {
				const channelIds = r.channelIds.filter((id) => !ids.has(id));
				changed += r.channelIds.length - channelIds.length;
				return { ...r, channelIds };
			})
			.filter((r) => r.channelIds.length > 0);
		if (changed > 0) {
			db.settings.set(guildId, data, mode);
			removed += changed;
		}
	}
	for (const id of ids) db.forgetMessage(guildId, id);
	return removed;
}

function referencedIds(guildId: string) {
	const roles = new Set<string>();
	const channels = new Set<string>();
	for (const mode of COMMAND_MODES) {
		const data = db.settings.get(guildId, mode) as IgnoreFollow | undefined;
		if (!data) continue;
		for (const id of data.role ?? []) roles.add(id);
		for (const key of ["channel", "category", "forum", "thread"] as const)
			for (const id of data[key] ?? []) channels.add(id);
		for (const r of data.onlyRoleIn ?? []) {
			roles.add(r.roleId);
			for (const id of r.channelIds) channels.add(id);
		}
	}
	return { channels, roles };
}

/**
 * Remove from the configuration the roles and channels deleted while the bot was offline.
 * A channel is only removed when Discord answers "Unknown Channel" for it.
 */
export async function pruneGuild(guild: Djs.Guild): Promise<number> {
	const { roles, channels } = referencedIds(guild.id);
	if (roles.size === 0 && channels.size === 0) return 0;

	const [guildRoles, guildChannels] = await Promise.all([
		guild.roles.fetch(),
		guild.channels.fetch(),
	]);
	const dead = new Set<string>();
	for (const id of roles) if (!guildRoles.has(id)) dead.add(id);

	// Threads (archived ones included) aren't in the channel list: check them one by one
	const unknown = [...channels].filter(
		(id) => !guildChannels.has(id) && !guild.channels.cache.has(id)
	);
	const results = await runWithConcurrency(
		unknown.map((id) => () => guild.channels.fetch(id)),
		3
	);
	results.forEach((result, i) => {
		if (
			result.status === "rejected" &&
			result.reason instanceof Djs.DiscordAPIError &&
			result.reason.code === Djs.RESTJSONErrorCodes.UnknownChannel
		)
			dead.add(unknown[i]);
	});

	// The bot may have left the guild meanwhile: don't recreate its data
	if (!guild.client.guilds.cache.has(guild.id) || !db.settings.has(guild.id)) return 0;
	const removed = removeTrackedIds(guild.id, dead);
	if (removed > 0) {
		const ul = getTranslation(guild.id, { locale: guild.preferredLocale });
		await discordLogs(
			guild.id,
			guild.client,
			false,
			ul("logs.pruned", { count: dead.size })
		);
	}
	return removed;
}

async function pruneAllGuilds(client: Djs.Client) {
	let total = 0;
	for (const guild of client.guilds.cache.values()) {
		if (!guild.available) continue;
		try {
			total += await pruneGuild(guild);
		} catch (error) {
			console.warn(`[Prune] Failed for guild ${guild.id}`, error);
		}
	}
	console.info(`[Prune] ${total} deleted reference(s) removed.`);
}

/** Prune once now, then every day. */
export function schedulePrune(client: Djs.Client) {
	void pruneAllGuilds(client);
	setInterval(() => void pruneAllGuilds(client), PRUNE_INTERVAL).unref();
}
