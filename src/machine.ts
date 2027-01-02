// What stands at the paths a command names, asked of the machine the command will run on: a session may work on another
// one than Pi, so nothing here reads Pi's own disk.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import type { Checkout } from "./checkout.ts";
import { type Danger, readDanger } from "./danger.ts";
import { Files, type Found } from "./paths.ts";
import { DELETE_UNSHOWN, UNREAD, UNSEEN } from "./reasons.ts";

/** What the reading needs of a machine. `look` answers in the order asked; both fail when the machine doesn't answer. */
export type Machine = {
	readonly cwd: string;
	folders(): Promise<{ readonly home: string | undefined; readonly temps: readonly string[] }>;
	look(paths: readonly string[]): Promise<readonly Found[]>;
};

/** What a checkout is judged by: what git keeps of its files, and what stands in them. Each fails where that can't be told. */
export type MachineGit = Pick<Machine, "look"> & {
	/**
	 * The files of the index that the checkout names, all as HEAD has them, and those its commit has otherwise, each with
	 * its modes there and in the index. Paths are seen from `top`.
	 */
	tracked(checkout: Checkout): Promise<{
		readonly top: string;
		readonly tracked: readonly {
			readonly path: string;
			readonly mode: string;
			readonly id: string;
			readonly stage: string;
		}[];
		readonly changed: readonly { readonly path: string; readonly modes: readonly [there: string, index: string] }[];
	}>;
	/** The id git gives to each file's bytes as they are, and whether it may be run. */
	contents(top: string, files: readonly string[]): Promise<readonly { readonly id: string; readonly runs: boolean }[]>;
};
/** What a real path is to the user, by what was looked up for the command. */
export type Placed = { readonly place: Files["place"] };

/** Each round follows the links that the one before found. */
const ROUNDS = 12;
const MAX_LOOKED = 2_000;

const above = (path: string) => path.split("/").map((_, at, names) => names.slice(0, at + 1).join("/"));

/**
 * Why `command` should not run unasked on `machine`. `dir`: the folder it starts in, null where nobody knows; left out,
 * the one the session works in. That the machine can't say what stands at a path the command names is a reason too.
 */
export async function dangerOn(command: string, machine: Machine, dir?: string | null): Promise<Danger & Placed> {
	const at = new Map<string, Found>();
	let folders: Awaited<ReturnType<Machine["folders"]>> = { home: undefined, temps: [] };
	const read = () => {
		const files = new Files({ cwd: machine.cwd, ...folders, at });
		const start = dir === undefined ? files.project : dir === null ? null : (files.real(dir) ?? null);
		const danger = readDanger(command, files, start);
		// Told for a known folder alone: what a single deletion there takes.
		if (start === null && danger.targets.some(({ area }) => area === "unknown")) danger.reasons.push(DELETE_UNSHOWN);
		if (danger.unread && !danger.reasons.includes(UNREAD)) danger.reasons.push(UNREAD);
		const place: Files["place"] = (real) => files.place(real);
		return { danger: { ...danger, place }, wanted: [...files.wanted] };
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
/**
 * git that reads and no more: it runs no program of the repository's (fsmonitor, hooks, filters, a transport that fetches
 * what is missing), takes no lock and writes no index. A variable that steers git, or what "cd" means, would make it look
 * elsewhere than the command does, or the other way round.
 */
const GIT = `vars="$(command env)" || exit 1
printf '%s\\n' "$vars" | while IFS= read -r v; do case "$v" in
GIT_CONFIG_GLOBAL=*|GIT_CONFIG_NOSYSTEM=*|GIT_EDITOR=*|GIT_SEQUENCE_EDITOR=*|GIT_PAGER=*|GIT_ASKPASS=*|GIT_TERMINAL_PROMPT=*|GIT_SSH=*|GIT_SSH_COMMAND=*|GIT_MERGE_AUTOEDIT=*|GIT_OPTIONAL_LOCKS=*|GIT_AUTHOR_*|GIT_COMMITTER_*) ;;
CDPATH=*|BASH_ENV=*|BASH_FUNC_*|GIT_*) exit 1;;
esac; done || exit 1
export GIT_OPTIONAL_LOCKS=0 GIT_NO_LAZY_FETCH=1 GIT_ALLOW_PROTOCOL=none GIT_TERMINAL_PROMPT=0
g() { git --no-pager --literal-pathspecs -c core.fsmonitor= -c core.hooksPath=/dev/null "$@"; }`;
/**
 * Takes the folder, the commit or "", how many folders to go through, these, and the paths. Reading a split index would
 * touch its shared file, and a sparse one the trees it stands for. Of a branch
 * and a tag of one name checkout takes the branch, rev-parse the tag. Git takes a folder that it can't read for an
 * empty one, and "restore" then deletes its files.
 */
const TRACKED = `${GIT}
cd "$1" || exit 1
from="$2" count="$3"
shift 3
while [ "$count" -gt 0 ]; do cd "$1" >/dev/null || exit 1; shift; count=$((count - 1)); done
d="$(g rev-parse --absolute-git-dir)" || exit 1
for f in "$d"/sharedindex.*; do [ -e "$f" ] && exit 1; done
[ "$(g config --type=bool --get core.sparseCheckout)" = true ] && exit 1
if [ -n "$from" ]; then
id="$(g rev-parse --verify --quiet "$from^{commit}")" || exit 1
b="$(g rev-parse --verify --quiet "refs/heads/$from")" && [ "$b" != "$id" ] && exit 1
g ls-tree -r --full-tree "$id" >/dev/null || exit 1
fi
d() { g diff-index --cached --no-renames --no-relative --ignore-submodules=none "$@"; }
d --quiet HEAD -- "$@" || exit 1
g rev-parse --show-toplevel || exit 1
printf '\\0'
g ls-files -s -z --full-name -- "$@" || exit 1
printf '\\0'
if [ -n "$from" ]; then d --raw -z "$id" -- "$@" || exit 1; fi
printf '\\0'`;
/** Takes the top folder and the files: first which of them may be run, then the ids. Fails where git can't give one back. */
const CONTENTS = `${GIT}
cd "$1" || exit 1
shift
for p do
[ -f "$p" ] && [ ! -L "$p" ] || exit 1
if [ -x "$p" ]; then printf x; else printf -- -; fi
done
echo
ids="$(g hash-object --no-filters -- "$@")" || exit 1
printf '%s\\n' "$ids"
printf '%s\\n' "$ids" | g --no-replace-objects cat-file --batch >/dev/null || exit 1
case "$(printf '%s\\n' "$ids" | g --no-replace-objects cat-file --batch-check)" in *missing*) exit 1;; esac`;
/** More than this of git's words are not read. */
const MAX_SAID = 1_000_000;
const KINDS: Readonly<Record<string, Found>> = { d: "folder", f: "file", n: "nothing", c: "closed" };

const SILENT = "guards: the machine didn't say what stands at a path";

/** The machine behind `env`, where a conversation's bash runs. */
export function machineOf(env: ExecutionEnv, context: Context): Machine & MachineGit {
	const say = async (script: string, args: readonly string[]) => {
		let said = "";
		const ran = await env.exec(
			["/bin/sh", "-c", script, "sh", ...args],
			{
				cwd: "/",
				timeout: LOOK_S,
				onOutput: (text, _context, { stream }) => {
					if (stream === "stdout" && said.length <= MAX_SAID) said += text;
				},
			},
			context,
		);
		if (!ran.ok || ran.value.exitCode !== 0 || said.length > MAX_SAID) throw new Error(SILENT);
		return said;
	};
	const run = async (script: string, paths: readonly string[], count: number) => {
		const answers = (await say(script, paths)).split("\0");
		if (answers.pop() !== "" || answers.length !== count) throw new Error(SILENT);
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
		tracked: async ({ folders, from = "", paths }) => {
			const said = await say(TRACKED, [env.cwd, from, String(folders.length), ...folders, ...paths]);
			const [, top, index, commit] = /^(\/[^\n\0]*)\n\0((?:[^\0]+\0)*)\0((?:[^\0]+\0)*)\0$/.exec(said) ?? [];
			if (top === undefined) throw new Error(SILENT);
			const parts = (text: string) => text.split("\0").slice(0, -1);
			const tracked = parts(index!).map((line) => {
				const [, mode, id, stage, path] = /^(\d+) ([\da-f]+) (\d)\t([\s\S]+)$/.exec(line)!;
				return { mode: mode!, id: id!, stage: stage!, path: path! };
			});
			const fields = parts(commit!);
			const changed = fields.flatMap((field, at) => {
				if (at % 2 === 1) return [];
				const [, there, here] = /^:(\d+) (\d+) /.exec(field)!;
				return [{ modes: [there!, here!] as const, path: fields[at + 1]! }];
			});
			return { top, tracked, changed };
		},
		contents: async (top, files) => {
			const found: { id: string; runs: boolean }[] = [];
			for (let at = 0; at < files.length; at += AT_ONCE) {
				const some = files.slice(at, at + AT_ONCE);
				const [runs = "", ...ids] = (await say(CONTENTS, [top, ...some])).split("\n");
				if (runs.length !== some.length || ids.pop() !== "" || ids.length !== some.length) throw new Error(SILENT);
				found.push(...ids.map((id, at) => ({ id, runs: runs[at] === "x" })));
			}
			return found;
		},
	};
}
