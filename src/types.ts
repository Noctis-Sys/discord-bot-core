import type {
	APIApplicationCommandInteraction,
	APIInteractionResponse,
	APIMessageComponentInteraction,
	APIModalSubmitInteraction,
	RESTPostAPIApplicationCommandsJSONBody,
	APIApplicationCommandAutocompleteInteraction,
	APIApplicationCommandAutocompleteResponse,
} from 'discord-api-types/v10';

/**
 * The environment variables that the core itself reads. Each bot's own `Env` must include these.
 * Bot-specific bindings and secrets do not belong here; they reach handlers through the generic `E`.
 * @export
 * @typedef {Object} CoreEnv
 * @property {string} DISCORD_PUBLIC_KEY The Discord application's public key, used to verify request signatures.
 */
export type CoreEnv = {
	DISCORD_PUBLIC_KEY: string;
};

/**
 * Represents a command that can be registered with the Discord API and executed in response to an interaction.
 * @export
 * @interface Command
 * @template E The bot's environment type.
 * @property {RESTPostAPIApplicationCommandsJSONBody} definition
 * @property {Function} handler
 * @property {Function} [componentHandler]
 * @property {Function} [modalHandler]
 * @property {boolean} [developerOnly]
 * @property {Function} [autocomplete]
 */
export interface Command<E extends CoreEnv = CoreEnv> {
	developerOnly?: boolean;
	definition: RESTPostAPIApplicationCommandsJSONBody;
	handler: (interaction: APIApplicationCommandInteraction, env: E, ctx: ExecutionContext) => Promise<APIInteractionResponse>;
	/**
	 * Handles message component interactions for the command. Called when a user interacts with a button, select menu, or other message component.
	 * `createBot` finds this handler by the component's `custom_id` prefix before the first `:`, so every component this command
	 * creates must use a `custom_id` that starts with `<definition.name>:`.
	 * @param {APIMessageComponentInteraction} interaction The message component interaction.
	 * @param {E} env The environment variables.
	 * @param {ExecutionContext} ctx The execution context.
	 * @returns {Promise<APIInteractionResponse>} A promise that resolves to an interaction response.
	 */
	componentHandler?: (interaction: APIMessageComponentInteraction, env: E, ctx: ExecutionContext) => Promise<APIInteractionResponse>;
	/**
	 * Handles modal submit interactions for the command. Called when a user submits a modal that was opened by this command.
	 * `createBot` finds this handler by the modal's `custom_id` prefix before the first `:`, so every modal this command
	 * opens must use a `custom_id` that starts with `<definition.name>:`.
	 * @param {APIModalSubmitInteraction} interaction The modal submit interaction.
	 * @param {E} env The environment variables.
	 * @param {ExecutionContext} ctx The execution context.
	 * @returns {Promise<APIInteractionResponse>} A promise that resolves to an interaction response.
	 */
	modalHandler?: (interaction: APIModalSubmitInteraction, env: E, ctx: ExecutionContext) => Promise<APIInteractionResponse>;
	/**
	 * Handles autocomplete interactions for the command. Called when a user is typing in an option
	 * that has autocomplete enabled.
	 * @param {APIApplicationCommandAutocompleteInteraction} interaction The autocomplete interaction.
	 * @param {E} env The environment variables.
	 * @param {ExecutionContext} ctx The execution context.
	 * @returns {Promise<APIApplicationCommandAutocompleteResponse>} A promise that resolves to an autocomplete response.
	 */
	autocomplete?: (
		interaction: APIApplicationCommandAutocompleteInteraction,
		env: E,
		ctx: ExecutionContext,
	) => Promise<APIApplicationCommandAutocompleteResponse>;
}

/**
 * The type of a route handler function.
 * @export
 * @callback RouteHandler
 * @template E The bot's environment type.
 * @param {Request} request The incoming request.
 * @param {E} env The environment variables.
 * @param {ExecutionContext} ctx The execution context.
 * @returns {Promise<Response> | Response} The response to send back to the client.
 */
export type RouteHandler<E> = (request: Request, env: E, ctx: ExecutionContext) => Promise<Response> | Response;

/**
 * Everything a bot passes to `createBot`.
 * @export
 * @typedef {Object} BotConfig
 * @template E The bot's environment type.
 * @property {Command<E>[]} commands The commands the bot responds to.
 * @property {Record<string, RouteHandler<E>>} [routes] GET routes keyed by path. These are served without a signature check.
 */
export type BotConfig<E extends CoreEnv> = {
	commands: Command<E>[];
	routes?: Record<string, RouteHandler<E>>;
};
