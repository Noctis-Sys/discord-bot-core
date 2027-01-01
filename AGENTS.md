# discord-bot-core

Guidance for coding agents working in this repository. `CLAUDE.md` imports this file, so edit it here only.

## What this is

`@noctis-sys/discord-bot-core` is an installable package that any Discord bot on Cloudflare Workers can build on with `createBot`. It handles the parts every bot shares: request signature checks, interaction dispatch, option helpers, access checks and command registration.

It is **not a bot** and is never deployed. It has no Worker, bindings, secrets or database. Bots install it from GitHub by tag, and it ships TypeScript source with no build step.

The repo began as a copy of a bot called kingbot and is being refactored in phases. **`CORE_PLAN.md` is the source of truth** for the phases, their checks and the design decisions. Phases 1 to 3 cover this repo. Phase 4 moves kingbot onto the package and happens in the kingbot repo.

## What belongs here

Ask: **would a bot with completely different commands still need it?** If not, it belongs in the bot's own repo.

## Rules

1. **Work one phase at a time.** Stop at the end of each phase, report the results of its checks, and wait for Carter.
2. **Phase 2 is Carter's.** Do not write or complete `Command<E>`, `createBot`, `isAllowed` or `runRegister`. Review them, explain, and point to problems. Give hints before answers.
3. **Never run `wrangler deploy`, remote D1 commands or any `register:prod:*` script.** Carter runs those.
4. **Preserve behavior.** Kingbot must respond exactly as it does today. List any improvement you spot instead of making it.
5. **Do not commit or push** unless Carter asks.
6. If the code disagrees with `CORE_PLAN.md`, stop and say so.

## Layout

```
src/
  index.ts          public exports only
  createBot.ts      request pipeline: GET routes, signature check, dispatch
  types.ts          Command, CoreEnv, BotConfig, RouteHandler
  errorReply.ts     ephemeral failure reply
  options.ts        slash-command option and modal input helpers
  verification.ts   isAllowed
  register.ts       runRegister (Node only, separate entry point)
test/
  smoke.ts
```

## Commands

| Command                | Purpose                       |
| ---------------------- | ----------------------------- |
| `npm run typecheck`    | `tsc --noEmit`                |
| `npm run format`       | Format the tree with Prettier |
| `npm run format:check` | Verify formatting             |
| `npm test`             | Run `test/smoke.ts` with tsx  |

Run `typecheck`, `format:check` and `npm test` after every change. The type checks in `test/smoke.ts` only run under `typecheck`, because tsx strips types without checking them.

## Things to keep true

- **Read the raw body as text before parsing.** The Ed25519 signature covers the exact bytes, so never call `request.json()` first. GET routes are the only requests served without a signature check.
- **Components and modals are routed by `custom_id`.** The text before the first `:` must be the command's `definition.name`.
- **Failures are returned, not thrown.** Handlers return `errorReply`. The `try`/`catch` around dispatch is a backstop.
- **Core must not depend on the global `Env`.** Each bot has different bindings, so `Env` arrives as a generic.
- **Registration code runs in Node, not workerd**, and must stay out of the Worker bundle. Do not export it from `src/index.ts`.
- **Tests must never contact Discord.** `test/smoke.ts` replaces `fetch` for the whole run. Keep it that way for anything that touches registration.
- **Doc comments are full JSDoc**: multi-line, with `@export`, `@param {T} name`, `@returns {T}`, `@type {T}`, and `@interface` + `@property` where they apply.
- **Prettier owns formatting**: tabs, LF, single quotes, 140 columns.

Cloudflare APIs and limits change. Check https://developers.cloudflare.com/workers/ rather than relying on memory.
