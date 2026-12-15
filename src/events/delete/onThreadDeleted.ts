import type { Client } from "discord.js";
import { removeTrackedIds } from "../../utils/prune";

export default (client: Client): void => {
	client.on("threadDelete", async (thread) => {
		console.info(`Thread deleted: ${thread.id}`);
		removeTrackedIds(thread.guild.id, new Set([thread.id]));
	});
};
