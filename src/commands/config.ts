/**
 * Server configuration. Modes and automatic updates are edited in the panel (menus/panel.ts).
 */
import * as Djs from "discord.js";
import db from "../database";
import { getUl, ln, t } from "../i18n";
import type { Translation } from "../interfaces";

import "../discord_ext.js";
import dedent from "dedent";
import { openPanel } from "../menus/panel";
import { describeBehavior } from "../utils/behavior";

export default {
	data: new Djs.SlashCommandBuilder()
		.setNames("configuration.main.name")
		.setDescriptions("configuration.main.description")
		.setDefaultMemberPermissions(Djs.PermissionFlagsBits.ManageThreads)
		.setContexts(Djs.InteractionContextType.Guild)
		.setIntegrationTypes(Djs.ApplicationIntegrationType.GuildInstall)
		.addSubcommand((subcommand) =>
			subcommand
				.setNames("configuration.menu.log.channel.title")
				.setDescriptions("configuration.menu.log.desc")
				.addChannelOption((option) =>
					option
						.setNames("common.channel")
						.setDescriptions("configuration.menu.log.channel.desc")
						.addChannelTypes(
							Djs.ChannelType.GuildText,
							Djs.ChannelType.AnnouncementThread,
							Djs.ChannelType.PublicThread,
							Djs.ChannelType.PrivateThread,
							Djs.ChannelType.GuildAnnouncement
						)
				)
		)
		.addSubcommand((subcommand) =>
			subcommand
				.setNames("configuration.menu.mode.title")
				.setDescriptions("configuration.menu.mode.desc")
		)
		.addSubcommand((subcommand) =>
			subcommand
				.setName("locale")
				.setNameLocalizations({
					fr: "langue",
				})
				.setDescriptions("configuration.language.desc")
				.addStringOption((option) =>
					option
						.setName("locale")
						.setNameLocalizations({
							fr: "langue",
						})
						.setDescriptions("configuration.language.options")
						.setRequired(true)
						.addChoices(
							{
								name: "Français",
								value: "fr",
							},
							{
								name: "English",
								value: "en",
							}
						)
				)
		)
		.addSubcommand((subcommand) =>
			subcommand
				.setNames("configuration.menu.autoUpdate.cmd")
				.setDescriptions("configuration.menu.autoUpdate.desc")
		)
		.addSubcommand((sub) =>
			sub
				.setNames("configuration.pin.name")
				.setDescriptions("configuration.pin.description")
				.addBooleanOption((toggle) =>
					toggle
						.setNames("configuration.pin.option.name")
						.setDescriptions("configuration.pin.option.description")
				)
		)
		.addSubcommand((sub) =>
			sub
				.setNames("configuration.message.name")
				.setDescriptions("configuration.message.description")
				.addStringOption((input) =>
					input
						.setNames("configuration.message.option.name")
						.setDescriptions("configuration.message.option.description")
				)
		)
		.addSubcommand((sub) =>
			sub
				.setNames("configuration.display.title")
				.setDescriptions("configuration.display.description")
		),
	async execute(interaction: Djs.ChatInputCommandInteraction) {
		if (!interaction.guild) return;
		const options = interaction.options as Djs.CommandInteractionOptionResolver;
		const ul = getUl(interaction);
		const commands = options.getSubcommand();
		if (commands === t("configuration.display.title")) {
			await displayConfig(interaction);
			return;
		}
		if (t("configuration.menu.log.channel.title") === commands) {
			await handleLogChannelConfig(interaction, options, ul);
			return;
		}

		if (commands === t("configuration.pin.name")) {
			await handlePinConfig(interaction, options, ul);
			return;
		}

		if (t("configuration.menu.mode.title").toLowerCase() === commands) {
			await handleModeConfig(interaction);
			return;
		}

		if (t("configuration.menu.autoUpdate.cmd") === commands) {
			await handleAutoUpdateConfig(interaction);
			return;
		}

		if (commands === "locale") {
			await handleLocaleConfig(interaction, options);
			return;
		}

		if (commands === t("configuration.message.name")) {
			await handleMessageConfig(interaction, options, ul);
			return;
		}
	},
};

async function handleMessageConfig(
	interaction: Djs.ChatInputCommandInteraction,
	options: Djs.CommandInteractionOptionResolver,
	ul: Translation
) {
	if (!interaction.guild) return;

	const messageToSend = options.getString(
		t("configuration.message.option.name").toLowerCase()
	);

	if (!messageToSend) {
		db.settings.set(interaction.guild.id, "_ _", "configuration.messageToSend");
		await interaction.reply({
			content: ul("configuration.message.response.default"),
		});
		return;
	}
	if (messageToSend?.trim().length === 0) {
		await interaction.reply({
			content: ul("configuration.message.response.error"),
		});
		return;
	}
	db.settings.set(interaction.guild.id, messageToSend, "configuration.messageToSend");
	await interaction.reply({
		content: ul("configuration.message.response.custom", {
			message: messageToSend,
		}),
	});
}

/**
 * Handle log channel configuration
 */
async function handleLogChannelConfig(
	interaction: Djs.ChatInputCommandInteraction,
	options: Djs.CommandInteractionOptionResolver,
	ul: Translation
) {
	if (!interaction.guild) return;

	const channel = options.getChannel(t("common.channel").toLowerCase());
	if (channel) {
		if (
			channel.type !== Djs.ChannelType.GuildText &&
			channel.type !== Djs.ChannelType.GuildAnnouncement &&
			channel.type !== Djs.ChannelType.AnnouncementThread &&
			channel.type !== Djs.ChannelType.PublicThread &&
			channel.type !== Djs.ChannelType.PrivateThread
		) {
			await interaction.reply({
				content: ul("configuration.menu.log.channel.error"),
			});
			return;
		}
		db.settings.set(interaction.guild.id, channel.id, "configuration.log");
		await interaction.reply({
			content: ul("configuration.menu.log.channel.success", {
				channel: Djs.channelMention(channel.id),
			}),
		});
	} else {
		db.settings.set(interaction.guild.id, false, "configuration.log");
		await interaction.reply({
			content: ul("configuration.menu.log.channel.disable"),
		});
	}
}

/**
 * Handle pin configuration
 */
async function handlePinConfig(
	interaction: Djs.ChatInputCommandInteraction,
	options: Djs.CommandInteractionOptionResolver,
	ul: Translation
) {
	if (!interaction.guild) return;

	const toggle = options.getBoolean(t("configuration.pin.option.name"));
	db.settings.set(interaction.guild.id, toggle ?? false, "configuration.pin");

	await interaction.reply({
		content: toggle
			? ul("configuration.pin.response.enabled")
			: ul("configuration.pin.response.disabled"),
	});
}

/**
 * Handle mode configuration
 */
async function handleModeConfig(interaction: Djs.ChatInputCommandInteraction) {
	await openPanel(interaction, "modes");
}

/**
 * Handle auto-update configuration
 */
async function handleAutoUpdateConfig(interaction: Djs.ChatInputCommandInteraction) {
	await openPanel(interaction, "auto");
}

/**
 * Handle locale configuration
 */
async function handleLocaleConfig(
	interaction: Djs.ChatInputCommandInteraction,
	options: Djs.CommandInteractionOptionResolver
) {
	if (!interaction.guild) return;

	const locale = options.getString("locale", true);
	let lang: Djs.Locale = interaction.locale;

	if (locale === "en") {
		db.settings.set(interaction.guild.id, Djs.Locale.EnglishUS, "configuration.language");
		lang = Djs.Locale.EnglishUS;
	} else if (locale === "fr") {
		db.settings.set(interaction.guild.id, Djs.Locale.French, "configuration.language");
		lang = Djs.Locale.French;
	}

	const ul = ln(lang);
	await interaction.reply({
		content: `${ul("configuration.language.validate", {
			lang: lang.toUpperCase(),
		})}`,
	});
}

async function displayConfig(interaction: Djs.ChatInputCommandInteraction) {
	if (!interaction.guild) return;
	const ul = getUl(interaction);
	const data = db.settings.get(interaction.guild.id) ?? db.defaultValues;
	const config = data.configuration;
	const mode = {
		followOnlyChannel: config.followOnlyChannel,
		followOnlyRole: config.followOnlyRole,
		followOnlyRoleIn: config.followOnlyRoleIn,
	};
	const auto = {
		channel: config.onChannelUpdate,
		manualMode: config.manualMode,
		member: config.onMemberUpdate,
		newMember: config.onNewMember,
		thread: config.onThreadCreated,
	};

	const randomHexColor = Math.floor(Math.random() * 0xffffff);
	const s = ul("common.space");

	const autoStr =
		dedent(`- __${ul("configuration.channel.name")}__${s}: \`${auto.channel ? "✓" : "✕"}\`
					- __${ul("configuration.member.name")}__${s}: \`${auto.member ? "✓" : "✕"}\`
					- __${ul("configuration.newMember.display")}__${s}: \`${auto.newMember ? "✓" : "✕"}\`
					- __${ul("configuration.thread.display")}__${s}: \`${auto.thread ? "✓" : "✕"}\``);

	const manualStr = `- __${ul("configuration.disable.name")}__${s}: \`${auto.manualMode ? "✓" : "✕"}\``;

	const autoFinal = auto.manualMode ? manualStr : autoStr;

	const log =
		config.log && typeof config.log === "string" ? Djs.channelMention(config.log) : "`✕`";
	//use component v2
	const components = [
		new Djs.ContainerBuilder()
			.setAccentColor(randomHexColor)
			.addSectionComponents(
				new Djs.SectionBuilder()
					.setThumbnailAccessory(
						new Djs.ThumbnailBuilder().setURL(
							interaction.guild.iconURL() ||
								interaction.client.user.avatarURL() ||
								"https://raw.githubusercontent.com/Mara-Li/Knitting-bot/refs/heads/master/docs/_media/logo.png"
						)
					)
					.addTextDisplayComponents(
						new Djs.TextDisplayBuilder().setContent(
							dedent(`# ${ul("configuration.display.main.title")}
                        - __${ul("configuration.pin.name").toTitle()}__${s}: \`${config.pin ? "✓" : "✕"}\`
                        - __${ul("configuration.message.name").toTitle()}__${s}: \`${config.messageToSend}\`
                        - __${ul("configuration.language.name").toTitle()}__${s}: \`${config.language.toUpperCase()}\`
                        - __${ul("configuration.menu.log.channel.title").toTitle()}__${s}: ${log}
                        `)
						)
					)
			)
			.addSeparatorComponents(
				new Djs.SeparatorBuilder()
					.setSpacing(Djs.SeparatorSpacingSize.Small)
					.setDivider(true)
			)
			.addTextDisplayComponents(
				new Djs.TextDisplayBuilder().setContent(
					`# ${ul("configuration.display.summary")}\n${describeBehavior(interaction.guild, ul)}`
				)
			)
			.addSeparatorComponents(
				new Djs.SeparatorBuilder()
					.setSpacing(Djs.SeparatorSpacingSize.Small)
					.setDivider(true)
			)
			.addTextDisplayComponents(
				new Djs.TextDisplayBuilder().setContent(
					dedent(`# ${ul("configuration.menu.mode.title").toTitle(true)}
                - __${ul("configuration.follow.role.title")}__${s}: \`${mode.followOnlyRole ? "✓" : "✕"}\`
								- __${ul("configuration.follow.thread.title")}__${s}: \`${mode.followOnlyChannel ? "✓" : "✕"}\`
								- __${ul("configuration.roleIn.name")}__${s}: \`${mode.followOnlyRoleIn ? "✓" : "✕"}\``)
				)
			)
			.addSeparatorComponents(
				new Djs.SeparatorBuilder()
					.setSpacing(Djs.SeparatorSpacingSize.Small)
					.setDivider(true)
			)
			.addTextDisplayComponents(
				new Djs.TextDisplayBuilder().setContent(
					dedent(`# ${ul("configuration.menu.autoUpdate.title").toTitle(true)}
					${autoFinal}`)
				)
			),
	];
	await interaction.reply({ components, flags: Djs.MessageFlags.IsComponentsV2 });
}
