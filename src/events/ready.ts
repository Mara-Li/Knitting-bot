import type { Client } from "discord.js";
import { registerCommands } from "../commands";
import { VERSION } from "../interfaces";
import { schedulePrune } from "../utils/prune";

export default (client: Client): void => {
	client.on("clientReady", async () => {
		if (!client.isReady()) return;

		console.info(`${client.user.username} is online; v.${VERSION}`);
		try {
			await registerCommands(client);
			console.info("Done registering commands.");
		} catch (error) {
			console.error("Failed to register commands", error);
		}
		schedulePrune(client);
	});
};
