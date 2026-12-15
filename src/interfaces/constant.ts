import process from "node:process";
import dotenv from "dotenv";
import pkg from "../../package.json" with { type: "json" };

dotenv.config({ quiet: true });
export const EMOJI =
	process.env.MESSAGE && process.env.MESSAGE.trim().length > 0
		? process.env.MESSAGE
		: "_ _";
export const VERSION = pkg.version ?? "0.0.0";
/** Max placeholder messages remembered per guild (least recently used are dropped) */
export const MESSAGE_CACHE_LIMIT = Number(process.env.MESSAGE_CACHE_LIMIT) || 1000;
export const DESTROY_DATABASE = process.env.DESTROY === "true";
export const INFO_EMOJI = {
	discord: process.env.DISCORD ?? "1125076859881791590",
	docs: process.env.DOCS ?? "📚",
	github: process.env.GITHUB_EMOJI ?? "1125070689146261544",
	kofi: process.env.KOFI ?? "1125076879683100692",
};
