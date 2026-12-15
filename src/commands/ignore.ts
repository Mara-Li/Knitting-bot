/** biome-ignore-all lint/style/useNamingConvention: Discord API doesn't respect spec */
import * as Djs from "discord.js";
import db from "../database";
import { cmdLn, getUl, t } from "../i18n";
import { type TChannel, TIMEOUT, type Translation } from "../interfaces";
import {
	channelSelectorsForType,
	createRoleSelectModal,
	extractAndValidateRoleOption,
	processRoleTypeChanges,
	removeRoleIn,
	roleInSelectorsForType,
} from "../menus";
import { commandMention } from "../utils";
import "../discord_ext.js";
import { openPanel } from "../menus/panel";
import "uniformize";

export default {
	data: new Djs.SlashCommandBuilder()
		.setName("ignore")
		.setContexts(Djs.InteractionContextType.Guild)
		.setIntegrationTypes(Djs.ApplicationIntegrationType.GuildInstall)
		.setDescriptions("ignore.description")
		.setDefaultMemberPermissions(Djs.PermissionFlagsBits.ManageThreads)
		.addSubcommand((subcommand) =>
			subcommand
				.setNames("common.channel")
				.setDescriptions("ignore.thread.description")
				.addStringOption((option) =>
					option
						.setName("type")
						.setDescriptions("select.type")
						.setChoices(
							{
								name: t("common.channel"),
								name_localizations: cmdLn("common.channel"),
								value: "channel",
							},
							{
								name: t("common.thread"),
								name_localizations: cmdLn("common.thread"),
								value: "thread",
							},
							{
								name: t("common.category"),
								name_localizations: cmdLn("common.category"),
								value: "category",
							},
							{
								name: t("common.forum"),
								name_localizations: cmdLn("common.forum"),
								value: "forum",
							}
						)
						.setRequired(true)
				)
		)
		.addSubcommand((subcommand) =>
			subcommand.setNames("common.role").setDescriptions("ignore.role.description")
		)
		.addSubcommand((subcommand) =>
			subcommand
				.setNames("common.roleIn")
				.setDescriptions("ignore.roleIn.description")
				.addRoleOption((option) =>
					option
						.setNames("common.role")
						.setDescription("ignore.role.option")
						.setRequired(true)
				)
				.addStringOption((option) =>
					option
						.setName("type")
						.setDescriptions("select.type")
						.setChoices(
							{
								name: t("common.channel"),
								name_localizations: cmdLn("common.channel"),
								value: "channel",
							},
							{
								name: t("common.thread"),
								name_localizations: cmdLn("common.thread"),
								value: "thread",
							},
							{
								name: t("common.category"),
								name_localizations: cmdLn("common.category"),
								value: "category",
							},
							{
								name: t("common.forum"),
								name_localizations: cmdLn("common.forum"),
								value: "forum",
							},
							{
								name: t("common.delete"),
								name_localizations: cmdLn("common.delete"),
								value: "delete",
							}
						)
						.setRequired(true)
				)
		)
		.addSubcommand((subcommand) =>
			subcommand.setNames("common.list").setDescriptions("ignore.list.description")
		),
	async execute(interaction: Djs.ChatInputCommandInteraction) {
		if (!interaction.guild) return;
		const guild = interaction.guild.id;
		const options = interaction.options as Djs.CommandInteractionOptionResolver;
		const commands = options.getSubcommand();
		const ul = getUl(interaction);

		switch (commands) {
			case t("common.channel").toLowerCase(): {
				if (db.settings.get(guild, "configuration.followOnlyChannel")) {
					await interaction.reply({
						content: ul("ignore.error.followChannel", {
							cmd: commandMention(interaction.client, "follow", "channel"),
							mode: commandMention(interaction.client, "config", "mode"),
						}),
					});
					return;
				}
				const channelType = options.getString("type", true) as TChannel;
				await channelSelectorsForType({ channelType, interaction, mode: "ignore", ul });
				break;
			}
			case t("common.role"):
				if (db.settings.get(guild, "configuration.followOnlyRole")) {
					await interaction.reply({
						content: ul("ignore.error.followRole", {
							cmd: commandMention(interaction.client, "follow", "role"),
							mode: commandMention(interaction.client, "config", "mode"),
						}),
					});
					return;
				}
				await ignoreThisRole(interaction, ul);
				break;
			case t("common.roleIn"): {
				if (db.settings.get(guild, "configuration.followOnlyRoleIn")) {
					await interaction.reply({
						content: ul("ignore.error.followRoleIn", {
							cmd: commandMention(interaction.client, "follow", "specific"),
							mode: commandMention(interaction.client, "config", "mode"),
						}),
					});
					return;
				}
				const opt = options.getString("type", true);
				if (opt === "delete") {
					await removeRoleIn(options, guild, "ignore", interaction, ul);
					return;
				}
				const roleId = extractAndValidateRoleOption(options);
				if (!roleId) {
					await interaction.reply({
						content: ul("ignore.role.error", { role: "Unknown" }),
						flags: Djs.MessageFlags.Ephemeral,
					});
					return;
				}
				const channelType = opt as TChannel;
				await roleInSelectorsForType(interaction, ul, channelType, "ignore", roleId);
				break;
			}
			case t("common.list"):
				await openPanel(interaction, "lists");
				break;
			default:
				await openPanel(interaction, "lists");
				break;
		}
	},
};

/**
 * Ignore-unignore a role via modal
 */
async function ignoreThisRole(
	interaction: Djs.ChatInputCommandInteraction,
	ul: Translation
) {
	if (!interaction.guild) return;

	const guildID = interaction.guild.id;
	const ignoredRoleIds = db.settings.get(guildID, "ignore.role") ?? [];
	// Resolve ID in Role object from the cache
	const ignoredRoles = ignoredRoleIds
		.map((id) => interaction.guild!.roles.cache.get(id))
		.filter((r): r is Djs.Role => r !== undefined);
	const modal = createRoleSelectModal("ignore", ul, ignoredRoles);

	const collectorFilter = (i: Djs.ModalSubmitInteraction) => {
		return i.user.id === interaction.user.id;
	};

	try {
		await interaction.showModal(modal);

		const selection = await interaction.awaitModalSubmit({
			filter: collectorFilter,
			time: TIMEOUT,
		});

		const newRoles = selection.fields.getSelectedRoles("select_roles", false);
		const messages: string[] = [];

		processRoleTypeChanges(
			guildID,
			"ignore",
			ignoredRoles,
			Array.from((newRoles ?? new Map()).values()) as Djs.Role[],
			ul,
			messages
		);

		const finalMessage =
			messages.length > 0
				? `- ${messages.join("\n- ")}`
				: ul("follow.thread.noSelection");

		await selection.reply({
			content: finalMessage,
			flags: Djs.MessageFlags.Ephemeral,
		});
	} catch (e) {
		console.warn(e);
		try {
			await interaction.reply({
				content: ul("error.failedReply"),
				flags: Djs.MessageFlags.Ephemeral,
			});
		} catch {
			// Interaction already acknowledged, ignore
		}
		return;
	}
}
