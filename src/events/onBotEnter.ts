import type { Client } from "discord.js";
import { registerCommands } from "../commands";
import db from "../database";
/**
 * When the bot joins a server, register its commands and initialize its data
 * @param {Client} client - Discord.js Client
 * @returns {void}
 */

export default (client: Client): void => {
	client.on("guildCreate", async (guild) => {
		try {
			await registerCommands(guild);
		} catch (error) {
			console.error(error);
		}
		db.loadDBFirstTime(guild.id);
	});
};
