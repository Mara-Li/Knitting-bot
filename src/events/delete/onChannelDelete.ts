import type { Client } from "discord.js";
import { removeTrackedIds } from "../../utils/prune";

/**
 * Remove the deleted channel and its known threads from the configuration.
 * Archived threads that aren't cached are removed by the daily prune.
 */
export default (client: Client): void => {
	client.on("channelDelete", async (channel) => {
		if (channel.isDMBased()) return;
		const ids = new Set([channel.id]);
		if ("threads" in channel) for (const id of channel.threads.cache.keys()) ids.add(id);
		removeTrackedIds(channel.guild.id, ids);
	});
};
