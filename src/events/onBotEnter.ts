import type { Client } from "discord.js";
import db from "../database";

/** When the bot joins a server, initialize its data (commands are global) */
export default (client: Client): void => {
	client.on("guildCreate", (guild) => {
		db.loadDBFirstTime(guild.id);
	});
};
