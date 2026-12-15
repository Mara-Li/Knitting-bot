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
