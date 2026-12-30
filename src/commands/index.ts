import { ping } from './ping';
import type { Command } from '../types';

/**
 * Array of all commands in the bot. Used during registration and for command lookup.
 * @export
 * @type {Command[]}
 */
export const commands: Command[] = [ping];

/**
 * A map of command names to their corresponding command objects. Used for quick lookup of commands by name.
 * @export
 * @type {Map<string, Command>}
 */
export const commandMap = new Map(commands.map((c) => [c.definition.name, c]));
