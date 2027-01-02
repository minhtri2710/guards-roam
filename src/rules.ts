// The lists that people set: which of them a command is on.
// Made from ruling.ts of pi-guards (MIT, Copyright (c) 2026 Tri Tran).
import type { Run } from "./danger.ts";
import { matcher } from "./paths.ts";
import { operandsAt } from "./program.ts";
import { KEYWORDS, spelled } from "./shell.ts";

const joined = (words: readonly string[]) => words.map(spelled).join(" ").replace(/\s+/g, " ").trim();

/** Every text a line is held against: as written, and behind assignments, wrappers, sudo and git's own options. */
function heardAs({ words, program, name, args }: Run): string[] {
	let first = 0;
	while (first < program.at && KEYWORDS.has(words[first]!)) first++;
	const starts = new Set([first, ...program.via.map(({ from }) => from), program.at]);
	const texts = [...starts].map((at) => joined(words.slice(at)));
	if (name) texts.push(joined([name, ...args]));
	const [verb] = name === "git" ? operandsAt("git", args, 1) : [];
	if (verb) texts.push(joined([name, ...args.slice(verb)]));
	return texts;
}

/** "docker push" is on a line for itself and for all that starts with it; "*" stands for any text. */
function tester(line: string): (text: string) => boolean {
	const [alone, more] = [matcher(line), matcher(`${line} *`)];
	return (text) => alone(text) || more(text);
}

/** The first line that one of the commands is on, whatever runs it and however deep it stands in the text. */
export function lineOf(lines: readonly string[], runs: readonly Run[]): string | undefined {
	if (lines.length === 0) return undefined;
	const texts = runs.flatMap(heardAs);
	return lines.find((line) => texts.some(tester(line)));
}
