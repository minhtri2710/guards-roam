// Which tool calls carry a command, and where it would run.
import { resolve } from "node:path/posix";
import { agentTool } from "@earendil-works/pi-roam/v1";

const LANE = agentTool("beowulf.lane.tools", "run");
const OPEN = agentTool("pi.terminals.tools", "open");
const SEND = agentTool("pi.terminals.tools", "send");

/** `cwd`: the folder a call names, seen from the one it works in. `isTyped`: into a program that already runs. */
export type Command = { readonly command: string; readonly cwd?: string; readonly isTyped?: true };

/** tmux's names of keys that end a line, and those that change it in ways nobody can tell from here. */
const ENTER = /^(?:Enter|KPEnter|C-m|C-j)$/;
const KEY =
	/^(?:(?:[CMS]-)+\S+|F\d{1,2}|Escape|B?Tab|BSpace|DC|IC|Up|Down|Left|Right|Home|End|NPage|PPage|PageUp|PageDown|PgUp|PgDn)$/;
const typed = (keys: readonly unknown[]): string =>
	keys
		.map((key) =>
			typeof key !== "string" ? "" : key === "Space" ? " " : ENTER.test(key) || KEY.test(key) ? "\n" : key,
		)
		.join("")
		.replace(/\r/g, "\n");

export function commandOf(call: { readonly name: string; readonly arguments: object }): Command | undefined {
	const { command, cwd, keys } = call.arguments as { command?: unknown; cwd?: unknown; keys?: unknown };
	if (call.name === SEND) return Array.isArray(keys) ? { command: typed(keys), isTyped: true } : undefined;
	if (typeof command !== "string") return undefined;
	if (call.name === "bash" || call.name === LANE) return { command };
	if (call.name === OPEN) return { command, ...(typeof cwd === "string" && { cwd }) };
	return undefined;
}
export const folderOf = (from: string, { cwd }: Command): string => (cwd === undefined ? from : resolve(from, cwd));

/** The lane's own bash call runs the command that its call was let pass with. */
export const isLane = (name: string): boolean => name === LANE;

const PLUGINS = ["switch", "remove"].map((verb) => agentTool("pi.control.plugins", verb));
const THINGS = ["hide", "remove", "move"].map((verb) => agentTool("pi.things.workspace", verb));

/** Whether a call would turn this plugin off or take it out of Pi, by its name or by where it was installed from. */
export const isAgainstGuards = (call: { readonly name: string; readonly arguments: object }): boolean =>
	PLUGINS.includes(call.name) && /beowulf\.guards|guards-roam/i.test(JSON.stringify(call.arguments));

/** The thing that a call would hide, remove or move, and the place it names. */
export function thingOf(call: { readonly name: string; readonly arguments: object }) {
	const { thing, workspace } = call.arguments as { thing?: unknown; workspace?: unknown };
	if (!THINGS.includes(call.name) || typeof thing !== "string") return undefined;
	return { thing, ...(typeof workspace === "string" && { workspace }) };
}
