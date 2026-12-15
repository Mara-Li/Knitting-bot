import type { Client, ThreadChannel } from "discord.js";
import db from "../../database";
import { getTranslation } from "../../i18n";
import { discordLogs } from "../../utils";
import { addUserToThread } from "../../utils/add";
import { runWithConcurrency } from "../../utils/concurrency";
import { isThreadTracked } from "../../utils/data_check";
/**
 * @param {Client} client - Discord.js Client
 * @returns {void}
 * @description This is a listener for new member event, add them to thread they can see
 */

export default (client: Client): void => {
	client.on("guildMemberAdd", async (member) => {
		const guildID = member.guild.id;
		if (!db.settings.get(guildID, "configuration.onNewMember")) return;
		if (member.user.bot) return;
		const ul = getTranslation(guildID, { locale: member.guild.preferredLocale });
		await discordLogs(
			guildID,
			client,
			false,
			ul("logs.joined", { user: member.user.username })
		);
		const guild = member.guild;
		const channels = guild.channels.cache.filter((channel) => channel.isThread());

		// Process threads in parallel with concurrency control
		const tasks: Array<() => Promise<unknown>> = Array.from(channels.values()).map(
			(channel) => {
				return async () => {
					const threadChannel = channel as ThreadChannel;
					if (isThreadTracked(threadChannel))
						return addUserToThread(threadChannel, member);
				};
			}
		);

		await runWithConcurrency(tasks, 3);
	});
};
