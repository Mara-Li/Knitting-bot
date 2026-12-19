import * as Djs from "discord.js";
import db from "../database";
import { getUl } from "../i18n";
import {
	AUTO_KEYS,
	BULK_FIELDS,
	CHANNEL_KEYS,
	CHANNEL_TYPES,
	type ChannelKey,
	type CommandMode,
	type Configuration,
	DEFAULT_IGNORE_FOLLOW,
	DEFAULT_MESSAGE,
	FILTER_LISTS,
	type IgnoreFollow,
	LANGUAGES,
	LISTS,
	type ListKind,
	type ListRef,
	type ListTarget,
	LOG_CHANNEL_TYPES,
	MAX_LINES,
	MAX_SELECT,
	MESSAGE_PREVIEW,
	NO_MENTIONS,
	PAGE_EMOJI,
	PAGES,
	PANEL_LIFETIME,
	PANEL_PREFIX,
	type PanelPage,
	type PanelState,
	type ServerData,
	TIMEOUT,
	TOGGLE_KEYS,
	type ToggleKey,
	type Translation,
	type TranslationKey,
} from "../interfaces";
import { commandMention } from "../utils";
import { describeBehavior } from "../utils/behavior";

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
	if (config.manualMode && (AUTO_KEYS as readonly ToggleKey[]).includes(key))
		return ul("panel.auto.locked");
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

function channelKey(type: Djs.ChannelType | undefined): ChannelKey | undefined {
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

function listKey(list: ListRef) {
	return `${list.mode}:${list.kind}`;
}

function parseListKey(value: string): ListRef | undefined {
	return LISTS.find((l) => listKey(l) === value);
}

/** List matching the active modes, shown first. */
export function defaultList(guildId: string): ListRef {
	const config = getConfig(guildId);
	if (config.followOnlyRoleIn) return { kind: "roleIn", mode: "follow" };
	if (config.followOnlyRole) return { kind: "roles", mode: "follow" };
	if (config.followOnlyChannel) return { kind: "channels", mode: "follow" };
	return { kind: "roles", mode: "ignore" };
}

function followCount(guildId: string, kind: ListKind) {
	const follow = db.settings.get(guildId, "follow");
	if (!follow) return 0;
	if (kind === "roles") return follow.role.length;
	if (kind === "roleIn") return follow.onlyRoleIn.length;
	return CHANNEL_KEYS.reduce((n, key) => n + follow[key].length, 0);
}

function isListUsed(config: Configuration, { mode, kind }: ListRef) {
	const follow = mode === "follow";
	if (kind === "roleIn") return follow === config.followOnlyRoleIn;
	if (kind === "channels") return follow === config.followOnlyChannel;
	// Ignored roles are checked before followed roles
	return !config.followOnlyRoleIn && (!follow || config.followOnlyRole);
}

function listIds(lists: IgnoreFollow, kind: ListKind, roleId?: string): string[] {
	if (kind === "roles") return lists.role ?? [];
	if (kind === "channels") return CHANNEL_KEYS.flatMap((key) => lists[key] ?? []);
	if (!roleId) return [];
	return (lists.onlyRoleIn ?? []).find((r) => r.roleId === roleId)?.channelIds ?? [];
}

function setRoleIn(lists: IgnoreFollow, roleId: string, channelIds: string[]) {
	lists.onlyRoleIn = (lists.onlyRoleIn ?? []).filter((r) => r.roleId !== roleId);
	if (channelIds.length > 0) lists.onlyRoleIn.push({ channelIds, roleId });
}

/**
 * Ids of the list being edited. `hidden` are ids the selects can't show
 * (archived threads, deleted items): they are kept untouched on save.
 */
function readList(guild: Djs.Guild, list: ListRef, roleId?: string) {
	const lists = db.settings.get(guild.id, list.mode) ?? db.defaultValues[list.mode];
	const all = listIds(lists, list.kind, roleId);
	const known = (id: string) =>
		list.kind === "roles" ? guild.roles.cache.has(id) : guild.channels.cache.has(id);
	return { hidden: all.filter((id) => !known(id)), visible: all.filter(known) };
}

/** Chunks of 25, with an empty last page when there is no room left to add. */
function paginate(ids: string[]) {
	const pages: string[][] = [];
	for (let i = 0; i < ids.length; i += MAX_SELECT)
		pages.push(ids.slice(i, i + MAX_SELECT));
	if (ids.length % MAX_SELECT === 0) pages.push([]);
	return pages;
}

function movedWarning(ul: Translation, from: CommandMode, items: string[]) {
	if (items.length === 0) return;
	// Bounded: a bulk add can move up to 125 items
	const rest = items.length - MAX_LINES;
	return ul(`panel.lists.moved.${from}`, {
		count: items.length,
		items: items.slice(0, MAX_LINES).join(", ") + (rest > 0 ? ` (+${rest})` : ""),
	});
}

/**
 * Save a selection in a list: ids `shown` but no longer selected are removed, new ones added
 * (`shown` is empty when appending). Items also present in the opposite list are moved.
 * Both lists are written at once.
 */
function saveSelection(
	guild: Djs.Guild,
	{ list, roleId, shown = [] }: ListTarget,
	selected: string[],
	types: Map<string, Djs.ChannelType>,
	ul: Translation,
	append = false
) {
	if (list.kind === "roleIn" && !roleId) return;
	const data = db.settings.get(guild.id) as ServerData;
	const other = opposite(list.mode);
	// Older guilds may miss some keys
	for (const mode of ["follow", "ignore"] as const)
		data[mode] = { ...DEFAULT_IGNORE_FOLLOW, ...data[mode] };
	const target = data[list.mode];
	const before = listIds(target, list.kind, roleId);
	const unselected = new Set(append ? [] : shown.filter((id) => !selected.includes(id)));
	const ids = [
		...new Set([...before.filter((id) => !unselected.has(id)), ...selected]),
	].filter((id) => id !== guild.id);
	const added = ids.filter((id) => !before.includes(id)).length;
	const removed = before.length - (ids.length - added);
	const moved = listIds(data[other], list.kind, roleId).filter((id) => ids.includes(id));

	if (list.kind === "roles") {
		target.role = ids;
		data[other].role = data[other].role.filter((id) => !moved.includes(id));
	} else if (list.kind === "channels") {
		const previous = new Map(
			CHANNEL_KEYS.flatMap((key) => target[key].map((id) => [id, key] as const))
		);
		for (const key of CHANNEL_KEYS) {
			target[key] = [];
			data[other][key] = data[other][key].filter((id) => !moved.includes(id));
		}
		for (const id of ids) {
			const key =
				channelKey(types.get(id) ?? guild.channels.cache.get(id)?.type) ??
				previous.get(id);
			if (key) target[key].push(id);
		}
	} else if (roleId) {
		setRoleIn(target, roleId, ids);
		if (moved.length > 0)
			setRoleIn(
				data[other],
				roleId,
				listIds(data[other], "roleIn", roleId).filter((id) => !moved.includes(id))
			);
	}
	db.settings.set(guild.id, data);

	const mention = list.kind === "roles" ? Djs.roleMention : Djs.channelMention;
	return (
		[
			added > 0 || append ? ul("panel.lists.added", { count: added }) : undefined,
			removed > 0 ? ul("panel.lists.removed", { count: removed }) : undefined,
			movedWarning(ul, other, moved.map(mention)),
		]
			.filter(Boolean)
			.join("\n") || undefined
	);
}

function addListsPage(
	container: Djs.ContainerBuilder,
	guild: Djs.Guild,
	ul: Translation,
	state: PanelState,
	closed: boolean
) {
	const config = getConfig(guild.id);
	const title = (l: ListRef) =>
		l.kind === "roleIn"
			? ul(`panel.lists.roleInTitle.${l.mode}`)
			: ul(`panel.lists.${l.mode}.${l.kind}`);
	if (!state.showInactive && !isListUsed(config, state.list)) {
		state.list = defaultList(guild.id);
		state.listPage = 0;
		state.roleId = undefined;
	}
	const { list, roleId } = state;
	const inactive = LISTS.filter((l) => !isListUsed(config, l));
	const shown = state.showInactive ? LISTS : LISTS.filter((l) => isListUsed(config, l));
	const options: Djs.APISelectMenuOption[] = shown.map((l) => ({
		default: listKey(l) === listKey(list),
		description: !state.showInactive
			? undefined
			: isListUsed(config, l)
				? ul("panel.lists.used")
				: ul("panel.lists.unusedShort"),
		label: title(l),
		value: listKey(l),
	}));
	if (inactive.length > 0)
		options.push({
			emoji: { name: state.showInactive ? "🙈" : "👁️" },
			label: state.showInactive
				? ul("panel.lists.hideInactive")
				: ul("panel.lists.showInactive", { count: inactive.length }),
			value: state.showInactive ? "inactive:hide" : "inactive:show",
		});
	const text = (content: string) =>
		container.addTextDisplayComponents(new Djs.TextDisplayBuilder().setContent(content));

	container.addActionRowComponents(
		new Djs.ActionRowBuilder<Djs.StringSelectMenuBuilder>().addComponents(
			new Djs.StringSelectMenuBuilder()
				.setCustomId(`${PANEL_PREFIX}:list`)
				.setPlaceholder(ul("panel.lists.choose"))
				.setDisabled(closed)
				.addOptions(options)
		)
	);

	const desc =
		list.kind === "roleIn"
			? ul(`panel.lists.${list.mode}.roleInDesc`)
			: ul(`panel.lists.${list.mode}.${list.kind}Desc`);
	const unused = isListUsed(config, list) ? "" : `\n-# ${ul("panel.lists.unused")}`;
	text(`${desc}${unused}`);

	if (list.kind === "roleIn") {
		const entries = db.settings.get(guild.id, `${list.mode}.onlyRoleIn`) ?? [];
		const lines = entries
			.slice(0, MAX_LINES)
			.map(
				(r) =>
					`- ${ul("panel.lists.roleInCount", { count: r.channelIds.length, role: Djs.roleMention(r.roleId) })}`
			);
		if (entries.length > MAX_LINES) lines.push(`- … (+${entries.length - MAX_LINES})`);
		text(lines.join("\n") || `-# ${ul("panel.lists.roleInEmpty")}`);
		container.addActionRowComponents(
			new Djs.ActionRowBuilder<Djs.RoleSelectMenuBuilder>().addComponents(
				new Djs.RoleSelectMenuBuilder()
					.setCustomId(`${PANEL_PREFIX}:roleInRole`)
					.setPlaceholder(ul("panel.lists.roleInPick"))
					.setMinValues(0)
					.setMaxValues(1)
					.setDefaultRoles(roleId ? [roleId] : [])
					.setDisabled(closed)
			)
		);
		if (!roleId) return;
	}

	const { visible, hidden } = readList(guild, list, roleId);
	const pages = paginate(visible);
	const page = Math.min(state.listPage, pages.length - 1);
	state.listPage = page;
	state.shown = pages[page];
	const itemsId = `${PANEL_PREFIX}:items:${state.render}`;
	const placeholder =
		list.kind === "roles"
			? ul("panel.lists.rolesPlaceholder")
			: ul("panel.lists.channelsPlaceholder");
	const select =
		list.kind === "roles"
			? new Djs.RoleSelectMenuBuilder().setDefaultRoles(pages[page])
			: new Djs.ChannelSelectMenuBuilder()
					.setChannelTypes(...CHANNEL_TYPES)
					.setDefaultChannels(pages[page]);
	select
		.setCustomId(itemsId)
		.setPlaceholder(placeholder)
		.setMinValues(0)
		.setMaxValues(MAX_SELECT)
		.setDisabled(closed);
	container.addActionRowComponents(
		new Djs.ActionRowBuilder<
			Djs.RoleSelectMenuBuilder | Djs.ChannelSelectMenuBuilder
		>().addComponents(select)
	);

	text(`-# ${ul("panel.lists.limit")}`);

	const buttons = new Djs.ActionRowBuilder<Djs.ButtonBuilder>();
	if (pages.length > 1)
		buttons.addComponents(
			new Djs.ButtonBuilder()
				.setCustomId(`${PANEL_PREFIX}:listPage:prev`)
				.setStyle(Djs.ButtonStyle.Secondary)
				.setLabel("◀")
				.setDisabled(closed || page === 0),
			new Djs.ButtonBuilder()
				.setCustomId(`${PANEL_PREFIX}:listPage:current`)
				.setStyle(Djs.ButtonStyle.Secondary)
				.setLabel(ul("panel.lists.page", { page: page + 1, total: pages.length }))
				.setDisabled(true),
			new Djs.ButtonBuilder()
				.setCustomId(`${PANEL_PREFIX}:listPage:next`)
				.setStyle(Djs.ButtonStyle.Secondary)
				.setLabel("▶")
				.setDisabled(closed || page === pages.length - 1)
		);
	buttons.addComponents(
		new Djs.ButtonBuilder()
			.setCustomId(`${PANEL_PREFIX}:bulk:${state.render}`)
			.setStyle(Djs.ButtonStyle.Primary)
			.setEmoji("➕")
			.setLabel(ul("panel.lists.bulk.button"))
			.setDisabled(closed)
	);
	container.addActionRowComponents(buttons);
	if (hidden.length > 0) text(`-# ${ul("panel.lists.hidden", { count: hidden.length })}`);
}

function toggleButton(
	key: ToggleKey,
	enabled: boolean,
	ul: Translation,
	disabled: boolean
) {
	return new Djs.ButtonBuilder()
		.setCustomId(`${PANEL_PREFIX}:toggle:${key}`)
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
	const followedChannels = followCount(guild.id, "channels");
	const roleName = ul("configuration.follow.role.title");
	const channelName = ul("configuration.follow.thread.title");
	const roleInName = ul("configuration.roleIn.name");
	const listsPage = ul("panel.page.lists");

	const count = (enabled: boolean, n: number) =>
		enabled ? ul("panel.modes.count", { count: n }) : undefined;
	const conflict = (blocked: boolean, other: string) =>
		blocked ? ul("panel.modes.conflict", { other }) : undefined;

	return [
		section(
			roleName,
			ul("panel.modes.role", { page: listsPage }),
			toggleButton(
				"followOnlyRole",
				config.followOnlyRole,
				ul,
				closed || config.followOnlyRoleIn
			),
			conflict(config.followOnlyRoleIn, roleInName) ??
				count(config.followOnlyRole, followCount(guild.id, "roles"))
		),
		section(
			channelName,
			ul("panel.modes.channel", { page: listsPage }),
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
			ul("panel.modes.roleIn", { page: listsPage }),
			toggleButton(
				"followOnlyRoleIn",
				config.followOnlyRoleIn,
				ul,
				closed || config.followOnlyRole || config.followOnlyChannel
			),
			conflict(
				config.followOnlyRole || config.followOnlyChannel,
				`${roleName} / ${channelName}`
			) ?? count(config.followOnlyRoleIn, followCount(guild.id, "roleIn"))
		),
	];
}

function autoSections(guild: Djs.Guild, ul: Translation, closed: boolean) {
	const config = getConfig(guild.id);
	const locked = closed || config.manualMode;
	const note = config.manualMode ? ul("panel.auto.locked") : undefined;
	const events: [(typeof AUTO_KEYS)[number], TranslationKey, TranslationKey][] = [
		["onThreadCreated", "configuration.thread.name", "panel.auto.thread"],
		["onChannelUpdate", "configuration.channel.name", "panel.auto.channel"],
		["onMemberUpdate", "configuration.member.name", "panel.auto.member"],
		["onNewMember", "configuration.newMember.name", "panel.auto.newMember"],
	];
	return [
		section(
			ul("configuration.disable.name"),
			ul("panel.auto.manual", { update: commandMention(guild, "update") }),
			toggleButton("manualMode", config.manualMode, ul, closed)
		),
		...events.map(([key, title, desc]) =>
			section(ul(title), ul(desc), toggleButton(key, config[key], ul, locked), note)
		),
	];
}

function addGeneralPage(
	container: Djs.ContainerBuilder,
	guild: Djs.Guild,
	ul: Translation,
	closed: boolean
) {
	const config = getConfig(guild.id);
	const text = (content: string) =>
		container.addTextDisplayComponents(new Djs.TextDisplayBuilder().setContent(content));

	text(`**${ul("panel.general.log.title")}**\n${ul("panel.general.log.desc")}`);
	container.addActionRowComponents(
		new Djs.ActionRowBuilder<Djs.ChannelSelectMenuBuilder>().addComponents(
			new Djs.ChannelSelectMenuBuilder()
				.setCustomId(`${PANEL_PREFIX}:log`)
				.setPlaceholder(ul("panel.general.log.placeholder"))
				.setChannelTypes(...LOG_CHANNEL_TYPES)
				.setMinValues(0)
				.setMaxValues(1)
				.setDefaultChannels(typeof config.log === "string" ? [config.log] : [])
				.setDisabled(closed)
		)
	);

	text(`**${ul("panel.general.language.title")}**\n${ul("panel.general.language.desc")}`);
	const language = db.getLanguage(guild.id);
	container.addActionRowComponents(
		new Djs.ActionRowBuilder<Djs.StringSelectMenuBuilder>().addComponents(
			new Djs.StringSelectMenuBuilder()
				.setCustomId(`${PANEL_PREFIX}:language`)
				.setDisabled(closed)
				.addOptions(
					LANGUAGES.map((l) => ({
						default: language.startsWith(l.value.split("-")[0]),
						label: l.label,
						value: l.value,
					}))
				)
		)
	);

	const message = truncate(config.messageToSend || DEFAULT_MESSAGE, MESSAGE_PREVIEW);
	container.addSectionComponents(
		section(
			ul("panel.general.pin.title"),
			ul("panel.general.pin.desc"),
			new Djs.ButtonBuilder()
				.setCustomId(`${PANEL_PREFIX}:pin`)
				.setStyle(config.pin ? Djs.ButtonStyle.Success : Djs.ButtonStyle.Secondary)
				.setLabel(config.pin ? ul("common.enabled") : ul("common.disabled"))
				.setDisabled(closed)
		),
		section(
			ul("panel.general.message.title"),
			`${ul("panel.general.message.desc")}\n>>> ${Djs.escapeMarkdown(message)}`,
			new Djs.ButtonBuilder()
				.setCustomId(`${PANEL_PREFIX}:message`)
				.setStyle(Djs.ButtonStyle.Primary)
				.setLabel(ul("panel.general.message.edit"))
				.setDisabled(closed)
		)
	);
}

function truncate(text: string, max: number) {
	return text.length > max ? `${text.slice(0, max)}…` : text;
}

function bulkModal(list: ListRef, ul: Translation, customId: string) {
	const modal = new Djs.ModalBuilder()
		.setCustomId(customId)
		.setTitle(ul("panel.lists.bulk.title"));
	for (let n = 0; n < BULK_FIELDS; n++) {
		const label = new Djs.LabelBuilder().setLabel(
			ul("panel.lists.bulk.field", {
				from: n * MAX_SELECT + 1,
				to: (n + 1) * MAX_SELECT,
			})
		);
		if (n === 0) label.setDescription(ul("panel.lists.bulk.hint"));
		if (list.kind === "roles")
			label.setRoleSelectMenuComponent(
				new Djs.RoleSelectMenuBuilder()
					.setCustomId(`bulk${n}`)
					.setMaxValues(MAX_SELECT)
					.setRequired(false)
			);
		else
			label.setChannelSelectMenuComponent(
				new Djs.ChannelSelectMenuBuilder()
					.setCustomId(`bulk${n}`)
					.setChannelTypes(...CHANNEL_TYPES)
					.setMaxValues(MAX_SELECT)
					.setRequired(false)
			);
		modal.addLabelComponents(label);
	}
	return modal;
}

function messageModal(guild: Djs.Guild, ul: Translation, customId: string) {
	const current = getConfig(guild.id).messageToSend;
	const input = new Djs.TextInputBuilder()
		.setCustomId("message")
		.setStyle(Djs.TextInputStyle.Paragraph)
		.setRequired(false)
		.setMaxLength(2000)
		.setPlaceholder(DEFAULT_MESSAGE);
	if (current && current !== DEFAULT_MESSAGE) input.setValue(current);
	return new Djs.ModalBuilder()
		.setCustomId(customId)
		.setTitle(ul("panel.general.message.title"))
		.addLabelComponents(
			new Djs.LabelBuilder()
				.setLabel(ul("panel.general.message.title"))
				.setDescription(ul("panel.general.message.hint"))
				.setTextInputComponent(input)
		);
}

function filterName(ul: Translation, key: ToggleKey) {
	if (key === "followOnlyRole") return ul("configuration.follow.role.title");
	if (key === "followOnlyChannel") return ul("configuration.follow.thread.title");
	return ul("configuration.roleIn.name");
}

export function renderPanel(
	guild: Djs.Guild,
	ul: Translation,
	state: PanelState,
	opts: { warning?: string; closed?: boolean } = {}
) {
	const { page } = state;
	state.render = (state.render ?? 0) + 1;
	const closed = opts.closed ?? false;
	const separator = () =>
		new Djs.SeparatorBuilder()
			.setSpacing(Djs.SeparatorSpacingSize.Small)
			.setDivider(true);
	const intro = ul(`panel.${page}.intro`, { page: ul("panel.page.lists") });

	const container = new Djs.ContainerBuilder()
		.setAccentColor(0x53dcaa)
		.addTextDisplayComponents(
			new Djs.TextDisplayBuilder().setContent(
				`## ${ul("panel.title")} · ${PAGE_EMOJI[page]} ${ul(`panel.page.${page}`)}\n${intro}`
			)
		)
		.addSeparatorComponents(separator());
	if (page === "modes")
		container.addSectionComponents(...modesSections(guild, ul, closed));
	else if (page === "auto")
		container.addSectionComponents(...autoSections(guild, ul, closed));
	else if (page === "general") addGeneralPage(container, guild, ul, closed);
	else addListsPage(container, guild, ul, state, closed);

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
				`-# ${ul("panel.expired", { cmd: commandMention(guild, "config") })}`
			)
		);
		return [container];
	}

	const navigation =
		new Djs.ActionRowBuilder<Djs.StringSelectMenuBuilder>().addComponents(
			new Djs.StringSelectMenuBuilder()
				.setCustomId(`${PANEL_PREFIX}:page`)
				.setPlaceholder(ul("panel.page.placeholder"))
				.addOptions(
					PAGES.map((p) => ({
						default: p === page,
						description: ul(`panel.pageDesc.${p}`),
						emoji: PAGE_EMOJI[p],
						label: ul(`panel.page.${p}`),
						value: p,
					}))
				)
		);
	container
		.addSeparatorComponents(separator())
		.addTextDisplayComponents(
			new Djs.TextDisplayBuilder().setContent(
				`### ${ul("panel.nav.title")}\n-# ${ul("panel.nav.hint")}`
			)
		)
		.addActionRowComponents(navigation);
	return [container];
}

/**
 * Open the configuration panel and keep it interactive until it stays idle.
 */
export async function openPanel(
	interaction: Djs.ChatInputCommandInteraction,
	startPage: PanelPage = "modes"
) {
	const guild = interaction.guild;
	if (!guild) return;
	let ul = getUl(interaction);
	const state: PanelState = {
		list: defaultList(guild.id),
		listPage: 0,
		page: startPage,
	};

	await interaction.reply({
		allowedMentions: NO_MENTIONS,
		components: renderPanel(guild, ul, state),
		flags: Djs.MessageFlags.IsComponentsV2,
	});
	const message = await interaction.fetchReply();

	const collector = message.createMessageComponentCollector({
		filter: (i) =>
			i.user.id === interaction.user.id && i.customId.startsWith(PANEL_PREFIX),
		idle: TIMEOUT,
		// Permissions are not checked again after opening
		time: PANEL_LIFETIME,
	});

	collector.on("collect", async (i) => {
		try {
			await handlePanelInteraction(i);
		} catch (error) {
			console.error("[panel]", i.customId, error);
			const content = ul("common.error", { error: String(error) });
			if (i.replied || i.deferred)
				await i
					.followUp({ content, flags: Djs.MessageFlags.Ephemeral })
					.catch(() => undefined);
			else
				await i
					.reply({ content, flags: Djs.MessageFlags.Ephemeral })
					.catch(() => undefined);
		}
	});

	const handlePanelInteraction = async (i: Djs.MessageComponentInteraction) => {
		let warning: string | undefined;
		const [, action, arg] = i.customId.split(":");
		// Unique per click: a modal opened from another panel or click can't be taken
		const modalId = `${PANEL_PREFIX}:modal:${i.id}`;
		const awaitModal = async () => {
			const submit = await i
				.awaitModalSubmit({
					filter: (m) => m.customId === modalId && m.user.id === interaction.user.id,
					time: TIMEOUT,
				})
				.catch(() => undefined);
			if (!submit?.isFromMessage()) return;
			if (!collector.ended) return submit;
			await submit.reply({
				content: ul("panel.expired", { cmd: commandMention(guild, "config") }),
				flags: Djs.MessageFlags.Ephemeral,
			});
		};
		if (i.isButton() && action === "message") {
			await i.showModal(messageModal(guild, ul, modalId));
			const submit = await awaitModal();
			if (!submit) return;
			const message = submit.fields.getTextInputValue("message");
			// Empty resets the message, blank (spaces only) can't be sent by Discord
			const blank = message.length > 0 && message.trim().length === 0;
			if (!blank)
				db.settings.set(
					guild.id,
					message || DEFAULT_MESSAGE,
					"configuration.messageToSend"
				);
			await submit.update({
				allowedMentions: NO_MENTIONS,
				components: renderPanel(guild, ul, state, {
					warning: blank ? ul("panel.general.message.blank") : undefined,
				}),
			});
			return;
		}
		if (i.isButton() && action === "bulk" && Number(arg) !== state.render) {
			// The list shown may not be the one in the state: don't open the modal
			warning = ul("panel.lists.stale");
		} else if (i.isButton() && action === "bulk") {
			const target: ListTarget = { list: state.list, roleId: state.roleId };
			await i.showModal(bulkModal(target.list, ul, modalId));
			const submit = await awaitModal();
			if (!submit) return;
			const { list } = target;
			const ids: string[] = [];
			const types = new Map<string, Djs.ChannelType>();
			for (let n = 0; n < BULK_FIELDS; n++) {
				if (list.kind === "roles")
					ids.push(...(submit.fields.getSelectedRoles(`bulk${n}`, false)?.keys() ?? []));
				else
					for (const channel of submit.fields
						.getSelectedChannels(`bulk${n}`, false)
						?.values() ?? []) {
						ids.push(channel.id);
						types.set(channel.id, channel.type);
					}
			}
			const warning = saveSelection(guild, target, ids, types, ul, true);
			await submit.update({
				allowedMentions: NO_MENTIONS,
				components: renderPanel(guild, ul, state, { warning }),
			});
			return;
		}
		if (i.isStringSelectMenu() && action === "page") {
			state.page = i.values[0] as PanelPage;
		} else if (i.isStringSelectMenu() && action === "list") {
			const value = i.values[0];
			if (value.startsWith("inactive:")) state.showInactive = value === "inactive:show";
			else {
				state.list = parseListKey(value) ?? state.list;
				state.listPage = 0;
				state.roleId = undefined;
			}
		} else if (i.isRoleSelectMenu() && action === "roleInRole") {
			state.roleId = i.values[0];
			state.listPage = 0;
		} else if ((i.isRoleSelectMenu() || i.isChannelSelectMenu()) && action === "items") {
			// Sent from a render the user didn't see (update not received yet)
			if (Number(arg) !== state.render) warning = ul("panel.lists.stale");
			else {
				const types = new Map<string, Djs.ChannelType>();
				if (i.isChannelSelectMenu())
					for (const channel of i.channels.values()) types.set(channel.id, channel.type);
				warning = saveSelection(guild, state, i.values, types, ul);
			}
		} else if (i.isChannelSelectMenu() && action === "log") {
			db.settings.set(guild.id, i.values[0] ?? false, "configuration.log");
		} else if (i.isStringSelectMenu() && action === "language") {
			const language = LANGUAGES.find((l) => l.value === i.values[0]);
			if (language) db.settings.set(guild.id, language.value, "configuration.language");
			ul = getUl(interaction);
		} else if (i.isButton() && action === "pin") {
			db.settings.set(guild.id, !getConfig(guild.id).pin, "configuration.pin");
		} else if (i.isButton() && action === "listPage") {
			state.listPage += arg === "next" ? 1 : -1;
		} else if (i.isButton() && action === "toggle") {
			const key = arg as ToggleKey;
			if (TOGGLE_KEYS.includes(key)) warning = toggle(guild, key, ul);
			// A filter just enabled with an empty list: go fill it
			const list = FILTER_LISTS[key];
			if (list && getConfig(guild.id)[key] && followCount(guild.id, list.kind) === 0) {
				state.page = "lists";
				state.list = list;
				state.listPage = 0;
				state.roleId = undefined;
				warning = ul("panel.lists.fillNow", { mode: filterName(ul, key) });
			}
		}
		await i.update({
			allowedMentions: NO_MENTIONS,
			components: renderPanel(guild, ul, state, { warning }),
		});
	};

	collector.on("end", async () => {
		await message
			.edit({
				allowedMentions: NO_MENTIONS,
				components: renderPanel(guild, ul, state, { closed: true }),
			})
			.catch(() => undefined);
	});
}
