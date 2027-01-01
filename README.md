# discord-bot-core

`@noctis-sys/discord-bot-core` is a package for building Discord bots on Cloudflare Workers. It handles what every bot needs, so a bot's own repo holds only its commands:

- **`createBot`** checks Discord's request signature and sends each interaction to the right command.
- **`runRegister`** tells Discord which commands the bot has.
- **`isAllowed`** checks a user against a list of users, servers and roles.
- **`errorReply`, `getStringOption`, `getAutocompleteOption` and `getStringById`** are small helpers for handlers.

Bots built on it use Discord's HTTP interactions: Discord sends each slash command to the Worker, and the Worker answers in the response. There is no Gateway connection, so a bot cannot read ordinary messages.

## Install

In the bot's repo:

```sh
npm install github:Noctis-Sys/discord-bot-core#v0.1.0 discord-api-types
npm install --save-dev wrangler typescript tsx @types/node
```

The package is installed from GitHub by tag and is not on npm. It ships TypeScript source with no build step, because Wrangler and tsx both compile it.

`discord-api-types` is a peer dependency. The bot and the core must share one copy, because TypeScript treats enums from two copies as different types.

## A minimal bot

The bot needs a `wrangler.jsonc` whose `main` is `src/index.ts`, and a `DISCORD_PUBLIC_KEY`: in `.dev.vars` for local work, and as a secret (`npx wrangler secret put DISCORD_PUBLIC_KEY`) in production. Run `npx wrangler types` to generate the `Env` type and the Workers types that the core uses.

`src/commands.ts`:

```ts
import type { Command } from '@noctis-sys/discord-bot-core';
import { InteractionResponseType } from 'discord-api-types/v10';

const hello: Command<Env> = {
	definition: { name: 'hello', description: 'Say hello' },
	handler: async (interaction, env, ctx) => ({
		type: InteractionResponseType.ChannelMessageWithSource,
		data: { content: 'Hello' },
	}),
};

export const commands: Command<Env>[] = [hello];
```

`src/index.ts`:

```ts
import { createBot } from '@noctis-sys/discord-bot-core';
import { commands } from './commands';

export default createBot<Env>({
	commands,
	routes: { '/health': () => new Response('OK') },
});
```

Once the Worker is running, set its URL as the **Interactions Endpoint URL** in the Discord Developer Portal.

### Things to know

- **`routes` are public.** They answer GET requests by exact path, without a signature check. Everything else without a valid signature gets a `401`.
- **Buttons and modals are matched by `custom_id`.** Start it with the command's name and a colon, such as `hello:confirm`. It then goes to that command's `componentHandler` or `modalHandler`.
- **Return failures with `errorReply`.** It sends a message only the user can see. If a handler throws, the core logs the error and sends a generic reply.
- **`isAllowed` denies by default.** Users in `userIds` pass anywhere, including DMs. Everyone else needs one of `roleIds` inside one of `guildIds`. An ID that is not set never matches.

## Register commands

Deploying the Worker does not tell Discord which commands exist. Registering them is a separate step, needed whenever a `definition` changes.

`scripts/register.ts`:

```ts
import { runRegister } from '@noctis-sys/discord-bot-core/register';
import { commands } from '../src/commands';

runRegister(commands);
```

`runRegister` runs in Node, so it has its own entry point. Never import it from the Worker.

It reads these from the environment:

| Variable                 | Needed for                     |
| ------------------------ | ------------------------------ |
| `DISCORD_APPLICATION_ID` | Every scope                    |
| `DISCORD_TOKEN`          | Every scope                    |
| `DISCORD_TEST_GUILD_ID`  | `guild` and `clear-guild` only |

Pass the scope as an argument:

```sh
npx tsx --env-file=.dev.vars scripts/register.ts guild
```

| Scope          | Effect                                                                                 |
| -------------- | -------------------------------------------------------------------------------------- |
| `guild`        | Registers every command in the test server                                             |
| `global`       | Registers every command except `developerOnly` ones. It can take up to an hour to show |
| `clear-guild`  | Removes every command from the test server. Asks first                                 |
| `clear-global` | Removes every global command. Asks first                                               |

Each run **replaces** the whole list for that scope, so a command missing from the array is removed from Discord. The clearing scopes ask for confirmation. Pass `--yes` to skip that, which is required when there is no terminal to ask in.

The env file decides which Discord application is changed. The script prints the application ID before it sends anything.

## Develop

```sh
npm install
npm run typecheck
npm run format:check
npm test
```

The tests use a fake `fetch`, so they never contact Discord. This repo is not a bot and is never deployed.

## Release a version

1. Set the new version without tagging it yet: `npm version 0.2.0 --no-git-tag-version`.
2. Run the three checks above, then commit and merge to `main`.
3. Tag that commit and push the tag:

```sh
git tag v0.2.0
git push origin main v0.2.0
```

4. In each bot, install the new tag: `npm install github:Noctis-Sys/discord-bot-core#v0.2.0`.

Bots stay on their tag until they are moved to a new one. Do not move a tag after pushing it, because bots may already depend on it.

## AI assistance

Claude Code assisted with development. All planning and final code decisions were human.

- **Written by Carter, with AI review:** `createBot`, `isAllowed`, `runRegister` and the generic types.
- **Written by AI:** stripping the original bot down to the shared core (Phase 1 of [`CORE_PLAN.md`](CORE_PLAN.md)), `AGENTS.md`, most of the JSDoc, and Phase 3: the packaging, the smoke tests and this README. AI also wrote some commit messages, including for code Carter wrote.
