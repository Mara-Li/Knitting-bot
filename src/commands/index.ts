import type { Client } from "discord.js";
import db from "../database";
import { runWithConcurrency } from "../utils/concurrency";
import configuration from "./config";
import dev from "./dev.js";
import info from "./info";
import update from "./update";

export const ALL_COMMANDS = [configuration, update, info];

if (process.env.NODE_ENV !== "production") {
	ALL_COMMANDS.push(dev);
}

/**
 * Remove the commands registered per guild by older versions (duplicates of the global ones).
 * Done once per guild; a failure is retried at the next start.
 */
export async function clearGuildCommands(client: Client<true>) {
	const guilds = client.guilds.cache.filter(
		(guild) => !db.settings.get(guild.id, "guildCommandsCleared")
	);
	const results = await runWithConcurrency(
		guilds.map((guild) => async () => {
			const commands = await guild.commands.fetch();
			if (commands.size > 0) await guild.commands.set([]);
			db.settings.set(guild.id, true, "guildCommandsCleared");
		}),
		3
	);
	const failed = results.filter((r) => r.status === "rejected").length;
	if (failed > 0)
		console.warn(`Failed to clear the guild commands of ${failed} guild(s)`);
}

/** Replace the global commands with the current ones (Discord ignores an unchanged set) */
export async function registerCommands(client: Client<true>) {
	await client.application.commands.set(
		ALL_COMMANDS.map((command) => command.data.toJSON())
	);
}
