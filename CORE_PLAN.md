# discord-bot-core: extraction plan

Turn this repo, currently an exact copy of kingbot, into `@noctis-sys/discord-bot-core`: an installable package that any Discord bot on Cloudflare Workers can build on with `createBot`. Then move kingbot onto it.

## Rules for Claude Code

1. **Work one phase at a time.** Stop at the end of each phase, report the results of its checks, and wait for Carter.
2. **Phase 2 is Carter's.** Do not write or complete `Command<E>`, `createBot`, `isAllowed` or `runRegister`. Review them, explain, and point to problems. Give hints before answers.
3. **Never run `wrangler deploy`, remote D1 commands or any `register:prod:*` script.** Carter runs those.
4. **Preserve behavior.** Kingbot must respond exactly as it does today. List any improvement you spot instead of making it.
5. **Do not commit or push** unless Carter asks.
6. If the code disagrees with this plan, stop and say so.

## Decisions already made

| Decision                                           | Reason                                                                                  |
| -------------------------------------------------- | --------------------------------------------------------------------------------------- |
| One repo per bot, plus this core repo              | Each bot gets its own history, deploys and visibility                                   |
| This repo is a package, not a GitHub template      | Templates are copied, so fixes would not reach bots                                     |
| Installed from GitHub by tag, not published to npm | No registry or token needed while the repo is public                                    |
| Ships TypeScript source, no build step             | Wrangler and tsx both compile it                                                        |
| `register` has its own entry point                 | It is Node code and must stay out of the Worker bundle                                  |
| `discord-api-types` is a peer dependency           | The bot and core must share one copy, because enums from two copies are different types |
| Core never uses the global `Env`                   | Each bot has different bindings, so `Env` arrives as a generic                          |

**The test for what belongs here:** would a bot with completely different commands still need it?

## Target layout

```
src/
  index.ts          public exports only
  createBot.ts      from src/index.ts
  types.ts          from src/commands/types.ts
  errorReply.ts     from src/util/errorHandling.ts
  options.ts        from src/util/options.ts
  verification.ts   from src/util/verification.ts
  register.ts       from scripts/register.ts
test/
  smoke.ts
package.json, package-lock.json, tsconfig.json
README.md, CLAUDE.md, AGENTS.md
.prettierrc, .prettierignore, .editorconfig, .gitignore, .gitattributes
```

---

## Phase 1: Make safe and strip (Claude Code)

**Do the first step before anything else.** `wrangler.jsonc` still has kingbot's Worker name and its live D1 and KV IDs, so a deploy from here would overwrite the live bot.

1. Delete `wrangler.jsonc`. Remove these scripts from `package.json`: `deploy`, `dev`, `start`, `cf-typegen`, every `db:migrate:*` and every `register:*`.
2. Run `git remote -v` and confirm that it points to `discord-bot-core`, not `kingbot`.
3. Ask Carter to confirm that no Cloudflare Workers or Pages build is connected to this repo.
4. Replace `CLAUDE.md` and `AGENTS.md`. They describe kingbot. Cover what the package is, the target layout, the rules above, and the "what belongs here" test.
5. Delete:
   - `migrations/`, `docs/`, `src/db/`
   - `src/commands/`: `aura.ts`, `charge.ts`, `chargeLeaderboard.ts`, `duel.ts`, `sens.ts`, `setsens.ts`
   - `src/util/`: `allCharacters.ts`, `formatting.ts`, `math.ts`
   - `worker-configuration.d.ts`, `.env.example`, `.dev.vars.example`
6. Reduce `src/commands/index.ts` to `ping` only, and annotate the array as `Command[]`. Remove the two `/legal/*` routes from `src/index.ts`.
7. Move `util/errorHandling.ts` to `src/errorReply.ts` and `util/options.ts` to `src/options.ts`. Update imports. Do not change their contents.
8. In `package.json`:
   - Remove `wrangler` and `prettier-plugin-sql`, and take the SQL plugin and override out of `.prettierrc`. Keep `tsx`.
   - Add `@cloudflare/workers-types` as a dev dependency
   - Set the name to `@noctis-sys/discord-bot-core` and the version to `0.1.0`
9. In `tsconfig.json`, set `types` to `["@cloudflare/workers-types", "node"]` and `include` to `["src/**/*.ts", "scripts/**/*.ts", "test/**/*.ts"]`.
10. Add a temporary `src/temp-env.d.ts` so the project still compiles:

```ts
// Temporary. Deleted at the end of Phase 2.
interface Env {
	DISCORD_PUBLIC_KEY: string;
	OWNER_ID: string;
	KINGSMAN265_HQ: string;
	KINGSMAN265_HQ_STAFF: string;
}
```

**Checks**

- [ ] `npm install` and `npm run typecheck` pass
- [ ] `grep -rn "b3fac634\|29409e60\|kingbot-c36" . --exclude-dir=node_modules --exclude-dir=.git` finds nothing, except in this plan
- [ ] No `wrangler.jsonc` and no deploy script

**Stop here.**

---

## Phase 2: The refactor (Carter writes, Claude Code reviews)

Do these in order. Run `npm run typecheck` after each one.

### 2a. `Command<E>` in `src/types.ts`

Move `src/commands/types.ts` to `src/types.ts`, then define:

- `CoreEnv`: only what the core itself reads, which is `DISCORD_PUBLIC_KEY: string`
- `Command<E extends CoreEnv = CoreEnv>`: today's interface with `Env` replaced by `E` in all four handlers
- `RouteHandler<E>`: moved from `src/index.ts`
- `BotConfig<E extends CoreEnv>`: `commands: Command<E>[]` and optional `routes`

**Why:** the core cannot know that kingbot has a `DB` binding. `E extends CoreEnv` is C#'s `where E : ICoreEnv`: the core can rely on the public key, and each bot's handlers still get their own fully typed `env`.

### 2b. `createBot` in `src/createBot.ts`

```ts
export function createBot<E extends CoreEnv>(config: BotConfig<E>): ExportedHandler<E>;
```

- Build `commandMap` inside the function from `config.commands`, outside `fetch`, so it is built once and not on every request
- `routes` defaults to `{}`
- The body of `fetch` stays the same: GET routes, then signature check, then dispatch
- Keep the raw body read as text before parsing, since the signature covers the exact bytes

Afterwards, delete `src/commands/`. `src/index.ts` becomes the export list in 2e.

### 2c. `isAllowed` in `src/verification.ts`

Today it reads `env.KINGSMAN265_HQ` directly. Make the bot pass the rule in:

```ts
export interface AccessRule {
	userIds?: (string | undefined)[];
	guildIds?: (string | undefined)[];
	roleIds?: (string | undefined)[];
}

export function isAllowed(interaction: APIInteraction, rule: AccessRule): boolean;
```

- Anyone in `userIds` passes anywhere, including DMs
- Otherwise the user needs at least one of `roleIds`, inside one of `guildIds`
- All three are lists, so the core does not assume a bot has one owner or one server. Sharing `roleIds` across servers is safe, because Discord role IDs are unique.
- `APIInteraction` replaces today's four-type union
- **It must fail closed.** An ID that is unset must never match. Watch for `undefined === undefined`: today's owner check would return `true` if both `OWNER_ID` and the user were missing. Discord always sends a user, so this is not a live bug, but shared code should not depend on that.

Cases to think through before calling it done:

| Case                           | Expected |
| ------------------------------ | -------- |
| Owner in a DM                  | allowed  |
| Right server, right role       | allowed  |
| Right server, no matching role | denied   |
| Wrong server, matching role ID | denied   |
| Empty rule `{}`                | denied   |
| `roleIds: [undefined]`         | denied   |

### 2d. `runRegister` in `src/register.ts`

```ts
export function runRegister(commands: RegisterableCommand[]): void;
```

- Move `scripts/register.ts` here and replace the `commands` import with the parameter
- Define `RegisterableCommand` as `Pick<Command, 'definition' | 'developerOnly'>`. Registration never calls handlers, so it should not care about `E`. This is what lets it accept any bot's `Command<Env>[]`.
- The exported function takes over the job of `main().catch(...)`: log the error and exit with 1
- Importing the file must do nothing on its own. Only calling `runRegister` does.
- Scopes, prompts and messages stay the same

### 2e. Finish

`src/index.ts` is only:

```ts
export { createBot } from './createBot';
export { errorReply } from './errorReply';
export { getStringOption, getAutocompleteOption, getStringById } from './options';
export { isAllowed } from './verification';
export type { AccessRule } from './verification';
export type { Command, CoreEnv, BotConfig, RouteHandler } from './types';
```

`runRegister` is left out on purpose (see Decisions).

**Checks**

- [ ] Delete `src/temp-env.d.ts`, and `npm run typecheck` still passes. This proves the core no longer depends on the global `Env`.
- [ ] `grep -rniE "kingbot|kingsman" src` finds nothing
- [ ] Claude Code has reviewed all four pieces against this section

**Stop here.**

---

## Phase 3: Package and test (Claude Code)

1. Update `package.json`:

```json
{
	"name": "@noctis-sys/discord-bot-core",
	"version": "0.1.0",
	"private": true,
	"type": "module",
	"files": ["src"],
	"exports": {
		".": "./src/index.ts",
		"./register": "./src/register.ts"
	},
	"engines": { "node": ">=20.6" },
	"dependencies": { "discord-interactions": "^4.4.0" },
	"peerDependencies": { "discord-api-types": "^0.38.53" }
}
```

Keep `discord-api-types` in `devDependencies` too, so the core can typecheck itself. Keep the `typecheck`, `format` and `format:check` scripts. `private` only blocks publishing to npm. Installing from GitHub still works.

2. Write `test/smoke.ts`, run with `npm test` through tsx. Use `node:assert`, a generated Ed25519 key pair and a small inline test command. Cover:
   - Signed Discord ping returns type 1
   - Missing signature returns 401
   - Body changed after signing returns 401
   - Known command returns its reply, and an unknown one returns "Unknown command"
   - A handler that throws returns the generic error reply
   - Component and modal `custom_id` values reach the right command
   - A configured GET route works without a signature
   - Every `isAllowed` case in the 2c table
3. Rewrite `README.md`: what it is, how to install it, a minimal bot, how to register commands, and how to release a version.
   - Add an "AI assistance" section: Claude Code assisted development, and all planning and final code decisions were human. Say which parts AI wrote, so it matches the co-author lines in the history.
4. Remove empty folders and `scripts/` from the `tsconfig.json` include.

**Checks**

- [ ] `npm run typecheck`, `npm run format:check` and `npm test` pass

**Stop here.** Carter reviews, commits, pushes, then tags:

```sh
git tag v0.1.0
git push origin main v0.1.0
```

---

## Phase 4: Move kingbot over (new session, in the kingbot repo)

Work on a branch such as `refactor/bot-core`. **Pushing to `main` deploys the live bot.**

1. `npm install github:Noctis-Sys/discord-bot-core#v0.1.0`, and remove kingbot's own `discord-interactions` dependency.
2. Replace `src/commands/types.ts` with the lines below. Binding `Env` once here means no command's `Command` import or type has to change.

```ts
import type { Command as CoreCommand } from '@noctis-sys/discord-bot-core';

export type Command = CoreCommand<Env>;
```

3. Create `src/routes.ts` with `/health` and the two `/legal/*` routes, typed `Record<string, RouteHandler<Env>>`.
4. Replace `src/index.ts`:

```ts
import { createBot } from '@noctis-sys/discord-bot-core';
import { commands } from './commands';
import { routes } from './routes';

export default createBot<Env>({ commands, routes });
```

5. Remove `commandMap` from `src/commands/index.ts`. The core builds it now.
6. Delete `util/errorHandling.ts` and `util/options.ts`, and import from the package instead.
7. Reduce `util/verification.ts` to kingbot's own rule, so the `setsens` call sites stay the same:

```ts
import { isAllowed as checkAccess } from '@noctis-sys/discord-bot-core';
import type { APIInteraction } from 'discord-api-types/v10';

export const isAllowed = (interaction: APIInteraction, env: Env): boolean =>
	checkAccess(interaction, {
		userIds: [env.OWNER_ID],
		guildIds: [env.KINGSMAN265_HQ],
		roleIds: [env.KINGSMAN265_HQ_STAFF],
	});
```

8. Replace `scripts/register.ts`. The npm scripts stay as they are.

```ts
import { runRegister } from '@noctis-sys/discord-bot-core/register';
import { commands } from '../src/commands';

runRegister(commands);
```

9. Update kingbot's `CLAUDE.md` and `README.md`.

**Automated checks**

- [ ] `npm run typecheck` and `npm run format:check` pass
- [ ] `npx wrangler deploy --dry-run --outdir .wrangler/dryrun` builds
- [ ] The bundle in `.wrangler/dryrun` does not contain `Refusing to run`, which is text from the register script
- [ ] `find node_modules -path "*discord-api-types/package.json"` lists exactly one copy

**Manual checks on the dev app (Carter)**

- [ ] `npm run register:dev:guild` works
- [ ] Discord accepts the tunnel URL as the Interactions Endpoint URL
- [ ] `/ping`, `/duel`, `/aura`, `/charge`, `/chargeleaderboard`
- [ ] `/sens` with no option, with a picked suggestion and with a typed name
- [ ] `/setsens` as an allowed user: buttons, modal, and the saved value shows in `/sens`
- [ ] `/setsens` as a user who is not allowed is refused
- [ ] `/health` and both legal pages load

**Stop here.**

---

## Phase 5: Release (Carter)

1. Confirm that Cloudflare can install the package. If branch builds are on, check the branch's build log. If not, watch the first build on `main`.
2. Merge to `main`, then run `/ping`-style checks in a live server: one plain command, `/sens` autocomplete and `/setsens`.
3. No production re-register is needed, because no command definition changed.
4. If something breaks, roll back to the previous version in the Cloudflare dashboard, then fix it on the branch.
5. Tag the core `v1.0.0` and point kingbot at it.

## Out of scope for now

- `getUserOption` helper (`aura` and `duel` each do their own lookup). Good first `v1.1.0` feature.
- Reword the component and modal fallback replies in `createBot`, once kingbot has moved over. Until then they match kingbot's text exactly.
- Deferred replies with `ctx.waitUntil`
- Grouping kingbot's sens and charge files into `src/features/`
- A starter template repo for new bots
