import type * as Djs from "discord.js";
import db from "../database";
import type { CommandMode, Translation } from "../interfaces";
import { commandMention } from "./index";

function trackedChannels(guildId: string, mode: CommandMode) {
	const data = db.settings.get(guildId, mode);
	if (!data) return 0;
	return (
		data.channel.length + data.forum.length + data.category.length + data.thread.length
	);
}

/**
 * Explanation of each follow mode, with the command to configure it.
 */
export function explainModes(client: Djs.Client, ul: Translation) {
	const roleName = ul("configuration.follow.role.title");
	const channelName = ul("configuration.follow.thread.title");
	return [
		ul("configuration.modeInfo.intro"),
		"",
		`- ${ul("configuration.modeInfo.default", { ignore: commandMention(client, "ignore") })}`,
		`- ${ul("configuration.modeInfo.role", { cmd: commandMention(client, "follow", "role"), name: roleName })}`,
		`- ${ul("configuration.modeInfo.channel", { cmd: commandMention(client, "follow", "channel"), name: channelName })}`,
		`- ${ul("configuration.modeInfo.roleIn", { cmd: commandMention(client, "follow", "specific"), name: ul("configuration.roleIn.name") })}`,
		"",
		ul("configuration.modeInfo.combine", { channel: channelName, role: roleName }),
	].join("\n");
}

/**
 * Plain-language summary of what the bot currently does in the guild.
 */
export function describeBehavior(guild: Djs.Guild, ul: Translation) {
	const client = guild.client;
	const config =
		db.settings.get(guild.id, "configuration") ?? db.defaultValues.configuration;
	const lines: string[] = [];

	if (config.followOnlyRoleIn) {
		const count = db.settings.get(guild.id, "follow.onlyRoleIn")?.length ?? 0;
		lines.push(ul("configuration.modeInfo.who.roleIn", { count }));
		if (count === 0)
			lines.push(
				ul("configuration.modeInfo.warning.noRoleIn", {
					cmd: commandMention(client, "follow", "specific"),
				})
			);
	} else if (config.followOnlyRole) {
		const count = db.settings.get(guild.id, "follow.role")?.length ?? 0;
		lines.push(ul("configuration.modeInfo.who.followed", { count }));
		if (count === 0)
			lines.push(
				ul("configuration.modeInfo.warning.noRole", {
					cmd: commandMention(client, "follow", "role"),
				})
			);
	} else {
		const count = db.settings.get(guild.id, "ignore.role")?.length ?? 0;
		lines.push(
			count > 0
				? ul("configuration.modeInfo.who.exceptIgnored", { count })
				: ul("configuration.modeInfo.who.all")
		);
	}

	if (config.followOnlyChannel) {
		const count = trackedChannels(guild.id, "follow");
		lines.push(ul("configuration.modeInfo.where.followed", { count }));
		if (count === 0)
			lines.push(
				ul("configuration.modeInfo.warning.noChannel", {
					cmd: commandMention(client, "follow", "channel"),
				})
			);
	} else {
		const count = trackedChannels(guild.id, "ignore");
		lines.push(
			count > 0
				? ul("configuration.modeInfo.where.exceptIgnored", { count })
				: ul("configuration.modeInfo.where.all")
		);
	}

	const update = commandMention(client, "update");
	const events = [
		config.onThreadCreated && ul("configuration.modeInfo.events.thread"),
		config.onChannelUpdate && ul("configuration.modeInfo.events.channel"),
		config.onMemberUpdate && ul("configuration.modeInfo.events.member"),
		config.onNewMember && ul("configuration.modeInfo.events.newMember"),
	].filter(Boolean);
	lines.push(
		config.manualMode || events.length === 0
			? ul("configuration.modeInfo.when.manual", {
					auto: commandMention(client, "config", "auto"),
					update,
				})
			: ul("configuration.modeInfo.when.auto", { events: events.join(", "), update })
	);

	return lines.join("\n");
}
