import type{
    APIApplicationCommandInteraction,
	APIInteractionResponse,
	APIMessageComponentInteraction,
	APIModalSubmitInteraction,
	RESTPostAPIApplicationCommandsJSONBody,
    APIApplicationCommandAutocompleteInteraction,
	APIApplicationCommandAutocompleteResponse,
} from 'discord-api-types/v10';

export type CoreEnv = {
	DISCORD_PUBLIC_KEY: string;
};

export interface Command<E extends CoreEnv = CoreEnv> {
	developerOnly?: boolean;
	definition: RESTPostAPIApplicationCommandsJSONBody;
	handler: (interaction: APIApplicationCommandInteraction, env: E, ctx: ExecutionContext) => Promise<APIInteractionResponse>;
	componentHandler?: (interaction: APIMessageComponentInteraction, env: E, ctx: ExecutionContext) => Promise<APIInteractionResponse>;
	modalHandler?: (interaction: APIModalSubmitInteraction, env: E, ctx: ExecutionContext) => Promise<APIInteractionResponse>;
	autocomplete?: (
		interaction: APIApplicationCommandAutocompleteInteraction,
		env: E,
		ctx: ExecutionContext,
	) => Promise<APIApplicationCommandAutocompleteResponse>;
}

export type RouteHandler<E> = (request: Request, env: E, ctx: ExecutionContext) => Promise<Response> | Response;

export type BotConfig<E extends CoreEnv> = {
    commands: Command<E>[];
    routes?: Record<string, RouteHandler<E>>;
}