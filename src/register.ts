import { createInterface } from 'node:readline/promises';
import type { Command } from './types';
import type { RESTPostAPIApplicationCommandsJSONBody } from 'discord-api-types/v10';

/**
 * The registration targets the script accepts as its command-line argument.
 * @type {readonly string[]}
 */
const SCOPES = ['guild', 'global', 'clear-guild', 'clear-global'] as const;
/**
 * One of the values in `SCOPES`.
 * @typedef {string} Scope
 */
type Scope = (typeof SCOPES)[number];

/**
 * The answers that count as "yes" to a confirmation prompt. Compared in lower case.
 * @type {string[]}
 */
const YES = ['y', 'yes'];

/**
 * The parts of a command that registration needs. Handlers are left out because registration never calls them, which is
 * what lets a bot pass in commands typed for its own `Env`.
 * @typedef {Pick<Command, 'definition' | 'developerOnly'>} RegisterableCommand
 */
type RegisterableCommand = Pick<Command, 'definition' | 'developerOnly'>;

/**
 * What a scope handler needs to build its request.
 * @interface ScopeContext
 * @property {string} appId The Discord application to register commands for.
 * @property {string | undefined} guildId The test guild. Only the guild scopes need it.
 * @property {RegisterableCommand[]} commands The bot's commands.
 */
interface ScopeContext {
	appId: string;
	guildId: string | undefined;
	commands: RegisterableCommand[];
}

/**
 * The request to send to Discord for a scope, and what to tell the user about it.
 * @interface Registration
 * @property {string} url The Discord endpoint to send the commands to.
 * @property {RESTPostAPIApplicationCommandsJSONBody[]} payload The full list of commands. It replaces whatever is registered, so `[]` removes them all.
 * @property {string} summary The message to print on success.
 * @property {string} [confirm] The question to ask first. Set it on any scope that removes commands.
 */
interface Registration {
	url: string;
	payload: RESTPostAPIApplicationCommandsJSONBody[];
	summary: string;
	confirm?: string;
}

/**
 * Checks that the scope argument is valid. There is no default, so a missing scope never picks a target by accident.
 * @param {string | undefined} raw The scope argument from the command line.
 * @returns {Scope} The scope.
 * @throws {Error} If the scope is missing or not one of `SCOPES`.
 */
const parseScope = (raw: string | undefined): Scope => {
	if (!SCOPES.includes(raw as Scope)) {
		const problem = raw === undefined ? 'No scope given' : `Invalid scope: ${raw}`;
		throw new Error(`${problem}. Must be one of: ${SCOPES.join(', ')}`);
	}
	return raw as Scope;
};

/**
 * Builds the endpoint for the test guild's commands.
 * @param {ScopeContext} ctx The scope context.
 * @returns {string} The endpoint URL.
 * @throws {Error} If there is no guild ID. It never falls back to global.
 */
const guildUrl = ({ appId, guildId }: ScopeContext): string => {
	if (!guildId) {
		throw new Error('DISCORD_TEST_GUILD_ID must be set in the env file for guild registration & clearing commands');
	}
	return `https://discord.com/api/v10/applications/${appId}/guilds/${guildId}/commands`;
};

/**
 * Gets the definitions to send to Discord.
 * @param {RegisterableCommand[]} commands The commands to read.
 * @returns {RESTPostAPIApplicationCommandsJSONBody[]} Their definitions, in the same order.
 */
const definitionsOf = (commands: RegisterableCommand[]): RESTPostAPIApplicationCommandsJSONBody[] => commands.map((c) => c.definition);

/**
 * Asks a yes or no question in the terminal. Anything other than yes counts as no.
 * @param {string} question The question to ask.
 * @returns {Promise<boolean>} True if the user answered yes.
 * @throws {Error} If there is no terminal to ask in.
 */
const confirmed = async (question: string): Promise<boolean> => {
	if (!process.stdin.isTTY) {
		throw new Error('Refusing to run without confirmation: no TTY to prompt on. Pass --yes to confirm non-interactively.');
	}
	const rl = createInterface({ input: process.stdin, output: process.stdout });
	const answer = await rl.question(`${question} [y/N] `);
	rl.close();
	return YES.includes(answer.trim().toLowerCase());
};

/**
 * Builds the registration for each scope. `global` leaves out `developerOnly` commands.
 * @type {Record<Scope, (ctx: ScopeContext) => Registration>}
 */
const scopeHandlers: Record<Scope, (ctx: ScopeContext) => Registration> = {
	guild: (ctx) => ({
		url: guildUrl(ctx),
		payload: definitionsOf(ctx.commands),
		summary: `Registered ${ctx.commands.length} command(s) to guild ${ctx.guildId}`,
	}),
	global: (ctx) => {
		const shipped = ctx.commands.filter((c) => !c.developerOnly);
		const held = ctx.commands.length - shipped.length;
		const heldNote = held > 0 ? `, skipping ${held} developer-only` : '';
		return {
			url: `https://discord.com/api/v10/applications/${ctx.appId}/commands`,
			payload: definitionsOf(shipped),
			summary: `Registered ${shipped.length} command(s) globally${heldNote} (propagation can take up to an hour)`,
		};
	},
	'clear-guild': (ctx) => ({
		url: guildUrl(ctx),
		payload: [],
		summary: `Cleared all guild commands from guild ${ctx.guildId}`,
		confirm: 'Clear ALL guild commands for this application?',
	}),
	'clear-global': (ctx) => ({
		url: `https://discord.com/api/v10/applications/${ctx.appId}/commands`,
		payload: [],
		summary: 'Cleared all global commands (propagation can take up to an hour)',
		confirm: 'Clear ALL global commands for this application?',
	}),
};

/**
 * Reads the scope and credentials, asks for confirmation if the scope needs it, and sends the commands to Discord.
 * @param {RegisterableCommand[]} commands The bot's commands.
 * @returns {Promise<void>} Resolves when Discord accepts the commands, or when the user declines.
 * @throws {Error} If the scope or an environment variable is missing, or Discord rejects the request.
 */
async function main(commands: RegisterableCommand[]): Promise<void> {
	const args = process.argv.slice(2);
	const scope = parseScope(args.find((a) => !a.startsWith('-')));
	const assumeYes = args.includes('--yes') || args.includes('-y');

	const appId = process.env.DISCORD_APPLICATION_ID;
	const token = process.env.DISCORD_TOKEN;
	const guildId = process.env.DISCORD_TEST_GUILD_ID;

	if (!appId || !token) {
		throw new Error('DISCORD_APPLICATION_ID and DISCORD_TOKEN must be set in the env file');
	}

	const { url, payload, summary, confirm } = scopeHandlers[scope]({ appId, guildId, commands });

	// The env file decides which Discord app this targets; name it so a wrong file is visible before anything changes.
	console.log(`Target application: ${appId}`);

	if (confirm && !assumeYes && !(await confirmed(confirm))) {
		console.log('Aborted.');
		return;
	}

	const res = await fetch(url, {
		method: 'PUT',
		headers: {
			Authorization: `Bot ${token}`,
			'Content-Type': 'application/json',
		},
		body: JSON.stringify(payload),
	});
	if (!res.ok) {
		throw new Error(`Failed to register commands: ${res.status} ${await res.text()}`);
	}
	console.log(summary);
}

/**
 * Registers a bot's commands with Discord. Call it from a Node script, not from the Worker.
 * The scope comes from the command line: `guild`, `global`, `clear-guild` or `clear-global`. Pass `--yes` or `-y` to skip
 * the confirmation prompt. It reads `DISCORD_APPLICATION_ID`, `DISCORD_TOKEN` and, for the guild scopes, `DISCORD_TEST_GUILD_ID`
 * from the environment. If anything fails, it logs the error and exits the process with code 1.
 * @export
 * @param {RegisterableCommand[]} commands The bot's commands.
 * @returns {void}
 */
export function runRegister(commands: RegisterableCommand[]): void {
	main(commands).catch((err) => {
		console.error(err);
		process.exit(1);
	});
}
