import type { Client } from "discord.js";
import { registerCommands } from "../commands";
import { VERSION } from "../interfaces";
import { schedulePrune } from "../utils/prune";

export default (client: Client): void => {
	client.on("clientReady", async () => {
		if (!client.user || !client.application) return;

		console.info(`${client.user.username} is online; v.${VERSION}`);

		// Commands are registered per guild: remove the old global ones to avoid duplicates
		const global = await client.application.commands.fetch();
		if (global.size > 0) await client.application.commands.set([]);

		const guilds = [...client.guilds.cache.values()];
		const results = await Promise.allSettled(
			guilds.map((guild) => registerCommands(guild))
		);
		results.forEach((result, i) => {
			if (result.status === "rejected")
				console.warn(`Failed to register commands in ${guilds[i].id}`, result.reason);
		});
		console.info(`Done registering commands in ${guilds.length} guild(s).`);
		schedulePrune(client);
	});
};
