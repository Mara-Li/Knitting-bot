import type { Client } from "discord.js";
import configuration from "./config";
import dev from "./dev.js";
import info from "./info";
import update from "./update";

export const ALL_COMMANDS = [configuration, update, info];

if (process.env.NODE_ENV !== "production") {
	ALL_COMMANDS.push(dev);
}

/** Replace the global commands with the current ones (Discord ignores an unchanged set) */
export async function registerCommands(client: Client<true>) {
	await client.application.commands.set(
		ALL_COMMANDS.map((command) => command.data.toJSON())
	);
}
