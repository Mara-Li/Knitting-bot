import type { Client } from "discord.js";
import { removeTrackedIds } from "../../utils/prune";

export default (client: Client): void => {
	client.on("roleDelete", (role) => {
		removeTrackedIds(role.guild.id, new Set([role.id]));
	});
};
