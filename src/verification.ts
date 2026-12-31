import type { APIInteraction } from 'discord-api-types/v10';

/**
 * Who may use a command or interaction. Each bot builds its own rule, usually from IDs in its `env`.
 * An ID that is `undefined` never matches anyone, so a missing environment variable denies access instead of granting it.
 * @export
 * @interface AccessRule
 * @property {(string | undefined)[]} [userIds]
 * @property {(string | undefined)[]} [guildIds]
 * @property {(string | undefined)[]} [roleIds]
 */
export interface AccessRule {
	/** These users pass anywhere, including DMs. Not a filter on the other fields. */
	userIds?: (string | undefined)[];
	/** Everyone else must be in one of these guilds... */
	guildIds?: (string | undefined)[];
	/** ...and hold at least one of these roles. */
	roleIds?: (string | undefined)[];
}

/**
 * Checks if the user behind an interaction is allowed by a rule. A user is allowed if they are listed in `userIds`,
 * or if they hold one of `roleIds` inside one of `guildIds`. Anything else is denied, including an empty rule.
 * @export
 * @param {APIInteraction} interaction The interaction to check.
 * @param {AccessRule} rule The users, guilds and roles to allow.
 * @returns {boolean} True if the user is allowed, false otherwise.
 */
export function isAllowed(interaction: APIInteraction, rule: AccessRule): boolean {
	const user = interaction.member?.user ?? interaction.user;

	// Enough on its own: a match lets you in.
	if (user?.id && rule.userIds?.includes(user.id)) {
		return true;
	}

	// Required: a non-match keeps you out. A match falls through to the role check.
	if (!interaction.guild_id || !rule.guildIds?.includes(interaction.guild_id)) {
		return false;
	}

	// Last requirement, so its result is the answer.
	return rule.roleIds?.some((roleId) => !!roleId && interaction.member?.roles.includes(roleId)) ?? false;
}
