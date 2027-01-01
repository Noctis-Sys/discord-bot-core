import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { beforeEach, mock, test } from 'node:test';
import { setImmediate as nextTick } from 'node:timers/promises';
import {
	type APIApplicationCommandAutocompleteResponse,
	type APIInteraction,
	type APIInteractionResponse,
	InteractionResponseType,
	InteractionType,
} from 'discord-api-types/v10';
import { type AccessRule, type Command, type CoreEnv, createBot, errorReply, isAllowed } from '../src/index';

/**
 * A bot environment with a binding the core knows nothing about, as a real bot would have.
 * @interface TestEnv
 * @property {D1Database} DB
 */
interface TestEnv extends CoreEnv {
	DB: D1Database;
}

// Nothing in this file may reach Discord. Both fakes stay in place for the whole run.
const fakeFetch = mock.method(globalThis, 'fetch', async () => new Response('[]'));
const fakeExit = mock.method(process, 'exit', (() => undefined) as unknown as typeof process.exit);
// The core logs the failures these tests cause on purpose, and the register script prints its progress.
const fakeError = mock.method(console, 'error', () => {});
mock.method(console, 'log', () => {});

beforeEach(() => {
	fakeFetch.mock.resetCalls();
	fakeExit.mock.resetCalls();
	fakeError.mock.resetCalls();
});

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const env = {
	DISCORD_PUBLIC_KEY: Buffer.from(publicKey.export({ format: 'jwk' }).x ?? '', 'base64url').toString('hex'),
} as TestEnv;

/**
 * Builds a plain message reply.
 * @param {string} content The message text.
 * @returns {APIInteractionResponse} The reply.
 */
const reply = (content: string): APIInteractionResponse => ({ type: InteractionResponseType.ChannelMessageWithSource, data: { content } });

/**
 * Builds an autocomplete response.
 * @param {string[]} names The suggestions. Each one is both the label and the value.
 * @returns {APIApplicationCommandAutocompleteResponse} The response.
 */
const choices = (...names: string[]): APIApplicationCommandAutocompleteResponse => ({
	type: InteractionResponseType.ApplicationCommandAutocompleteResult,
	data: { choices: names.map((name) => ({ name, value: name })) },
});

const commands: Command<TestEnv>[] = [
	{
		definition: { name: 'hello', description: 'Replies' },
		handler: async () => reply('Hello'),
		componentHandler: async (interaction) => reply(`component ${interaction.data.custom_id}`),
		modalHandler: async (interaction) => reply(`modal ${interaction.data.custom_id}`),
		autocomplete: async (interaction) => choices(`suggestion for ${interaction.data.name}`),
	},
	{
		definition: { name: 'broken', description: 'Always throws' },
		developerOnly: true,
		handler: async () => {
			throw new Error('secret detail');
		},
		componentHandler: async () => reply('wrong command'),
		modalHandler: async () => reply('wrong command'),
		autocomplete: async () => {
			throw new Error('secret detail');
		},
	},
	{
		definition: { name: 'plain', description: 'Has no autocomplete' },
		handler: async () => reply('Plain'),
	},
];

const bot = createBot<TestEnv>({ commands, routes: { '/health': () => new Response('OK') } });

/**
 * Sends a request to the test bot.
 * @param {string} path The URL path.
 * @param {RequestInit} [init] The request options.
 * @returns {Promise<Response>} The bot's response.
 */
const send = async (path: string, init?: RequestInit): Promise<Response> => {
	assert.ok(bot.fetch);
	const request = new Request(`https://bot.example${path}`, init) as Parameters<typeof bot.fetch>[0];
	return bot.fetch(request, env, {} as ExecutionContext);
};

/**
 * Signs a body the way Discord does and posts it to the test bot.
 * @param {unknown} interaction The interaction to sign.
 * @param {string} [sentBody] The body to send, if it should differ from the signed one.
 * @returns {Promise<Response>} The bot's response.
 */
const post = (interaction: unknown, sentBody?: string): Promise<Response> => {
	const body = JSON.stringify(interaction);
	const timestamp = '1700000000';
	return send('/', {
		method: 'POST',
		headers: {
			'x-signature-ed25519': sign(null, Buffer.from(timestamp + body), privateKey).toString('hex'),
			'x-signature-timestamp': timestamp,
		},
		body: sentBody ?? body,
	});
};

/**
 * Checks that a response is a 200 with the given JSON body.
 * @param {Response} response The response to check.
 * @param {unknown} expected The expected body.
 * @returns {Promise<void>} Resolves if the response matches.
 */
const assertJson = async (response: Response, expected: unknown): Promise<void> => {
	assert.equal(response.status, 200);
	assert.deepEqual(await response.json(), expected);
};

test('a signed Discord ping gets a pong', async () => {
	await assertJson(await post({ type: InteractionType.Ping }), { type: 1 });
});

test('a missing signature returns 401', async () => {
	const response = await send('/', { method: 'POST', body: JSON.stringify({ type: InteractionType.Ping }) });
	assert.equal(response.status, 401);
});

test('a body changed after signing returns 401', async () => {
	// Still valid JSON for the same ping, so only the signature check can reject it.
	const response = await post({ type: InteractionType.Ping }, '{ "type": 1 }');
	assert.equal(response.status, 401);
});

test('a known command returns its reply', async () => {
	await assertJson(await post({ type: InteractionType.ApplicationCommand, data: { name: 'hello' } }), reply('Hello'));
});

test('an unknown command returns "Unknown command"', async () => {
	await assertJson(await post({ type: InteractionType.ApplicationCommand, data: { name: 'nope' } }), errorReply('Unknown command'));
});

test('a handler that throws returns the generic error reply', async () => {
	await assertJson(
		await post({ type: InteractionType.ApplicationCommand, data: { name: 'broken' } }),
		errorReply('An error occurred while processing the command. Please try again later.'),
	);
	assert.equal(fakeError.mock.callCount(), 1);
});

test('autocomplete reaches the right command', async () => {
	await assertJson(
		await post({ type: InteractionType.ApplicationCommandAutocomplete, data: { name: 'hello' } }),
		choices('suggestion for hello'),
	);
});

for (const [name, problem] of [
	['nope', 'the command is unknown'],
	['plain', 'the command has no autocomplete'],
	['broken', 'the autocomplete handler throws'],
]) {
	test(`autocomplete returns no choices when ${problem}`, async () => {
		await assertJson(await post({ type: InteractionType.ApplicationCommandAutocomplete, data: { name } }), choices());
		assert.equal(fakeError.mock.callCount(), 1);
	});
}

test('a component custom_id reaches the right command', async () => {
	await assertJson(
		await post({ type: InteractionType.MessageComponent, data: { custom_id: 'hello:button:1' } }),
		reply('component hello:button:1'),
	);
});

test('a modal custom_id reaches the right command', async () => {
	await assertJson(await post({ type: InteractionType.ModalSubmit, data: { custom_id: 'hello:form:1' } }), reply('modal hello:form:1'));
});

test('a configured GET route works without a signature', async () => {
	const response = await send('/health');
	assert.equal(response.status, 200);
	assert.equal(await response.text(), 'OK');
});

test('GET on an unknown path returns 401', async () => {
	assert.equal((await send('/nope')).status, 401);
});

test('PUT / returns 401', async () => {
	assert.equal((await send('/', { method: 'PUT', body: '{}' })).status, 401);
});

/**
 * Builds the parts of an interaction that `isAllowed` reads, as sent from inside a server.
 * @param {string} guildId The server ID.
 * @param {string[]} roles The member's role IDs.
 * @returns {APIInteraction} The interaction.
 */
const fromGuild = (guildId: string, roles: string[]): APIInteraction =>
	({ guild_id: guildId, member: { user: { id: 'someone' }, roles } }) as unknown as APIInteraction;

const ownerInDm = { user: { id: 'owner' } } as unknown as APIInteraction;
const rule: AccessRule = { userIds: ['owner'], guildIds: ['guild'], roleIds: ['staff'] };

const accessCases: [name: string, interaction: APIInteraction, rule: AccessRule, expected: boolean][] = [
	['owner in a DM', ownerInDm, rule, true],
	['right server, right role', fromGuild('guild', ['other', 'staff']), rule, true],
	['right server, no matching role', fromGuild('guild', ['other']), rule, false],
	['wrong server, matching role ID', fromGuild('elsewhere', ['staff']), rule, false],
	['empty rule', fromGuild('guild', ['staff']), {}, false],
	['roleIds: [undefined]', fromGuild('guild', ['staff']), { guildIds: ['guild'], roleIds: [undefined] }, false],
];

for (const [name, interaction, accessRule, expected] of accessCases) {
	test(`isAllowed: ${name} is ${expected ? 'allowed' : 'denied'}`, () => {
		assert.equal(isAllowed(interaction, accessRule), expected);
	});
}

test('registration sends nothing on import, then accepts commands typed for a bot with extra bindings', async () => {
	// A complete, valid setup, so an import that did register would get as far as the fake fetch.
	process.argv = ['node', 'register.ts', 'global'];
	process.env.DISCORD_APPLICATION_ID = 'test-app';
	process.env.DISCORD_TOKEN = 'test-token';

	const { runRegister } = await import('../src/register');
	await nextTick();
	assert.equal(fakeFetch.mock.callCount(), 0);
	assert.equal(fakeExit.mock.callCount(), 0);

	// `commands` is a Command<TestEnv>[], so `npm run typecheck` fails here if runRegister starts to care about the env type.
	runRegister(commands);
	await nextTick();
	assert.equal(fakeExit.mock.callCount(), 0);
	assert.equal(fakeFetch.mock.callCount(), 1);
	const [url, init] = fakeFetch.mock.calls[0].arguments as unknown as [string, RequestInit];
	assert.equal(url, 'https://discord.com/api/v10/applications/test-app/commands');
	assert.equal(init.method, 'PUT');
	assert.deepEqual(JSON.parse(String(init.body)), [commands[0].definition, commands[2].definition]);
});
