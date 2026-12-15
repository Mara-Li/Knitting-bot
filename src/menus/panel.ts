import * as Djs from "discord.js";
import db from "../database";
import { getUl } from "../i18n";
import { type Configuration, TIMEOUT, type Translation } from "../interfaces";
import { commandMention } from "../utils";
import { describeBehavior } from "../utils/behavior";

export type PanelPage = "modes" | "auto";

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
	const intro =
		page === "modes"
			? ul("panel.modes.intro", { ignore: commandMention(guild.client, "ignore") })
			: ul("panel.auto.intro");

	const container = new Djs.ContainerBuilder()
		.setAccentColor(0x53dcaa)
		.addTextDisplayComponents(
			new Djs.TextDisplayBuilder().setContent(
				`## ${ul("panel.title")} · ${ul(`panel.page.${page}`)}\n${intro}`
			)
		)
		.addSeparatorComponents(separator())
		.addSectionComponents(
			...(page === "modes"
				? modesSections(guild, ul, closed)
				: autoSections(guild, ul, closed))
		);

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

	const pages: PanelPage[] = ["modes", "auto"];
	const navigation =
		new Djs.ActionRowBuilder<Djs.StringSelectMenuBuilder>().addComponents(
			new Djs.StringSelectMenuBuilder()
				.setCustomId(`${PREFIX}:page`)
				.setPlaceholder(ul("panel.page.placeholder"))
				.addOptions(
					pages.map((p) => ({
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
		if (i.isStringSelectMenu() && i.customId === `${PREFIX}:page`) {
			page = i.values[0] as PanelPage;
		} else if (i.isButton()) {
			const key = i.customId.split(":")[2] as ToggleKey;
			if (TOGGLE_KEYS.includes(key)) warning = toggle(guild, key, ul);
		}
		await i.update({ components: renderPanel(guild, ul, page, { warning }) });
	});

	collector.on("end", async () => {
		await interaction
			.editReply({ components: renderPanel(guild, ul, page, { closed: true }) })
			.catch(() => undefined);
	});
}
