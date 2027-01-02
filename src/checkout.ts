// Whether a "git checkout" or "git restore" of paths takes away nothing that no commit holds. Only where that is certain
// does the command run unasked: one written plainly, in front of everything else the text runs, whose files stand on the
// disk byte for byte as HEAD has them, and that puts nothing where git knows of no file.

import type { Danger } from "./danger.ts";
import type { MachineGit, Placed } from "./machine.ts";
import { PROTECTED } from "./paths.ts";
import { GIT_LOSS } from "./reasons.ts";

/** `folders`: what "cd" and -C go through, in order. `from`: the commit the files come from; none, and it is the index. */
export type Checkout = {
	readonly folders: readonly string[];
	readonly from?: string;
	readonly paths: readonly string[];
};

// Nothing in such a word means anything to the shell, or more to git than a path or a commit.
const WORD = String.raw`[\w./@+,][\w./@+,~^-]*`;
const GAP = String.raw`[ \t]+`;
const NEXT = String.raw`[ \t]*(?:&&|;|\n)[ \t\n]*`;
const SILENT = String.raw`(?:${GAP}(?:2>&1|[12]?>[ \t]?/dev/null))*`;
const PLAIN = new RegExp(
	String.raw`^[ \t\n]*((?:cd${GAP}${WORD}${NEXT})*)git(?:${GAP}-C${GAP}(${WORD}))?${GAP}` +
		`(?:checkout((?:${GAP}(?:-q|--quiet))*)(?:${GAP}(${WORD}))?${GAP}--|` +
		String.raw`restore((?:${GAP}(?:-q|--quiet|-W|--worktree|-S|--staged|-SW|-WS|(?:-s${GAP}|--source[ \t=])${WORD}))*)(?:${GAP}--)?)` +
		String.raw`((?:${GAP}${WORD})+)${SILENT}[ \t]*(?:(?:&&|\|\||;|\n)([\s\S]*))?$`,
);
/** A folder above, where "cd" and git part ways behind a link. */
const LEADS_UP = /(?:^|\/)\.\.(?:\/|$)/;

/** The checkout that the text starts with, if nothing in the text can write before it or beside it. */
export function checkoutIn(command: string): Checkout | undefined {
	const [found, before = "", at, , commit, options = "", paths = "", rest = ""] = PLAIN.exec(command) ?? [];
	if (found === undefined) return undefined;
	// Put in the background, what follows may write while git does; to some shells "&>" does that too. And another git
	// behind it may take away what was written since, in ways that only this checkout had a person asked about.
	if (/\bgit\b/i.test(rest) || rest.replace(/&&|[<>]&/g, "").includes("&")) return undefined;
	const folders = [...before.matchAll(new RegExp(`cd${GAP}(${WORD})`, "g"))].map(([, folder]) => folder!);
	if (at !== undefined) folders.push(at);
	if (folders.some((folder) => LEADS_UP.test(folder))) return undefined;
	const sources = [...options.matchAll(new RegExp(`(?:-s${GAP}|--source[ \\t=])(${WORD})`, "g"))];
	const from = commit ?? sources.at(-1)?.[1];
	return { folders, ...(from !== undefined && { from }), paths: paths.trim().split(/[ \t]+/) };
}

/** More files than this are not looked through. */
const MAX_FILES = 2_000;
const FILE = /^100(?:644|755)$/;
const GONE = /^000000$/;

/** Whether all that `danger` holds `command` for is a checkout that loses nothing. Fails where the machine can't say. */
export async function losesNothing(command: string, danger: Danger & Placed, machine: MachineGit): Promise<boolean> {
	if (danger.reasons.some((reason) => reason !== GIT_LOSS)) return false;
	if (danger.runs.filter(({ reasons }) => reasons.has(GIT_LOSS)).length !== 1) return false;
	const checkout = checkoutIn(command);
	if (checkout === undefined) return false;

	const { top, tracked, changed } = await machine.tracked(checkout);
	// A name that is not UTF-8 came back as another one.
	const names = [top, ...tracked.map(({ path }) => path), ...changed.map(({ path }) => path)];
	if (names.some((name) => name.includes("\ufffd"))) return false;
	if (tracked.length + changed.length === 0 || tracked.length + changed.length > MAX_FILES) return false;
	// No links, no submodules, no conflicts.
	if (!tracked.every(({ mode, stage }) => FILE.test(mode) && stage === "0")) return false;
	if (!changed.every(({ modes }) => modes.every((mode) => FILE.test(mode) || GONE.test(mode)))) return false;

	const full = (path: string) => (top === "/" ? `/${path}` : `${top}/${path}`);
	if ([...tracked, ...changed].some(({ path }) => PROTECTED[danger.place(full(path))] !== undefined)) return false;

	// What git would make new may stand there untracked or ignored, under a name that differs by case alone, too.
	const made = changed.filter(({ modes }) => GONE.test(modes[1])).map(({ path }) => path);
	const folders = new Set(
		[...made, ...tracked.map(({ path }) => path)].flatMap((path) => {
			const names = path.split("/").slice(0, -1);
			return names.map((_, at) => names.slice(0, at + 1).join("/"));
		}),
	);
	const found = await machine.look([...folders, ...made].map(full));
	if (!found.every((one, at) => one === "nothing" || (at < folders.size && one === "folder"))) return false;

	// Last, as a file may change while the rest is looked up.
	const files = await machine.contents(
		top,
		tracked.map(({ path }) => full(path)),
	);
	return tracked.every(({ mode, id }, at) => files[at]!.id === id && files[at]!.runs === (mode === "100755"));
}
