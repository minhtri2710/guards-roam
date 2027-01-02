// What stands at the paths a command names, asked of the machine the command will run on: a session may work on another
// one than Pi, so nothing here reads Pi's own disk.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { type Danger, readDanger } from "./danger.ts";
import { Files, type Found } from "./paths.ts";
import { DELETE_UNSHOWN, UNREAD, UNSEEN } from "./reasons.ts";

/** What the reading needs of a machine. `look` answers in the order asked; both fail when the machine doesn't answer. */
export type Machine = {
	readonly cwd: string;
	folders(): Promise<{ readonly home: string | undefined; readonly temps: readonly string[] }>;
	look(paths: readonly string[]): Promise<readonly Found[]>;
};

/** Each round follows the links that the one before found. */
const ROUNDS = 12;
const MAX_LOOKED = 2_000;

const above = (path: string) => path.split("/").map((_, at, names) => names.slice(0, at + 1).join("/"));

/**
 * Why `command` should not run unasked on `machine`. `dir`: the folder it starts in, null where nobody knows; left out,
 * the one the session works in. That the machine can't say what stands at a path the command names is a reason too.
 */
export async function dangerOn(command: string, machine: Machine, dir?: string | null): Promise<Danger> {
	const at = new Map<string, Found>();
	let folders: Awaited<ReturnType<Machine["folders"]>> = { home: undefined, temps: [] };
	const read = () => {
		const files = new Files({ cwd: machine.cwd, ...folders, at });
		const start = dir === undefined ? files.project : dir === null ? null : (files.real(dir) ?? null);
		const danger = readDanger(command, files, start);
		// Told for a known folder alone: what a single deletion there takes.
		if (start === null && danger.targets.some(({ area }) => area === "unknown")) danger.reasons.push(DELETE_UNSHOWN);
		if (danger.unread && !danger.reasons.includes(UNREAD)) danger.reasons.push(UNREAD);
		return { danger, wanted: [...files.wanted] };
	};
	try {
		folders = await machine.folders();
		for (let round = 0; round < ROUNDS; round++) {
			const { danger, wanted } = read();
			if (wanted.length === 0) return danger;
			if (at.size + wanted.length > MAX_LOOKED) break;
			const found = await machine.look(wanted);
			for (const [index, path] of wanted.entries()) at.set(path, found[index]!);
		}
	} catch {
		// Out of reach: what the command says by itself still counts.
	}
	const { danger, wanted } = read();
	// Looked up for every command, also one that names no path.
	const usual = new Set([machine.cwd, folders.home ?? "", ...folders.temps].flatMap(above));
	if (wanted.some((path) => !usual.has(path))) danger.reasons.push(UNSEEN);
	return danger;
}

const LOOK_S = 10;
const AT_ONCE = 400;
/** `c`: the folder it is in may not be searched, so nobody can say. */
const LOOK = `for p do
if [ -L "$p" ]; then printf l; readlink "$p"
elif [ -d "$p" ]; then printf d
elif [ -e "$p" ]; then printf f
else u="\${p%/*}"; u="\${u:-/}"; if [ -d "$u" ] && [ ! -x "$u" ]; then printf c; else printf n; fi
fi
printf '\\0'
done`;
const FOLDERS = `printf '%s\\0%s\\0' "$HOME" "\${TMPDIR:-/tmp}"`;
const KINDS: Readonly<Record<string, Found>> = { d: "folder", f: "file", n: "nothing", c: "closed" };

/** The machine behind `env`, where a conversation's bash runs. */
export function machineOf(env: ExecutionEnv, context: Context): Machine {
	const run = async (script: string, paths: readonly string[], count: number) => {
		let said = "";
		const ran = await env.exec(
			["/bin/sh", "-c", script, "sh", ...paths],
			{
				cwd: "/",
				timeout: LOOK_S,
				onOutput: (text, _context, { stream }) => {
					if (stream === "stdout") said += text;
				},
			},
			context,
		);
		const answers = said.split("\0");
		if (!ran.ok || ran.value.exitCode !== 0 || answers.pop() !== "" || answers.length !== count)
			throw new Error("guards: the machine didn't say what stands at a path");
		return answers;
	};
	return {
		cwd: env.cwd,
		folders: async () => {
			const [home, temp] = (await run(FOLDERS, [], 2)) as [string, string];
			return {
				home: home.startsWith("/") && home !== "/" ? home : undefined,
				temps: [...new Set([temp, "/tmp"])].filter((path) => path.startsWith("/")),
			};
		},
		look: async (paths) => {
			const found: Found[] = [];
			for (let at = 0; at < paths.length; at += AT_ONCE) {
				const some = paths.slice(at, at + AT_ONCE);
				for (const said of await run(LOOK, some, some.length))
					found.push(said.startsWith("l") ? { link: said.slice(1).replace(/\n$/, "") } : KINDS[said]!);
			}
			return found;
		},
	};
}
