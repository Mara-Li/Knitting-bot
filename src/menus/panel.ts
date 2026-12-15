import * as Djs from "discord.js";
import db from "../database";
import { getUl } from "../i18n";
import {
	type CommandMode,
	type Configuration,
	TIMEOUT,
	type Translation,
	type TranslationKey,
} from "../interfaces";
import { commandMention } from "../utils";
import { describeBehavior } from "../utils/behavior";

export type PanelPage = "modes" | "auto" | "lists" | "general";

const PAGES: PanelPage[] = ["modes", "lists", "auto", "general"];
const PAGE_EMOJI: Record<PanelPage, string> = {
	auto: "⚡",
	general: "⚙️",
	lists: "📋",
	modes: "🎯",
};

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
const MAX_LINES = 15;

type ListKind = "roles" | "channels" | "roleIn";
type ListRef = { mode: CommandMode; kind: ListKind };
const LISTS: ListRef[] = [
	{ kind: "roles", mode: "follow" },
	{ kind: "channels", mode: "follow" },
	{ kind: "roleIn", mode: "follow" },
	{ kind: "roles", mode: "ignore" },
	{ kind: "channels", mode: "ignore" },
	{ kind: "roleIn", mode: "ignore" },
];

export type PanelState = {
	page: PanelPage;
	list: ListRef;
	listPage: number;
	roleId?: string;
	showInactive?: boolean;
};

const CHANNEL_TYPES = [
	Djs.ChannelType.GuildCategory,
	Djs.ChannelType.GuildText,
	Djs.ChannelType.GuildForum,
	Djs.ChannelType.PublicThread,
	Djs.ChannelType.PrivateThread,
];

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

const FILTER_LISTS: Partial<Record<ToggleKey, ListRef>> = {
	followOnlyChannel: { kind: "channels", mode: "follow" },
	followOnlyRole: { kind: "roles", mode: "follow" },
	followOnlyRoleIn: { kind: "roleIn", mode: "follow" },
};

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
	return !config.followOnlyRoleIn && follow === config.followOnlyRole;
}

/**
 * Ids of the list being edited. `hidden` are ids the selects can't show
 * (archived threads, deleted items): they are kept untouched on save.
 */
function readList(guild: Djs.Guild, list: ListRef, roleId?: string) {
	let all: string[] = [];
	if (list.kind === "roles") all = db.settings.get(guild.id, `${list.mode}.role`) ?? [];
	else if (list.kind === "channels")
		all = CHANNEL_KEYS.flatMap((key) => db.getMaps(list.mode, key, guild.id));
	else if (roleId)
		all =
			(db.settings.get(guild.id, `${list.mode}.onlyRoleIn`) ?? []).find(
				(r) => r.roleId === roleId
			)?.channelIds ?? [];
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
	return ul(`panel.lists.moved.${from}`, { items: items.join(", ") });
}

/**
 * Replace the current page of the edited list by the selection (or append it) and save it.
 * Items also present in the opposite list are removed from it.
 */
function saveSelection(
	guild: Djs.Guild,
	state: PanelState,
	selected: string[],
	types: Map<string, Djs.ChannelType>,
	ul: Translation,
	append = false
) {
	const { list, roleId } = state;
	const { visible, hidden } = readList(guild, list, roleId);
	const pages = paginate(visible);
	const merged = (
		append
			? [...visible, ...selected]
			: [
					...pages.slice(0, state.listPage).flat(),
					...selected,
					...pages.slice(state.listPage + 1).flat(),
				]
	).filter((id) => id !== guild.id);
	const ids = [...new Set(merged)];
	const other = opposite(list.mode);

	if (list.kind === "roles") {
		const otherIds = db.settings.get(guild.id, `${other}.role`) ?? [];
		const moved = otherIds.filter((id) => ids.includes(id));
		if (moved.length > 0)
			db.settings.set(
				guild.id,
				otherIds.filter((id) => !moved.includes(id)),
				`${other}.role`
			);
		db.settings.set(guild.id, [...ids, ...hidden], `${list.mode}.role`);
		return movedWarning(ul, other, moved.map(Djs.roleMention));
	}

	if (list.kind === "channels") {
		const lists: Record<ChannelKey, string[]> = {
			category: [],
			channel: [],
			forum: [],
			thread: [],
		};
		for (const id of ids) {
			const key = channelKey(types.get(id) ?? guild.channels.cache.get(id)?.type);
			if (key) lists[key].push(id);
		}
		for (const key of CHANNEL_KEYS)
			for (const id of db.getMaps(list.mode, key, guild.id))
				if (hidden.includes(id)) lists[key].push(id);

		const moved: string[] = [];
		for (const key of CHANNEL_KEYS) {
			const otherIds = db.getMaps(other, key, guild.id);
			const conflicts = otherIds.filter((id) => ids.includes(id));
			if (conflicts.length === 0) continue;
			moved.push(...conflicts);
			db.setTrackedItem(
				other,
				key,
				guild.id,
				otherIds.filter((id) => !conflicts.includes(id))
			);
		}
		for (const key of CHANNEL_KEYS)
			db.setTrackedItem(list.mode, key, guild.id, lists[key]);
		return movedWarning(ul, other, moved.map(Djs.channelMention));
	}

	if (!roleId) return;
	const saveRoleIn = (mode: CommandMode, channelIds: string[]) => {
		const entries = (db.settings.get(guild.id, `${mode}.onlyRoleIn`) ?? []).filter(
			(r) => r.roleId !== roleId
		);
		if (channelIds.length > 0) entries.push({ channelIds, roleId });
		db.settings.set(guild.id, entries, `${mode}.onlyRoleIn`);
	};
	const otherChannels =
		(db.settings.get(guild.id, `${other}.onlyRoleIn`) ?? []).find(
			(r) => r.roleId === roleId
		)?.channelIds ?? [];
	const moved = otherChannels.filter((id) => ids.includes(id));
	if (moved.length > 0)
		saveRoleIn(
			other,
			otherChannels.filter((id) => !moved.includes(id))
		);
	saveRoleIn(list.mode, [...ids, ...hidden]);
	return movedWarning(ul, other, moved.map(Djs.channelMention));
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
				.setCustomId(`${PREFIX}:list`)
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
					.setCustomId(`${PREFIX}:roleInRole`)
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
	const itemsId = `${PREFIX}:items:${listKey(list)}:${page}`;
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
				.setCustomId(`${PREFIX}:listPage:prev`)
				.setStyle(Djs.ButtonStyle.Secondary)
				.setLabel("◀")
				.setDisabled(closed || page === 0),
			new Djs.ButtonBuilder()
				.setCustomId(`${PREFIX}:listPage:current`)
				.setStyle(Djs.ButtonStyle.Secondary)
				.setLabel(ul("panel.lists.page", { page: page + 1, total: pages.length }))
				.setDisabled(true),
			new Djs.ButtonBuilder()
				.setCustomId(`${PREFIX}:listPage:next`)
				.setStyle(Djs.ButtonStyle.Secondary)
				.setLabel("▶")
				.setDisabled(closed || page === pages.length - 1)
		);
	buttons.addComponents(
		new Djs.ButtonBuilder()
			.setCustomId(`${PREFIX}:bulk`)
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

const LOG_CHANNEL_TYPES = [
	Djs.ChannelType.GuildText,
	Djs.ChannelType.GuildAnnouncement,
	Djs.ChannelType.AnnouncementThread,
	Djs.ChannelType.PublicThread,
	Djs.ChannelType.PrivateThread,
];
const LANGUAGES = [
	{ label: "Français", value: Djs.Locale.French },
	{ label: "English", value: Djs.Locale.EnglishUS },
];
const DEFAULT_MESSAGE = "_ _";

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
				.setCustomId(`${PREFIX}:log`)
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
				.setCustomId(`${PREFIX}:language`)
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

	const message = config.messageToSend || DEFAULT_MESSAGE;
	container.addSectionComponents(
		section(
			ul("panel.general.pin.title"),
			ul("panel.general.pin.desc"),
			new Djs.ButtonBuilder()
				.setCustomId(`${PREFIX}:pin`)
				.setStyle(config.pin ? Djs.ButtonStyle.Success : Djs.ButtonStyle.Secondary)
				.setLabel(config.pin ? ul("common.enabled") : ul("common.disabled"))
				.setDisabled(closed)
		),
		section(
			ul("panel.general.message.title"),
			`${ul("panel.general.message.desc")}\n>>> ${Djs.escapeMarkdown(message)}`,
			new Djs.ButtonBuilder()
				.setCustomId(`${PREFIX}:message`)
				.setStyle(Djs.ButtonStyle.Primary)
				.setLabel(ul("panel.general.message.edit"))
				.setDisabled(closed)
		)
	);
}

const BULK_FIELDS = 5;

function bulkModal(list: ListRef, ul: Translation) {
	const modal = new Djs.ModalBuilder()
		.setCustomId(`${PREFIX}:bulkModal`)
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

function messageModal(guild: Djs.Guild, ul: Translation) {
	const current = getConfig(guild.id).messageToSend;
	const input = new Djs.TextInputBuilder()
		.setCustomId("message")
		.setStyle(Djs.TextInputStyle.Paragraph)
		.setRequired(false)
		.setMaxLength(2000)
		.setPlaceholder(DEFAULT_MESSAGE);
	if (current && current !== DEFAULT_MESSAGE) input.setValue(current);
	return new Djs.ModalBuilder()
		.setCustomId(`${PREFIX}:messageModal`)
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
				.setCustomId(`${PREFIX}:page`)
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
		filter: (i) => i.user.id === interaction.user.id && i.customId.startsWith(PREFIX),
		idle: TIMEOUT,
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
		const [, action, arg, kind, listPage] = i.customId.split(":");
		if (i.isButton() && action === "message") {
			await i.showModal(messageModal(guild, ul));
			const submit = await i
				.awaitModalSubmit({
					filter: (m) =>
						m.customId === `${PREFIX}:messageModal` && m.user.id === interaction.user.id,
					time: TIMEOUT,
				})
				.catch(() => undefined);
			if (!submit?.isFromMessage()) return;
			const message = submit.fields.getTextInputValue("message").trim();
			db.settings.set(
				guild.id,
				message || DEFAULT_MESSAGE,
				"configuration.messageToSend"
			);
			await submit.update({
				allowedMentions: NO_MENTIONS,
				components: renderPanel(guild, ul, state),
			});
			return;
		}
		if (i.isButton() && action === "bulk") {
			const { list, roleId } = state;
			await i.showModal(bulkModal(list, ul));
			const submit = await i
				.awaitModalSubmit({
					filter: (m) =>
						m.customId === `${PREFIX}:bulkModal` && m.user.id === interaction.user.id,
					time: TIMEOUT,
				})
				.catch(() => undefined);
			if (!submit?.isFromMessage()) return;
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
			let notes: (string | undefined)[] = [];
			if (listKey(list) === listKey(state.list) && roleId === state.roleId) {
				const { visible, hidden } = readList(guild, list, roleId);
				const known = new Set([...visible, ...hidden]);
				const added = new Set(ids.filter((id) => !known.has(id))).size;
				notes = [
					ul("panel.lists.bulk.added", { count: added }),
					saveSelection(guild, state, ids, types, ul, true),
				];
			}
			await submit.update({
				allowedMentions: NO_MENTIONS,
				components: renderPanel(guild, ul, state, {
					warning: notes.filter(Boolean).join("\n") || undefined,
				}),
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
		} else if (
			(i.isRoleSelectMenu() || i.isChannelSelectMenu()) &&
			action === "items" &&
			`${arg}:${kind}` === listKey(state.list) &&
			Number(listPage) === state.listPage
		) {
			const types = new Map<string, Djs.ChannelType>();
			if (i.isChannelSelectMenu())
				for (const channel of i.channels.values()) types.set(channel.id, channel.type);
			warning = saveSelection(guild, state, i.values, types, ul);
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
		await interaction
			.editReply({
				allowedMentions: NO_MENTIONS,
				components: renderPanel(guild, ul, state, { closed: true }),
			})
			.catch(() => undefined);
	});
}
