import type { Client } from "discord.js";
import { clearGuildCommands, registerCommands } from "../commands";
import db from "../database";
import { VERSION } from "../interfaces";
import { schedulePrune } from "../utils/prune";

export default (client: Client): void => {
	client.on("clientReady", async () => {
		if (!client.isReady()) return;

		console.info(`${client.user.username} is online; v.${VERSION}`);
		db.migrateMessageCache();
		try {
			await registerCommands(client);
			console.info("Done registering commands.");
			// Only once the global commands exist
			void clearGuildCommands(client);
		} catch (error) {
			console.error("Failed to register commands", error);
		}
		schedulePrune(client);
	});
};
