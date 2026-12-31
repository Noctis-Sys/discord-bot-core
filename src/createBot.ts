import { verifyKey } from 'discord-interactions';
import type { CoreEnv, BotConfig } from './types';
import { type APIInteraction, InteractionResponseType, InteractionType } from 'discord-api-types/v10';
import { errorReply } from './errorReply';

// TODO: Reword the component and modal fallback replies once kingbot has moved to this package. Until then they match kingbot's text exactly.
/**
 * Creates the Worker for a bot. It serves the configured GET routes, verifies Discord's request signature on
 * everything else, and dispatches each interaction to the matching command.
 * @export
 * @template E The bot's environment type.
 * @param {BotConfig<E>} config The bot's commands and optional GET routes.
 * @returns {ExportedHandler<E>} The handler to use as the Worker's default export.
 */
export function createBot<E extends CoreEnv>(config: BotConfig<E>): ExportedHandler<E> {
	const commandMap = new Map(config.commands.map((c) => [c.definition.name, c]));

	const routes = config.routes ?? {};

	return {
		async fetch(request: Request, env: E, ctx: ExecutionContext): Promise<Response> {
			const url = new URL(request.url);

			// Handle GET requests to predefined routes before verifying Discord signatures.
			if (request.method === 'GET') {
				const handler = routes[url.pathname];
				if (handler) return handler(request, env, ctx);
			}

			// Verify the Ed25519 signature on every request not served by a GET route above.
			const signature = request.headers.get('x-signature-ed25519');
			const timestamp = request.headers.get('x-signature-timestamp');
			const body = await request.text();

			if (signature === null || timestamp === null) {
				return new Response('Missing signature or timestamp', { status: 401 });
			}

			const verifiedKey = await verifyKey(body, signature, timestamp, env.DISCORD_PUBLIC_KEY);
			const valid = signature && timestamp && verifiedKey;
			if (!valid) {
				return new Response('Invalid request', { status: 401 });
			}

			const interaction = JSON.parse(body) as APIInteraction;
			switch (interaction.type) {
				// Answer Discord's Ping to validate the endpoint
				case InteractionType.Ping: {
					return Response.json({ type: InteractionResponseType.Pong });
				}
				// Route basic bot command interactions to their respective handlers
				case InteractionType.ApplicationCommand: {
					try {
						const command = commandMap.get(interaction.data.name);
						if (!command) {
							console.error(`[createBot:command:${interaction.data.name}] Unknown command`);
							return Response.json(errorReply('Unknown command'));
						}
						return Response.json(await command.handler(interaction, env, ctx));
					} catch (error) {
						console.error(`[createBot:command:${interaction.data.name}] Error handling command:`, error);
						return Response.json(errorReply('An error occurred while processing the command. Please try again later.'));
					}
				}
				// Route autocomplete interactions to their respective handlers
				case InteractionType.ApplicationCommandAutocomplete: {
					try {
						const command = commandMap.get(interaction.data.name);
						if (!command || !command.autocomplete) {
							console.error(`[createBot:autocomplete:${interaction.data.name}] Unknown command or autocomplete not implemented`);
							return Response.json({
								type: InteractionResponseType.ApplicationCommandAutocompleteResult,
								data: { choices: [] },
							});
						}
						return Response.json(await command.autocomplete(interaction, env, ctx));
					} catch (error) {
						console.error(`[createBot:autocomplete:${interaction.data.name}] Error handling autocomplete:`, error);
						return Response.json({
							type: InteractionResponseType.ApplicationCommandAutocompleteResult,
							data: { choices: [] },
						});
					}
				}
				// Route component interactions to their respective handlers keyed on the custom_id prefix (the command name).
				case InteractionType.MessageComponent: {
					const commandName = interaction.data.custom_id.split(':')[0];
					try {
						const command = commandMap.get(commandName);
						if (!command || !command.componentHandler) {
							console.error(`[createBot:component:${commandName}] Unknown command or component handler not implemented`);
							return Response.json(errorReply('Unknown command or component handler not implemented'));
						}
						return Response.json(await command.componentHandler(interaction, env, ctx));
					} catch (error) {
						console.error(`[createBot:component:${commandName}] Error handling component ${interaction.data.custom_id}:`, error);
						return Response.json(errorReply('An error occurred while processing the component. Please try again later.'));
					}
				}
				// Route modal submit interactions to their respective handlers keyed on the custom_id prefix (the command name).
				case InteractionType.ModalSubmit: {
					const commandName = interaction.data.custom_id.split(':')[0];
					try {
						const command = commandMap.get(commandName);
						if (!command || !command.modalHandler) {
							console.error(`[createBot:modal:${commandName}] Unknown command or modal handler not implemented`);
							return Response.json(errorReply('Unknown command or modal handler not implemented'));
						}
						return Response.json(await command.modalHandler(interaction, env, ctx));
					} catch (error) {
						console.error(`[createBot:modal:${commandName}] Error handling modal submit ${interaction.data.custom_id}:`, error);
						return Response.json(errorReply('An error occurred while processing the modal. Please try again later.'));
					}
				}
				default: {
					// If the interaction type is not recognized, return a 400 Bad Request response.
					return new Response('Unhandled interaction type', { status: 400 });
				}
			}
		},
	};
}
