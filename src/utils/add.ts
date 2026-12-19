import * as Djs from "discord.js";
import db from "../database";
import { getTranslation } from "../i18n";
import type { AddResult, CommandMode, ServerData } from "../interfaces";
import { isUserInThread } from "./data_check";
import { discordLogs } from "./index";

/**
 * Filter of the thread, the configuration being read once.
 * Returns whether the given roles (of a member, or a single role) allow to add to the thread.
 */
function threadFilter(thread: Djs.ThreadChannel) {
	const data = db.settings.get(thread.guild.id) as ServerData;
	const { followOnlyRole, followOnlyRoleIn } = data.configuration;
	const places = new Set(
		[thread.id, thread.parentId, thread.parent?.parentId].filter(Boolean)
	);
	const roleIn = (mode: CommandMode) =>
		new Set(
			(data[mode]?.onlyRoleIn ?? [])
				.filter((r) => r.channelIds.some((id) => places.has(id)))
				.map((r) => r.roleId)
		);
	const followIn = roleIn("follow");
	const ignoreIn = roleIn("ignore");
	const followed = new Set(data.follow?.role ?? []);
	const ignored = new Set(data.ignore?.role ?? []);

	return (roleIds: Iterable<string>) => {
		const ids = [...roleIds];
		const has = (set: Set<string>) => ids.some((id) => set.has(id));
		if (followOnlyRoleIn) return has(followIn);
		// Ignored roles win over followed roles
		if (has(ignored) || has(ignoreIn)) return false;
		return !followOnlyRole || has(followed);
	};
}

function memberFilter(thread: Djs.ThreadChannel) {
	const allows = threadFilter(thread);
	return (member: Djs.GuildMember) =>
		!isUserInThread(thread, member) &&
		// Settings first: cheaper than the permissions
		allows(member.roles.cache.keys()) &&
		thread.permissionsFor(member).has("ViewChannel", true);
}

/**
 * Add a user to a thread if the permissions and the settings allow it.
 * - `added`: the user was mentioned
 * - `skipped`: the user is already in the thread or not allowed
 * - `failed`: the mention couldn't be sent
 */
export async function addUserToThread(
	thread: Djs.ThreadChannel,
	user: Djs.GuildMember
): Promise<AddResult> {
	if (!memberFilter(thread)(user)) return "skipped";
	const guild = thread.guild.id;
	let mentioned = false;
	try {
		const message = await fetchMessage(thread);
		await message.edit(Djs.userMention(user.id));
		mentioned = true;
		await message.edit(db.getMessageToSend(guild));
		return "added";
	} catch (error) {
		if (mentioned) {
			console.warn("[add] the placeholder message couldn't be restored", error);
			return "added";
		}
		console.error(error);
		if (error instanceof Djs.DiscordAPIError && error.code === 50001) {
			const ul = getTranslation(guild, { locale: thread.guild.preferredLocale });
			await discordLogs(
				guild,
				thread.client,
				false,
				ul("error.missingPermission", { thread: thread.id })
			);
		}
		return "failed";
	}
}

export function getUsersToPing(thread: Djs.ThreadChannel, members: Djs.GuildMember[]) {
	return members.filter(memberFilter(thread));
}

/**
 * Add to the thread every cached member who can see it and is allowed by the settings.
 * @param thread {@link Djs.ThreadChannel} The thread to add the members
 * @param includeArchived
 */
export async function addRoleAndUserToThread(
	thread: Djs.ThreadChannel,
	includeArchived?: boolean
) {
	const ul = getTranslation(thread.guild.id, { locale: thread.guild.preferredLocale });
	const uniqueToPing = getUsersToPing(thread, thread.guild.members.cache.toJSON());
	console.info(`Total members to add: ${uniqueToPing.length}`);
	if (uniqueToPing.length > 0) {
		if (includeArchived && thread.archived)
			await thread.setArchived(false, "Adding members to thread");

		try {
			const message = await fetchMessage(thread);
			await splitAndSend(uniqueToPing, message);

			await discordLogs(
				thread.guild.id,
				thread.client,
				false,
				`${ul("logs.addedMembersToThread", { count: uniqueToPing.length, thread: `<#${thread.id}>` })}\n- ${uniqueToPing.map((member) => member.user.username).join("\n- ")}`
			);
		} catch (error) {
			console.error(error);
			if (error instanceof Djs.DiscordAPIError && error.code === 50001) {
				await discordLogs(
					thread.guild.id,
					thread.client,
					false,
					ul("error.missingPermission", { thread: thread.id })
				);
			}
		}
	}
}

/**
 * Split user mentions into multiple messages to avoid Discord's 2000 character limit
 *
 * Calculation:
 * - User mention format: <@id>
 * - Length: 2(<@) + 18(id) + 1(>) = 21 characters
 * - For roles: 22 characters (includes &)
 * - Max message length: 2000 characters
 * - Max mentions per message: 2000 / 22 ≈ 90
 *
 * @param toPing - Array of guild members to mention
 * @param message - Message to edit with mentions
 */
async function splitAndSend(toPing: Djs.GuildMember[], message: Djs.Message) {
	const maxMentions = 90;
	let currentMessage = "";
	for (let i = 0; i < toPing.length; i++) {
		const mention = `<@${toPing[i].id}>`;
		if (currentMessage.length + mention.length > 2000) {
			await message.edit(currentMessage);
			currentMessage = "";
		}
		currentMessage += `${mention} `;
		if ((i + 1) % maxMentions === 0 || i === toPing.length - 1) {
			await message.edit(currentMessage);
			currentMessage = "";
		}
	}
	// If there is still a message to send, send it
	if (currentMessage.length > 0) {
		await message.edit(currentMessage);
	}
	// Send the emoji at the end
	const emoji = db.getMessageToSend(message.guild!.id);
	return await message.edit(emoji);
}

/** Max pages read when searching the bot message */
const MAX_PAGES = 10;

/** Message used to add members: sent by the bot, not a command response */
export function isPlaceholder(
	thread: Djs.ThreadChannel,
	message: Djs.Message | Djs.PartialMessage
) {
	return (
		message.author?.id === thread.client.user.id &&
		message.type === Djs.MessageType.Default &&
		!message.interactionMetadata
	);
}

export async function fetchUntilMessage(
	thread: Djs.ThreadChannel
): Promise<Djs.Message | undefined> {
	let before: string | undefined;
	for (let page = 0; page < MAX_PAGES; page++) {
		const messages = await thread.messages.fetch({ before, limit: 100 });
		const find = messages.find((m) => isPlaceholder(thread, m));
		if (find) return find;
		const last = messages.last()?.id;
		if (messages.size < 100 || !last || last === before) return;
		before = last;
	}
}

async function fetchAllPinnedMessages(
	thread: Djs.ThreadChannel
): Promise<Djs.Message | undefined> {
	let before: Date | undefined;
	for (let page = 0; page < MAX_PAGES; page++) {
		const pins = await thread.messages.fetchPins({ before, limit: 50 });
		const find = pins.items.find((p) => isPlaceholder(thread, p.message));
		if (find) return find.message;
		const last = pins.items.at(-1)?.pinnedAt;
		if (!pins.hasMore || !last || last.getTime() === before?.getTime()) return;
		before = last;
	}
}

async function fetchFirstMessage(
	thread: Djs.ThreadChannel
): Promise<Djs.Message | undefined> {
	if (db.settings.get(thread.guild.id, "configuration.pin")) {
		const cachedPin = thread.messages.cache.find(
			(m) => m.pinned && isPlaceholder(thread, m)
		);
		if (cachedPin) return cachedPin;
		const pinned = await fetchAllPinnedMessages(thread);
		if (pinned) return pinned;
	}
	return (
		thread.messages.cache.find((m) => isPlaceholder(thread, m)) ??
		(await fetchUntilMessage(thread))
	);
}

async function sendAndPin(thread: Djs.ThreadChannel): Promise<Djs.Message> {
	const toPin = db.settings.get(thread.guild.id, "configuration.pin");
	const messageToSend = db.getMessageToSend(thread.guild.id);
	const message = await thread.send({
		content: messageToSend,
		flags: Djs.MessageFlags.SuppressNotifications,
	});
	if (toPin) {
		try {
			await message.pin();
		} catch {
			//continue we should be able to continue even if pin fails as it is not critical
		}
	}

	return message;
}

async function fetchMessage(thread: Djs.ThreadChannel): Promise<Djs.Message> {
	const guildId = thread.guild.id;
	// Try cache first
	const cachedId = db.getCachedMessage(guildId, thread.id);
	if (cachedId) {
		const message = await thread.messages.fetch(cachedId).catch((e) => {
			if (e instanceof Djs.DiscordAPIError && e.code === 10008)
				db.forgetMessage(guildId, thread.id);
		});
		if (message && !isPlaceholder(thread, message)) db.forgetMessage(guildId, thread.id);
		else if (message) {
			if (db.settings.get(guildId, "configuration.pin") && !message.pinned)
				await message.pin().catch(() => undefined);
			db.rememberMessage(guildId, thread.id, message.id);
			return message;
		}
	}

	// Fallback to fetching
	const firstMessage = await fetchFirstMessage(thread);
	const shouldBePinned = db.settings.get(guildId, "configuration.pin");
	if (shouldBePinned && firstMessage && !firstMessage.pinned) {
		try {
			await firstMessage.pin();
		} catch {
			//continue we should be able to continue even if pin fails as it is not critical
		}
	}

	const message = firstMessage ?? (await sendAndPin(thread));

	// Cache the result
	db.rememberMessage(guildId, thread.id, message.id);
	return message;
}
