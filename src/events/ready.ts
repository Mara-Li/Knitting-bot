import type { Client, Guild } from "discord.js";
import { registerCommands } from "../commands";
import { VERSION } from "../interfaces";
import { schedulePrune } from "../utils/prune";

const ATTEMPTS = 3;

/** Register the commands in every guild, retrying the failures. Returns the failed guilds. */
async function registerAll(guilds: Guild[]) {
	let pending = guilds;
	for (let attempt = 1; attempt <= ATTEMPTS && pending.length > 0; attempt++) {
		if (attempt > 1) await new Promise((r) => setTimeout(r, 2000 * 2 ** (attempt - 2)));
		const results = await Promise.allSettled(pending.map((g) => registerCommands(g)));
		pending = pending.filter((guild, i) => {
			const result = results[i];
			if (result.status === "fulfilled") return false;
			console.warn(
				`Failed to register commands in ${guild.id} (${attempt}/${ATTEMPTS})`,
				result.reason
			);
			return true;
		});
	}
	return pending;
}

export default (client: Client): void => {
	client.on("clientReady", async () => {
		if (!client.user || !client.application) return;

		console.info(`${client.user.username} is online; v.${VERSION}`);

		const guilds = [...client.guilds.cache.values()];
		const failed = await registerAll(guilds);
		console.info(
			`Done registering commands in ${guilds.length - failed.length}/${guilds.length} guild(s).`
		);

		// Commands are now per guild: the old global ones would be duplicates.
		// They are kept as long as a guild has no replacement.
		if (failed.length === 0) {
			const global = await client.application.commands.fetch().catch(() => undefined);
			if (global?.size)
				await client.application.commands
					.set([])
					.catch((error) => console.warn("Failed to remove global commands", error));
		}
		schedulePrune(client);
	});
};
