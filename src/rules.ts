// The rules: `allow`, `ask` or `deny` and a pattern per line, where `*` is any text. Of all that match a command line,
// the strictest wins. Pure: the gate decides with it, the server and the page check a text with it.
import { type Command, readShell } from "./shell.ts";

const VERDICTS = ["allow", "ask", "deny"] as const;
export type Verdict = (typeof VERDICTS)[number];
type Rule = { readonly verdict: Verdict; readonly pattern: string };
/** `otherwise`: for a command that no rule matches. `problems`: the numbers of the lines that are no rule. */
export type Rules = {
	readonly rules: readonly Rule[];
	readonly otherwise: Verdict;
	readonly problems: readonly number[];
};
export type Decision = { readonly verdict: Verdict; readonly because: string };

export const DEFAULT_RULES = `# allow, ask or deny, then a command. * is any text. The strictest rule that matches wins.
# "otherwise" is for a command that no rule matches: allow, ask or deny.
otherwise allow

ask sudo *
ask rm -r*
ask rm -R*
ask rm -fr*
ask rm * -r*
ask rm *--recursive*
ask find * -delete*
ask dd *
ask mkfs*
ask diskutil *

# Any text before "push" is there for: git -C folder push
ask git *push* -f*
ask git *push* --force*
ask git *push* --delete*
ask git *push* +*
ask git *reset* --hard*
ask git *clean* -*f*
ask npm publish *

# A shell that reads its commands from a pipe: curl ... | sh
ask sh
ask bash
ask zsh
ask bash <()*
ask zsh <()*

# What could switch these guards off
ask pi-roam *
ask tool pi__control__plugins__switch
ask tool pi__control__plugins__remove
ask tool pi__control__plugins__install
ask tool pi__control__plugins__update
ask tool pi__control__plugins__apply
`;

export function parseRules(text: string): Rules {
	const rules: Rule[] = [];
	const problems: number[] = [];
	let otherwise: Verdict = "allow";
	for (const [index, raw] of text.split("\n").entries()) {
		const line = raw.trim().replace(/\s+/g, " ");
		if (line === "" || line.startsWith("#")) continue;
		const [, word, pattern = ""] = /^(\S+) (.+)$/.exec(line) ?? [];
		const verdict = VERDICTS.find((each) => each === (word === "otherwise" ? pattern : word));
		if (verdict === undefined) problems.push(index + 1);
		else if (word === "otherwise") otherwise = verdict;
		else rules.push({ verdict, pattern });
	}
	return { rules, otherwise, problems };
}

/** Whether `text` is `pattern`: each part between the stars is looked for once, so no pattern is slow. */
function fits(pattern: string, text: string): boolean {
	const [first = "", ...parts] = pattern.split("*");
	const last = parts.pop();
	if (last === undefined) return text === pattern;
	if (!text.startsWith(first)) return false;
	let at = first.length;
	for (const part of parts) {
		const found = text.indexOf(part, at);
		if (found < 0) return false;
		at = found + part.length;
	}
	return text.length - last.length >= at && text.endsWith(last);
}
/** `git push *` also is `git push` alone. */
const matches = (pattern: string, text: string) =>
	fits(pattern, text) || (pattern.endsWith(" *") && fits(pattern.slice(0, -2), text));

const rank = ({ verdict }: Decision) => VERDICTS.indexOf(verdict);
export const strictest = (decisions: readonly Decision[]): Decision | undefined =>
	decisions.reduce<Decision | undefined>((a, b) => (a === undefined || rank(b) > rank(a) ? b : a), undefined);

const because = ({ verdict, pattern }: Rule): Decision => ({ verdict, because: `${verdict} ${pattern}` });

/** What the `tool` rules say of a call of the tool `name`, whatever its arguments. */
export const decideTool = ({ rules }: Rules, name: string): Decision | undefined =>
	strictest(
		rules.filter(({ pattern }) => pattern.startsWith("tool ") && matches(pattern.slice(5), name)).map(because),
	);

const KEYWORDS =
	/^(?:if|then|elif|else|fi|while|until|do|done|esac|coproc|[!{}]|[A-Za-z_]\w*(?:\[[^\]]*\])?\+?=[\s\S]*)$/;
const SHELLS = /^(?:ba|z|da|k|a|fi)?sh$/;
/** Programs that run the command their arguments name. */
const RUNNERS =
	/^(?:sudo|doas|su|env|command|builtin|exec|time|timeout|gtimeout|nohup|nice|ionice|stdbuf|setsid|caffeinate|watch|xargs|parallel|find|fd|ssh|script|trap)$/;
/** So many commands of one line are followed; a longer one is asked about. */
const MAX_COMMANDS = 10_000;
/** A program's name that is only known when it runs. */
const COMPUTED = /[$*?{]|[<>]\(|\[.|.\[/;

/** `words` from the command on: no `if`, `{` or `A=1` before it. None for the head of a loop. */
function plain(words: readonly string[]): readonly string[] {
	const start = words.findIndex((word) => !KEYWORDS.test(word));
	if (start < 0) return [];
	const rest = words.slice(start);
	if (/^(?:for|select|case)$/.test(rest[0]!)) return [];
	return rest[0] === "function" ? plain(rest.slice(2)) : rest;
}

export function decideCommand({ rules, otherwise }: Rules, line: string): Decision {
	const found: Decision[] = [];

	const unclear = (what: string) => found.push({ verdict: "ask", because: what });
	let left = MAX_COMMANDS;

	/**
	 * `isPart`: the rules have judged the command it is an argument of, so `otherwise` doesn't count. `isGuess`: it may be
	 * no command at all, but options of one.
	 */
	const judge = ({ words, input }: Command, isPart: boolean, isGuess = false) => {
		if (left-- === 0) unclear("more commands than the guards follow");
		if (left < 0) return;
		const [name = "", ...args] = isGuess ? words : plain(words);
		if (name === "") return;
		const program = name.slice(name.lastIndexOf("/") + 1).toLowerCase();
		const texts = [name, program].map((first) => [first, ...args].join(" "));
		const hits = rules.filter(({ pattern }) => texts.some((text) => matches(pattern, text))).map(because);
		found.push(...hits);
		if (hits.length === 0 && !isPart) found.push({ verdict: otherwise, because: `otherwise ${otherwise}` });
		if (!isGuess && COMPUTED.test(name) && name !== "[[")
			unclear(`a command whose name is only known when it runs: ${name}`);

		if (program === "eval") run(args.join(" "), isPart);
		if (SHELLS.test(program)) {
			const flag = args.findIndex((arg) => /^-\w*c/.test(arg));
			const script = flag < 0 ? undefined : args.slice(flag + 1).find((arg) => !arg.startsWith("-"));
			for (const text of script === undefined ? input : [script]) run(text, isPart);
		}
		if (RUNNERS.test(program) && !isGuess)
			for (const [index, arg] of args.entries()) {
				judge({ words: args.slice(index), input }, true, true);
				if (/\s/.test(arg)) run(arg, true);
			}
	};
	const run = (text: string, isPart: boolean) => {
		const read = readShell(text);
		if (read.unclear) unclear("a command the guards can't read to its end");
		for (const command of read.commands) judge(command, isPart);
	};

	// With nothing to ask about or deny, nothing can hide.
	if (otherwise === "allow" && rules.every(({ verdict }) => verdict === "allow"))
		return { verdict: "allow", because: "otherwise allow" };
	run(line, false);
	return strictest(found) ?? { verdict: "allow", because: "no command" };
}
