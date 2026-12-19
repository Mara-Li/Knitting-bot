import type { Client } from "discord.js";
import db from "../../database";
import { getTranslation } from "../../i18n";
import { discordLogs } from "../../utils";
import { isPlaceholder } from "../../utils/add";
import { isThreadTracked } from "../../utils/data_check";

/**
 * @param {Client} client - Discord.js Client
 * @returns {void}
 * @description Clean up message cache and recreate bot message when deleted
 */
export default (client: Client): void => {
	client.on("messageDelete", async (message) => {
		if (!message.author || message.author.id !== client.user?.id) return;
		if (!message.channel.isThread()) return;
		if (!message.guild) return;

		const guildId = message.guild.id;
		const threadId = message.channel.id;
		const cachedMessageId = db.getCachedMessage(guildId, threadId);
		// Our cached message, or a placeholder whose id was evicted from the cache
		const placeholder =
			cachedMessageId === message.id ||
			(!cachedMessageId &&
				isPlaceholder(message.channel, message) &&
				isThreadTracked(message.channel));
		if (placeholder) {
			db.forgetMessage(guildId, threadId);
			const ul = getTranslation(guildId, { locale: message.guild.preferredLocale });
			await discordLogs(
				guildId,
				client,
				false,
				ul("error.deletedBotMessage", { bot: client.user.id, thread: threadId })
			);
		}
	});
};
