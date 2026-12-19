import * as Djs from "discord.js";
import "../discord_ext.js";
import { openPanel } from "../menus/panel";

export default {
	data: new Djs.SlashCommandBuilder()
		.setNames("configuration.main.name")
		.setDescriptions("configuration.main.description")
		.setDefaultMemberPermissions(Djs.PermissionFlagsBits.ManageThreads)
		.setContexts(Djs.InteractionContextType.Guild)
		.setIntegrationTypes(Djs.ApplicationIntegrationType.GuildInstall),
	async execute(interaction: Djs.ChatInputCommandInteraction) {
		await openPanel(interaction);
	},
};
