import * as Djs from "discord.js";
import db from "../database";
import { getUl } from "../i18n";
import {
	type CommandMode,
	type Configuration,
	TIMEOUT,
	type Translation,
} from "../interfaces";
import { commandMention } from "../utils";
import { describeBehavior } from "../utils/behavior";

export type PanelPage = "modes" | "auto" | "lists";

const PAGES: PanelPage[] = ["modes", "lists", "auto"];

type ToggleKey = keyof Pick<
	Configuration,
	| "followOnlyRole"
	| "followOnlyChannel"
	| "followOnlyRoleIn"
	| "manualMode"
	| "onThreadCreated"
	| "onChannelUpdate"
	| "onMemberUpdate"
	| "onNewMember"
>;

const AUTO_KEYS = [
	"onThreadCreated",
	"onChannelUpdate",
	"onMemberUpdate",
	"onNewMember",
] as const satisfies ToggleKey[];

const TOGGLE_KEYS: ToggleKey[] = [
	"followOnlyRole",
	"followOnlyChannel",
	"followOnlyRoleIn",
	"manualMode",
	...AUTO_KEYS,
];

const PREFIX = "panel";
// Lists contain role mentions: never ping them
const NO_MENTIONS: Djs.MessageMentionOptions = { parse: [] };

function getConfig(guildId: string): Configuration {
	return db.settings.get(guildId, "configuration") ?? db.defaultValues.configuration;
}

function hasAuditLog(guild: Djs.Guild) {
	return guild.members.me?.permissions.has(Djs.PermissionFlagsBits.ViewAuditLog) ?? false;
}

/**
 * Toggle a setting. Returns a warning to display if the change was refused.
 */
function toggle(guild: Djs.Guild, key: ToggleKey, ul: Translation): string | undefined {
	const config = getConfig(guild.id);
	if (key === "manualMode") {
		const manual = !config.manualMode;
		db.settings.set(guild.id, manual, "configuration.manualMode");
		const canAudit = hasAuditLog(guild);
		for (const auto of AUTO_KEYS)
			db.settings.set(
				guild.id,
				!manual && (auto !== "onMemberUpdate" || canAudit),
				`configuration.${auto}`
			);
		return !manual && !canAudit ? ul("panel.missingAuditLog") : undefined;
	}
	const roleInConflict =
		(key === "followOnlyRoleIn" && (config.followOnlyRole || config.followOnlyChannel)) ||
		(key !== "followOnlyRoleIn" &&
			key.startsWith("followOnly") &&
			config.followOnlyRoleIn);
	if (roleInConflict) return;

	const value = !config[key];
	if (key === "onMemberUpdate" && value && !hasAuditLog(guild))
		return ul("panel.missingAuditLog");
	db.settings.set(guild.id, value, `configuration.${key}`);
}

const CHANNEL_KEYS = ["category", "channel", "forum", "thread"] as const;
type ChannelKey = (typeof CHANNEL_KEYS)[number];
const MAX_SELECT = 25;

function channelKey(type: Djs.ChannelType): ChannelKey | undefined {
	switch (type) {
		case Djs.ChannelType.GuildCategory:
			return "category";
		case Djs.ChannelType.GuildText:
			return "channel";
		case Djs.ChannelType.GuildForum:
			return "forum";
		case Djs.ChannelType.PublicThread:
		case Djs.ChannelType.PrivateThread:
			return "thread";
	}
}

function opposite(mode: CommandMode): CommandMode {
	return mode === "follow" ? "ignore" : "follow";
}

function trackedChannelIds(guildId: string, mode: CommandMode) {
	return CHANNEL_KEYS.flatMap((key) => db.getMaps(mode, key, guildId));
}

/** Lists edited by the panel: the one actually used by the current modes. */
function listModes(guildId: string) {
	const config = getConfig(guildId);
	return {
		channels: (config.followOnlyChannel ? "follow" : "ignore") as CommandMode,
		roles: config.followOnlyRoleIn
			? undefined
			: ((config.followOnlyRole ? "follow" : "ignore") as CommandMode),
	};
}

function movedWarning(ul: Translation, from: CommandMode, items: string[]) {
	if (items.length === 0) return;
	return ul(`panel.lists.moved.${from}`, { items: items.join(", ") });
}

function saveRoles(
	guild: Djs.Guild,
	mode: CommandMode,
	values: string[],
	ul: Translation
) {
	const ids = values.filter((id) => id !== guild.id);
	const other = opposite(mode);
	const otherIds = db.settings.get(guild.id, `${other}.role`) ?? [];
	const moved = otherIds.filter((id) => ids.includes(id));
	if (moved.length > 0)
		db.settings.set(
			guild.id,
			otherIds.filter((id) => !moved.includes(id)),
			`${other}.role`
		);
	db.settings.set(guild.id, ids, `${mode}.role`);
	return movedWarning(ul, other, moved.map(Djs.roleMention));
}

function saveChannels(
	guild: Djs.Guild,
	mode: CommandMode,
	selected: Djs.ChannelSelectMenuInteraction["channels"],
	ul: Translation
) {
	const lists: Record<ChannelKey, string[]> = {
		category: [],
		channel: [],
		forum: [],
		thread: [],
	};
	for (const channel of selected.values()) {
		const key = channelKey(channel.type);
		if (key) lists[key].push(channel.id);
	}
	// Ids the select couldn't show (archived threads…) are kept as is
	for (const key of CHANNEL_KEYS)
		for (const id of db.getMaps(mode, key, guild.id))
			if (!guild.channels.cache.has(id)) lists[key].push(id);

	const other = opposite(mode);
	const moved: string[] = [];
	for (const key of CHANNEL_KEYS) {
		const otherIds = db.getMaps(other, key, guild.id);
		const conflicts = otherIds.filter((id) => selected.has(id));
		if (conflicts.length === 0) continue;
		moved.push(...conflicts);
		db.setTrackedItem(
			other,
			key,
			guild.id,
			otherIds.filter((id) => !conflicts.includes(id))
		);
	}
	for (const key of CHANNEL_KEYS) db.setTrackedItem(mode, key, guild.id, lists[key]);
	return movedWarning(ul, other, moved.map(Djs.channelMention));
}

const MAX_LINES = 15;

function shortList(mentions: string[], max = 40) {
	const shown = mentions.slice(0, max).join(", ");
	return mentions.length > max ? `${shown}… (+${mentions.length - max})` : shown;
}

function addListsPage(
	container: Djs.ContainerBuilder,
	guild: Djs.Guild,
	ul: Translation,
	closed: boolean
) {
	const client = guild.client;
	const text = (content: string) =>
		container.addTextDisplayComponents(new Djs.TextDisplayBuilder().setContent(content));
	const tooMany = (mode: CommandMode, sub: string, mentions: string[]) =>
		text(
			`${shortList(mentions)}\n-# ${ul("panel.lists.tooMany", { cmd: commandMention(client, mode, sub) })}`
		);
	const modes = listModes(guild.id);
	// The "specific" lists that apply: followed in role-in mode, ignored otherwise
	const roleInMode: CommandMode = modes.roles ? "ignore" : "follow";
	const roleIns = db.settings.get(guild.id, `${roleInMode}.onlyRoleIn`) ?? [];

	if (!modes.roles) {
		text(
			ul("panel.lists.roleIn", {
				cmd: commandMention(client, "follow", "specific"),
				name: ul("configuration.roleIn.name"),
			})
		);
	} else {
		const mode = modes.roles;
		const ids = db.settings.get(guild.id, `${mode}.role`) ?? [];
		text(
			`**${ul(`panel.lists.${mode}.roles`)}**\n${ul(`panel.lists.${mode}.rolesDesc`)}`
		);
		if (ids.length > MAX_SELECT) tooMany(mode, "role", ids.map(Djs.roleMention));
		else
			container.addActionRowComponents(
				new Djs.ActionRowBuilder<Djs.RoleSelectMenuBuilder>().addComponents(
					new Djs.RoleSelectMenuBuilder()
						.setCustomId(`${PREFIX}:roles:${mode}`)
						.setPlaceholder(ul("panel.lists.rolesPlaceholder"))
						.setMinValues(0)
						.setMaxValues(MAX_SELECT)
						.setDefaultRoles(ids.filter((id) => guild.roles.cache.has(id)))
						.setDisabled(closed)
				)
			);
	}

	const mode = modes.channels;
	const ids = trackedChannelIds(guild.id, mode);
	const visible = ids.filter((id) => guild.channels.cache.has(id));
	text(
		`**${ul(`panel.lists.${mode}.channels`)}**\n${ul(`panel.lists.${mode}.channelsDesc`)}`
	);
	if (visible.length > MAX_SELECT)
		tooMany(mode, "channel", visible.map(Djs.channelMention));
	else
		container.addActionRowComponents(
			new Djs.ActionRowBuilder<Djs.ChannelSelectMenuBuilder>().addComponents(
				new Djs.ChannelSelectMenuBuilder()
					.setCustomId(`${PREFIX}:channels:${mode}`)
					.setPlaceholder(ul("panel.lists.channelsPlaceholder"))
					.setChannelTypes(
						Djs.ChannelType.GuildCategory,
						Djs.ChannelType.GuildText,
						Djs.ChannelType.GuildForum,
						Djs.ChannelType.PublicThread,
						Djs.ChannelType.PrivateThread
					)
					.setMinValues(0)
					.setMaxValues(MAX_SELECT)
					.setDefaultChannels(visible)
					.setDisabled(closed)
			)
		);
	const hidden = ids.length - visible.length;
	if (hidden > 0) text(`-# ${ul("panel.lists.hidden", { count: hidden })}`);

	if (roleIns.length > 0 || roleInMode === "follow") {
		const lines = roleIns
			.slice(0, MAX_LINES)
			.map(
				(r) =>
					`- ${Djs.roleMention(r.roleId)} → ${shortList(r.channelIds.map(Djs.channelMention), 10)}`
			);
		if (roleIns.length > MAX_LINES) lines.push(`- … (+${roleIns.length - MAX_LINES})`);
		text(
			`**${ul(`panel.lists.roleInTitle.${roleInMode}`)}**\n${lines.join("\n") || ul("common.none")}\n-# ${ul("panel.lists.roleInHint", { cmd: commandMention(client, roleInMode, "specific") })}`
		);
	}
}

function toggleButton(
	key: ToggleKey,
	enabled: boolean,
	ul: Translation,
	disabled: boolean
) {
	return new Djs.ButtonBuilder()
		.setCustomId(`${PREFIX}:toggle:${key}`)
		.setStyle(enabled ? Djs.ButtonStyle.Success : Djs.ButtonStyle.Secondary)
		.setLabel(enabled ? ul("common.enabled") : ul("common.disabled"))
		.setDisabled(disabled);
}

function section(
	title: string,
	text: string,
	button: Djs.ButtonBuilder,
	note?: string
): Djs.SectionBuilder {
	const content = note ? `**${title}**\n${text}\n-# ${note}` : `**${title}**\n${text}`;
	return new Djs.SectionBuilder()
		.addTextDisplayComponents(new Djs.TextDisplayBuilder().setContent(content))
		.setButtonAccessory(button);
}

function modesSections(guild: Djs.Guild, ul: Translation, closed: boolean) {
	const config = getConfig(guild.id);
	const client = guild.client;
	const follow = db.settings.get(guild.id, "follow");
	const followedChannels =
		(follow?.channel.length ?? 0) +
		(follow?.forum.length ?? 0) +
		(follow?.category.length ?? 0) +
		(follow?.thread.length ?? 0);
	const roleName = ul("configuration.follow.role.title");
	const channelName = ul("configuration.follow.thread.title");
	const roleInName = ul("configuration.roleIn.name");

	const count = (enabled: boolean, n: number) =>
		enabled ? ul("panel.modes.count", { count: n }) : undefined;
	const conflict = (blocked: boolean, other: string) =>
		blocked ? ul("panel.modes.conflict", { other }) : undefined;

	return [
		section(
			roleName,
			ul("panel.modes.role", { cmd: commandMention(client, "follow", "role") }),
			toggleButton(
				"followOnlyRole",
				config.followOnlyRole,
				ul,
				closed || config.followOnlyRoleIn
			),
			conflict(config.followOnlyRoleIn, roleInName) ??
				count(config.followOnlyRole, follow?.role.length ?? 0)
		),
		section(
			channelName,
			ul("panel.modes.channel", { cmd: commandMention(client, "follow", "channel") }),
			toggleButton(
				"followOnlyChannel",
				config.followOnlyChannel,
				ul,
				closed || config.followOnlyRoleIn
			),
			conflict(config.followOnlyRoleIn, roleInName) ??
				count(config.followOnlyChannel, followedChannels)
		),
		section(
			roleInName,
			ul("panel.modes.roleIn", { cmd: commandMention(client, "follow", "specific") }),
			toggleButton(
				"followOnlyRoleIn",
				config.followOnlyRoleIn,
				ul,
				closed || config.followOnlyRole || config.followOnlyChannel
			),
			conflict(
				config.followOnlyRole || config.followOnlyChannel,
				`${roleName} / ${channelName}`
			) ?? count(config.followOnlyRoleIn, follow?.onlyRoleIn.length ?? 0)
		),
	];
}

function autoSections(guild: Djs.Guild, ul: Translation, closed: boolean) {
	const config = getConfig(guild.id);
	const locked = closed || config.manualMode;
	const note = config.manualMode ? ul("panel.auto.locked") : undefined;
	const events: [(typeof AUTO_KEYS)[number], string, string][] = [
		["onThreadCreated", "configuration.thread.name", "panel.auto.thread"],
		["onChannelUpdate", "configuration.channel.name", "panel.auto.channel"],
		["onMemberUpdate", "configuration.member.name", "panel.auto.member"],
		["onNewMember", "configuration.newMember.name", "panel.auto.newMember"],
	];
	return [
		section(
			ul("configuration.disable.name"),
			ul("panel.auto.manual", { update: commandMention(guild.client, "update") }),
			toggleButton("manualMode", config.manualMode, ul, closed)
		),
		...events.map(([key, title, desc]) =>
			section(ul(title), ul(desc), toggleButton(key, config[key], ul, locked), note)
		),
	];
}

export function renderPanel(
	guild: Djs.Guild,
	ul: Translation,
	page: PanelPage,
	opts: { warning?: string; closed?: boolean } = {}
) {
	const closed = opts.closed ?? false;
	const separator = () =>
		new Djs.SeparatorBuilder()
			.setSpacing(Djs.SeparatorSpacingSize.Small)
			.setDivider(true);
	const intro = ul(`panel.${page}.intro`, {
		ignore: commandMention(guild.client, "ignore"),
	});

	const container = new Djs.ContainerBuilder()
		.setAccentColor(0x53dcaa)
		.addTextDisplayComponents(
			new Djs.TextDisplayBuilder().setContent(
				`## ${ul("panel.title")} · ${ul(`panel.page.${page}`)}\n${intro}`
			)
		)
		.addSeparatorComponents(separator());
	if (page === "modes")
		container.addSectionComponents(...modesSections(guild, ul, closed));
	else if (page === "auto")
		container.addSectionComponents(...autoSections(guild, ul, closed));
	else addListsPage(container, guild, ul, closed);

	if (opts.warning)
		container.addTextDisplayComponents(
			new Djs.TextDisplayBuilder().setContent(opts.warning)
		);

	container
		.addSeparatorComponents(separator())
		.addTextDisplayComponents(
			new Djs.TextDisplayBuilder().setContent(
				`### ${ul("configuration.modeInfo.current")}\n${describeBehavior(guild, ul)}`
			)
		);

	if (closed) {
		container.addTextDisplayComponents(
			new Djs.TextDisplayBuilder().setContent(
				`-# ${ul("panel.expired", { cmd: commandMention(guild.client, "config", "mode") })}`
			)
		);
		return [container];
	}

	const navigation =
		new Djs.ActionRowBuilder<Djs.StringSelectMenuBuilder>().addComponents(
			new Djs.StringSelectMenuBuilder()
				.setCustomId(`${PREFIX}:page`)
				.setPlaceholder(ul("panel.page.placeholder"))
				.addOptions(
					PAGES.map((p) => ({
						default: p === page,
						label: ul(`panel.page.${p}`),
						value: p,
					}))
				)
		);
	container.addActionRowComponents(navigation);
	return [container];
}

/**
 * Open the configuration panel and keep it interactive until it stays idle.
 */
export async function openPanel(
	interaction: Djs.ChatInputCommandInteraction,
	startPage: PanelPage
) {
	const guild = interaction.guild;
	if (!guild) return;
	const ul = getUl(interaction);
	let page = startPage;

	await interaction.reply({
		allowedMentions: NO_MENTIONS,
		components: renderPanel(guild, ul, page),
		flags: Djs.MessageFlags.IsComponentsV2,
	});
	const message = await interaction.fetchReply();

	const collector = message.createMessageComponentCollector({
		filter: (i) => i.user.id === interaction.user.id && i.customId.startsWith(PREFIX),
		idle: TIMEOUT,
	});

	collector.on("collect", async (i) => {
		let warning: string | undefined;
		const [, action, arg] = i.customId.split(":");
		const modes = listModes(guild.id);
		if (i.isStringSelectMenu() && action === "page") {
			page = i.values[0] as PanelPage;
		} else if (i.isRoleSelectMenu() && arg === modes.roles) {
			warning = saveRoles(guild, modes.roles, i.values, ul);
		} else if (i.isChannelSelectMenu() && arg === modes.channels) {
			warning = saveChannels(guild, modes.channels, i.channels, ul);
		} else if (i.isButton()) {
			const key = i.customId.split(":")[2] as ToggleKey;
			if (TOGGLE_KEYS.includes(key)) warning = toggle(guild, key, ul);
		}
		await i.update({
			allowedMentions: NO_MENTIONS,
			components: renderPanel(guild, ul, page, { warning }),
		});
	});

	collector.on("end", async () => {
		await interaction
			.editReply({
				allowedMentions: NO_MENTIONS,
				components: renderPanel(guild, ul, page, { closed: true }),
			})
			.catch(() => undefined);
	});
}
