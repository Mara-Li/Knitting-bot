import type { Guild } from "discord.js";
import configuration from "./config";
import dev from "./dev.js";
import follow from "./follow";
import ignore from "./ignore";
import info from "./info";
import update from "./update";

export const ALL_COMMANDS = [ignore, configuration, update, follow, info];

if (process.env.NODE_ENV !== "production") {
	ALL_COMMANDS.push(dev);
}

/** Replace the guild commands with the current ones (no duplicate, never outdated) */
export async function registerCommands(guild: Guild) {
	await guild.commands.set(ALL_COMMANDS.map((command) => command.data.toJSON()));
}
