// The rules: `allow`, `ask` or `deny` and a pattern per line, where `*` is any text. Of all that match a command line,
// the strictest wins. Pure: the gate decides with it, the server and the page check a text with it.
import { type Command, type Read, readShell } from "./shell.ts";

const VERDICTS = ["allow", "ask", "deny"] as const;
export type Verdict = (typeof VERDICTS)[number];
/** `line`: where it stands in the text, from 1. */
export type Rule = { readonly verdict: Verdict; readonly pattern: string; readonly line: number };
/** `otherwise`: for a command that no rule matches. `problems`: the numbers of the lines that are no rule. */
export type Rules = {
	readonly rules: readonly Rule[];
	readonly otherwise: Verdict;
	readonly problems: readonly number[];
};
export type Decision = { readonly verdict: Verdict; readonly because: string };

export const DEFAULT_RULES = `# allow, ask or deny, then a command. * is any text. The strictest rule that matches wins.
# "otherwise" is for a command that no rule matches: allow, ask or deny.
# "ask rm * -r*" is also for rm -r x, rm -vrf x and rm x -rf.
otherwise allow

ask sudo *
ask rm * -r*
ask rm * -R*
ask rm *--r*
ask find * -delete*
ask dd *
ask mkfs*
ask diskutil *

# Any text before "push": also git -C folder push, git submodule foreach 'git push'
ask git *push* -f*
ask git *push* --forc*
ask git *push* -d*
ask git *push* --de*
ask git *push* --mirror*
ask git *push* --prune*
ask git *push* +*
ask git *push* :*
ask git *reset* --ha*
ask git *clean* -*f*
ask npm * publish *

# A shell that reads its commands from a pipe (curl ... | sh), also with options: bash -s -- a
ask sh
ask bash
ask zsh
ask dash
ask ksh
ask ash
ask csh
ask tcsh
ask fish
ask sh <()*
ask bash <()*
ask zsh <()*
ask source <()*
ask . <()*

# Throws away edits, stashes, branches, or what is far away. git restore: also --staged, which throws away nothing
ask git checkout * .*
ask git checkout * -- *
ask git checkout * -f*
ask git checkout * --f*
ask git checkout * --pathspec*
ask git restore *
ask git switch * -f*
ask git switch * --f*
ask git switch * --di*
ask git stash drop *
ask git stash clear *
ask git branch * -D*
ask git branch * -f*
ask git branch * --forc*
ask gh repo delete *
ask terraform * destroy *
ask terraform * apply * -destroy*
ask terraform * apply * --destroy*
ask docker * system prune *
ask docker * volume r*
ask docker * volume prune *

# An interpreter whose program comes from curl or wget. python is also python3
ask * | python
ask * | node
ask * | perl
ask * | ruby
ask * | php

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
	const isStricter = (verdict: Verdict) => VERDICTS.indexOf(verdict) > VERDICTS.indexOf(otherwise);
	for (const [index, raw] of text.split("\n").entries()) {
		const line = raw.trim().replace(/\s+/g, " ");
		if (line === "" || line.startsWith("#")) continue;
		const [, word, pattern = ""] = /^(\S+) (.+)$/.exec(line) ?? [];
		const verdict = VERDICTS.find((each) => each === (word === "otherwise" ? pattern : word));
		if (verdict === undefined) problems.push(index + 1);
		else if (word === "otherwise") otherwise = isStricter(verdict) ? verdict : otherwise;
		else rules.push({ verdict, pattern, line: index + 1 });
	}
	return { rules, otherwise, problems };
}

/** `text` with the rule `rule` as its last line. */
export const withRule = (text: string, rule: string): string =>
	`${text}${text === "" || text.endsWith("\n") ? "" : "\n"}${rule}\n`;

/** `text` without its line `line`, counted from 1. */
export const withoutLine = (text: string, line: number): string =>
	text
		.split("\n")
		.filter((_, index) => index !== line - 1)
		.join("\n");

/**
 * Whether `text` is `pattern`: each part between the stars is looked for once, so no pattern is slow. `noWord`: a star
 * between two spaces also is no word, so `rm * -r*` is `rm -r x` too.
 */
function fits(pattern: string, text: string, noWord: boolean): boolean {
	const [first = "", ...parts] = pattern.split("*");
	const last = parts.pop();
	if (last === undefined) return text === pattern;
	if (!text.startsWith(first)) return false;
	let at = first.length;
	const from = (part: string) => (noWord && part.startsWith(" ") && at > 0 && text[at - 1] === " " ? at - 1 : at);
	for (const part of parts) {
		const found = text.indexOf(part, from(part));
		if (found < 0) return false;
		at = found + part.length;
	}
	return text.length - last.length >= from(last) && text.endsWith(last);
}
/** `git push *` also is `git push` alone. */
const matches = (pattern: string, text: string, noWord = false) =>
	fits(pattern, text, noWord) || (pattern.endsWith(" *") && fits(pattern.slice(0, -2), text, noWord));

const rank = ({ verdict }: Decision) => VERDICTS.indexOf(verdict);
export const strictest = (decisions: readonly Decision[]): Decision | undefined =>
	decisions.reduce<Decision | undefined>((a, b) => (a === undefined || rank(b) > rank(a) ? b : a), undefined);

const because = ({ verdict, pattern }: Rule): Decision => ({ verdict, because: `${verdict} ${pattern}` });

/** What the `tool` rules say of a call of the tool `name`, whatever its arguments. */
export const decideTool = ({ rules }: Rules, name: string): Decision | undefined =>
	strictest(
		rules.filter(({ pattern }) => pattern.startsWith("tool ") && matches(pattern.slice(5), name)).map(because),
	);

const ASSIGNMENT = /^([A-Za-z_]\w*)(?:\[[^\]]*\])?\+?=/;
const KEYWORD = /^(?:if|then|elif|else|fi|while|until|do|done|esac|coproc|[!{}])$/;
const HEAD = /^(?:for|select|case|function)$/;
const SHELLS = /^(?:ba|z|da|k|a|fi|c|tc)?sh$/;
const isSyntax = (word = "") => KEYWORD.test(word) || HEAD.test(word);
/** Programs, and words of zsh and fish, that run the command their arguments name. */
const RUNNERS =
	/^(?:and|or|not|begin|always|repeat|noglob|nocorrect|sudo|doas|su|pkexec|run0|env|cross-env|direnv|mise|command|builtin|exec|time|timeout|gtimeout|nohup|nice|ionice|taskset|stdbuf|setsid|caffeinate|flock|watch|xargs|parallel|find|fd|ssh|script|trap|busybox|npx|bunx|pnpx|npm|pnpm|yarn|bun|uv|uvx|poetry|pipx|docker|podman|nix-shell|git)$/;
/** The options before a subcommand that take the next word. */
const BEFORE_SUBCOMMAND: Readonly<Record<string, RegExp>> = {
	git: /^(?:-[Cc]|--(?:git-dir|work-tree|namespace|super-prefix|config-env|attr-source))$/,
	npm: /^(?:-[wC]|--(?:workspace|prefix|registry|tag|otp|access|userconfig|cache|loglevel))$/,
};

/** A shell's options that take the next word; `--emulate` is zsh's, for others just an option. */
const SHELL_TAKES = [/^(?:[-+]\w*[oO]|--rcfile|--init-file)$/, /^(?:[-+]\w*[oO]|--rcfile|--init-file|--emulate)$/];
const STDIN = /^(?:-|\/+dev\/+(?:stdin|fd\/+0)|\/+proc\/+self\/+fd\/+0)$/;

/** What a shell runs, without its options: its script and that one's arguments, nothing when it reads its commands. */
function shellOperands(args: readonly string[], takesNext: RegExp): readonly string[] {
	let at = 0;
	for (; /^[-+]./.test(args[at] ?? "") && args[at] !== "--"; at++) {
		if (/^--(?:version|help)$/.test(args[at]!) || /^-\w*c/.test(args[at]!)) return args;
		if (/^-\w*s/.test(args[at]!)) return [];
		if (takesNext.test(args[at]!)) at++;
	}
	if (args[at] === "-" || args[at] === "--") at++;
	return args.slice(at);
}

/** The options of a shell that take no code and, but for these three, no next word. */
const SHELL_LONG =
	/^--(?:norc|noprofile|posix|login|interactive|verbose|restricted|no-config|private|version|help|rcfile|init-file|emulate)$/;
const SHELL_LONG_TAKES = /^--(?:rcfile|init-file|emulate)$/;

/**
 * Whether the options of a shell are only ones the guards know, each where it usually stands: then `-c` and the word
 * behind it is all the code the arguments hold. Anything else may be code, or move it.
 */
function isPlainShell(program: string, args: readonly string[]): boolean {
	const isFish = program === "fish";
	for (let at = 0; at < args.length; at++) {
		const arg = args[at]!;
		if (!/^[-+]./.test(arg) || arg === "--") return true;
		if (arg.startsWith("--")) {
			if (!SHELL_LONG.test(arg)) return false;
			if (SHELL_LONG_TAKES.test(arg)) at++;
		} else if (/^-[A-Za-z]*c[A-Za-z]*$/.test(arg)) {
			// Fish takes the rest of the word as the code, and more than one `-c`.
			if (isFish) return /^-[ilNPn]*c$/.test(arg) && !args.slice(at + 1).some((later) => later.startsWith("-"));
			return !/o/i.test(arg) && !/^[-+]/.test(args[at + 1] ?? "");
		} else if (!(isFish ? /^-[ilNPnv]+$/ : /^[-+][A-Zabd-z]*$/).test(arg)) return false;
		else if (/o/i.test(arg)) {
			if (!/^[^oO]*[oO]$/.test(arg)) return false;
			at++;
		}
	}
	return true;
}

/** `args` with `-rf` as `-r -f`; with `values`, also `-xf=a` as `-x -f=a`; with `digits`, `-4f` as `-4 -f`. */
const flagsApart = (args: readonly string[], values: boolean, digits = false) =>
	args.flatMap((arg) => {
		if (arg.length < 3 || !arg.startsWith("-")) return [arg];
		const together = digits ? /^-([A-Za-z\d]{2,})([\s\S]*)$/ : /^-([A-Za-z]{2,})([\s\S]*)$/;
		const [, flags = "", value = ""] = together.exec(arg) ?? [];
		if (flags === "" || (value !== "" && !values)) return [arg];
		return [...flags].map((flag, at) => `-${flag}${at + 1 === flags.length ? value : ""}`);
	});

/**
 * The same call in other words, for `ask` and `deny`: no options before a subcommand, `-rf` as `-r -f`. Where a call
 * can be read in several ways, each of them: a new reading stands beside the others, never in the place of one.
 */
function otherWords(program: string, args: readonly string[]): string[] {
	const readings: (readonly string[])[] = [args];
	if (SHELLS.test(program))
		for (const takesNext of SHELL_TAKES) {
			const operands = shellOperands(args, takesNext);
			readings.push(operands);
			if (STDIN.test(operands[0] ?? "")) readings.push([]);
		}
	const takesNext = Object.hasOwn(BEFORE_SUBCOMMAND, program) ? BEFORE_SUBCOMMAND[program] : undefined;
	if (takesNext !== undefined) {
		let at = 0;
		while (args[at]?.startsWith("-")) at += takesNext.test(args[at]!) ? 2 : 1;
		readings.push(args.slice(at));
	}
	// Each reading is the call's end, so its length names it: most are the same, and a long line has thousands of calls.
	const texts = readings
		.filter((words, index) => readings.findIndex(({ length }) => length === words.length) === index)
		.flatMap((words) =>
			words.some((arg) => /^-[A-Za-z\d]{2}/.test(arg))
				? [words, flagsApart(words, false), flagsApart(words, true), flagsApart(words, true, true)]
				: [words],
		);
	// Git takes a long option by its first letters.
	const whole = (arg: string) => GIT_LONG.find((long) => arg.length > 2 && long.startsWith(arg)) ?? arg;
	return [...texts, ...(program === "git" ? texts.map((words) => words.map(whole)) : [])].map((words) =>
		[program, ...words].join(" "),
	);
}
const GIT_LONG = ["--mirror", "--prune", "--hard"];

/**
 * Per interpreter: the option that holds its program (or names a module), and the options that take the next word. Its
 * other short options take none.
 */
const INTERPRETERS: Readonly<Record<string, readonly [RegExp, RegExp]>> = {
	python: [/^-[A-Za-z]*[cm]/, /^-[A-VYZa-z]*[WX]$/],
	node: [/^(?:-[a-z]*[ep]|--(?:eval|print)(?:=.*)?)$/s, /^(?:-[rC]|--(?:require|import|loader|conditions))$/],
	perl: [/^-(?![MI])\w*[eE]/, /^-[a-ln-zA-HJ-LN-Z]*I$/],
	ruby: [/^-(?![rI])\w*e/, /^-[A-BDF-HJ-Za-qs-z]*[rICE]$/],
	php: [/^(?:-r|--run)/, /^-[dcz]$/],
};

/** Long options that take no next word. Behind any other the program may be the next word or the one after. */
const LONG_ALONE =
	/=|^--(?:no-.*|version|help|check|test|watch|inspect|inspect-brk|expose-gc|enable-source-maps|preserve-symlinks|trace-(?:warnings|uncaught|deprecation)|experimental-(?:strip-types|transform-types|vm-modules))$/s;

/**
 * What runs a download, for `ask` and `deny`: `sh` or `curl | python`, when `program` takes its program from its input, a
 * substitution or a file that `fetched`, the words of the line's `curl` and `wget` calls so far, names.
 */
function runsDownload(program: string, { words, input }: Pick<Command, "words" | "input">, fetched: string): string[] {
	if (fetched === "") return [];
	const [, name = ""] = /^([a-z]+?)[\d.]*$/.exec(program) ?? [];
	const [holdsCode, takesNext] = Object.hasOwn(INTERPRETERS, name) ? INTERPRETERS[name]! : [/^-\w*c/, SHELL_TAKES[1]!];
	const isShell = SHELLS.test(program);
	const text = isShell ? program : Object.hasOwn(INTERPRETERS, name) ? `curl | ${name}` : undefined;
	if (text === undefined) return [];
	let at = 1;
	for (; (isShell ? /^[-+]./ : /^-./).test(words[at] ?? "") && words[at] !== "--"; at++) {
		if (holdsCode.test(words[at]!)) return `${words[at]} ${words[at + 1]}`.includes("$()") ? [text] : [];
		if (takesNext.test(words[at]!)) at++;
		else if (!isShell && words[at]!.startsWith("--") && !LONG_ALONE.test(words[at]!)) return [text];
	}
	if (words[at] === "--") at++;
	const script = words[at] ?? "-";
	const runs = STDIN.test(script)
		? input.length === 0 || input.some((one) => one.includes("$()"))
		: script.startsWith("<()") || fetched.includes(script.slice(script.lastIndexOf("/") + 1));
	return runs ? [text] : [];
}

/** Whether `xargs` or `parallel` with `args` takes from its input a command, or the text a shell or interpreter runs. */
function runsInput(program: string, args: readonly string[]): boolean {
	const isBefore = (arg: string) => /^(?:-|\w+=|[\d.]+[smhd]?$)/.test(arg);
	const nameOf = (arg = "") => arg.slice(arg.lastIndexOf("/") + 1).toLowerCase();
	const takesCode = (at: number) =>
		args.slice(0, at).some((arg) => {
			const name = nameOf(arg);
			const holdsCode = SHELLS.test(name) ? /^-\w*c/ : INTERPRETERS[/^([a-z]+?)[\d.]*$/.exec(name)?.[1] ?? ""]?.[0];
			return holdsCode?.test(args[at]!) && /^(?:-\w{1,5}|--\w+)$/.test(args[at]!);
		});
	const flag = args.findIndex((arg) => /^(?:-I|--replace=)/.test(arg));
	if (flag < 0) {
		const last = args.findLastIndex((arg) => !isBefore(arg));
		if (last < 0) return program === "parallel";
		const name = nameOf(args[last]);
		return RUNNERS.test(name) || SHELLS.test(name) || takesCode(args.length - 1);
	}
	const mark = args[flag] === "-I" ? (args[flag + 1] ?? "") : args[flag]!.replace(/^(?:-I|--replace=)/, "");
	const first = flag + (args[flag] === "-I" ? 2 : 1);
	return args.some((arg, at) => {
		if (at < first || mark === "" || !arg.includes(mark)) return false;
		if (arg === mark && takesCode(at - 1)) return true;
		const before = args.slice(first, at).findLast((one) => !isBefore(one));
		return before === undefined
			? !isBefore(arg)
			: /^(?:env|command|exec|nice|nohup|time|timeout)$/.test(nameOf(before));
	});
}

/** Variables whose substitutions a shell runs. */
const EXPANDED = /^(?:BASH_ENV|ENV|PS[0-4])\+?=([\s\S]*)$/;
/** Variables that name a command git, a pager or bash runs, and those that give git other settings or programs. */
const RUN_BY_GIT = /^(?:GIT_\w+|PAGER|EDITOR|VISUAL|PROMPT_COMMAND)\+?=([\s\S]*)$/;
const SETS_GIT =
	/^GIT_(?:CONFIG_(?:PARAMETERS|COUNT|KEY|VALUE)|EXEC_PATH|CONFIG(?:_GLOBAL|_SYSTEM)?\+?=(?!(?:\/dev\/null)?$))/;

/** Where git looks for its settings. */
const HOME_OF_GIT = /^(?:HOME|XDG_CONFIG_HOME)\+?=(?!(?:\/dev\/null)?$)/;

/** Where a git command starts, behind the options before it. */
function subcommandAt(args: readonly string[]): number {
	let at = 0;
	while (args[at]?.startsWith("-")) at += BEFORE_SUBCOMMAND.git!.test(args[at]!) ? 2 : 1;
	return at;
}

/** What git may run that a line doesn't show: a name the shell makes, an alias, a program from elsewhere. */
function hiddenInGit(args: readonly string[]): string | undefined {
	if (/[$`*?{]/.test(args[subcommandAt(args)] ?? "")) return "a git command that is only known when it runs";
	const start = subcommandAt(args);
	if (args[start] === "config" && !args.some((arg) => /^(?:get|list|unset|-l|--(?:get|list|unset).*)$/.test(arg))) {
		const operands = args
			.slice(start + 1)
			.filter((arg, at, all) => !/^-/.test(arg) && !/^(?:-f|--file)$/.test(all[at - 1] ?? ""));
		if (operands.slice(0, -1).some((arg) => /[$`]/.test(arg))) return "a git setting that is only known when it runs";
	}
	for (const [index, word] of args.entries()) {
		// `git clone --config=a.b=c`, also `--conf=`, is `-c a.b=c`.
		const arg = word.replace(/^--c(?:o(?:n(?:f(?:ig?)?)?)?)?=/, "-c");
		if (/^(?:-c|--config-env=)?alias\./i.test(arg)) return "a git alias";
		if (/^--exec-path=|ext::/.test(arg)) return "git with a program of its own";
		if (/^(?:-c)?include(?:if\..*)?\.path(?:=|$)/is.test(arg)) return "other settings for git";
		const fromVariable = args[index - 1] === "--config-env" ? arg : /^--config-env=(.*)$/s.exec(arg)?.[1];
		if (fromVariable !== undefined && !/^user\./i.test(fromVariable))
			return "a git setting that is only known when it runs";
		const isNext = /^(?:-[A-Za-z]*c|--c(?:o(?:n(?:f(?:ig?)?)?)?)?)$/.test(args[index - 1] ?? "");
		const setting = isNext ? arg : /^-c./.test(arg) ? arg.slice(2) : "";
		if ((index < start || args[start] === "clone") && /^[^=]*[$`]/.test(setting))
			return "a git setting that is only known when it runs";
		if (/=.*\$/s.test(setting) && !/^user\./i.test(setting)) return "a git setting that is only known when it runs";
	}
	return undefined;
}

/** The arguments of git without the texts of `-m`, which nothing runs. */
function withoutMessages(args: readonly string[]): readonly string[] {
	const start = subcommandAt(args);
	if (!/^(?:commit|tag|merge|stash|notes)$/.test(args[start] ?? "")) return args;
	return args.filter(
		(arg, index) =>
			index <= start ||
			(!/^(?:-[A-Za-z]*m|--message)$/.test(args[index - 1] ?? "") && !/^(?:-[A-Za-z]*m.|--message=)/s.test(arg)),
	);
}

/** The texts one argument may hand a shell: all of it, the value of `--exec=…`, or of `-x…`. `!` is git's for a shell. */
function textsIn(arg: string): string[] {
	if (!/\s|^-/.test(arg)) return [];
	const [, flags = ""] = /^-([A-Za-z\d]{1,20})/.exec(arg) ?? [];
	const texts = [
		arg,
		arg.replace(/^[^\s=]*=/, ""),
		arg.replace(/^--[^\s=]*=[^\s=]*=/, ""),
		...[...flags].map((_, index) => arg.slice(index + 2)),
	];
	return [...new Set(texts.map((text) => text.replace(/^!/, "")))];
}

/** So many commands of one line are followed, and so many letters of them read; a longer one is asked about. */
const MAX_COMMANDS = 10_000;
const MAX_LETTERS = 10_000_000;
/** A program's name that is only known when it runs. */
const COMPUTED = /[$*?{]|[<>]\(|\[.|.\[/;

/** `words` from the command on: no `if`, `{` or `A=1` before it. None for the head of a loop. */
function plain(words: readonly string[]): readonly string[] {
	const start = words.findIndex((word) => !KEYWORD.test(word) && !ASSIGNMENT.test(word));
	if (start < 0) return [];
	const rest = words.slice(start);
	if (!HEAD.test(rest[0]!)) return rest;
	if (rest[0] === "function") return plain(rest.slice(2));
	return rest[0] !== "case" && rest[2] === "do" ? plain(rest.slice(3)) : [];
}

/**
 * Where a word that looks like the shell's own is a program's name: it is quoted (`'{' x`), or an assignment stands
 * before it. -1 without one.
 */
function namedLikeSyntax(words: readonly string[], bare: readonly number[]): number {
	let isAssigned = false;
	for (const [index, word] of words.entries()) {
		const [, variable] = ASSIGNMENT.exec(word) ?? [];
		if (variable !== undefined) {
			if (bare[index]! <= variable.length) return index;
			isAssigned = true;
		} else if (!KEYWORD.test(word) && !HEAD.test(word)) return -1;
		else if (isAssigned || bare[index] !== Number.POSITIVE_INFINITY) return index;
		else if (HEAD.test(word)) return -1;
	}
	return -1;
}

/** What a terminal does with a control character, but for a line's end, C-c and C-u: it changes what stands there. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is looked for.
const EDITS = /[\x00-\x02\x04-\x09\x0b-\x14\x16-\x1f\x7f]/;

const OLD_COMMAND = "an old command that the shell may bring back: the guards can't see which";
/** Quoted texts, over lines and within one: a comment's `'` opens none. */
const QUOTED = [
	/\\.|\$'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|'[^']*'/gs,
	/\\.|\$'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|'[^'\n]*'/g,
];
/** Whether a typed text has a shell's history signs, `!!`, `!$`, `!-2`, `!rm` or `^old^new`, not in single quotes. */
const recalls = (text: string) =>
	/^\^/m.test(text) ||
	QUOTED.some((quoted) =>
		/![^\s=;"'()|&<>]/.test(text.replace(quoted, (each) => (each.startsWith('"') ? each : " "))),
	);

/** `isTyped`: `line` is what a terminal gets, keys as control characters. */
export function decideCommand({ rules, otherwise }: Rules, line: string, isTyped = false): Decision {
	const found: Decision[] = [];

	const unclear = (what: string) => found.push({ verdict: "ask", because: what });
	let left = MAX_COMMANDS;
	let letters = MAX_LETTERS;
	let fetched = "";
	let isElsewhere = false;
	/** Whether so many letters may still be read; the first that may not makes the line a question. */
	const mayRead = (length: number) => {
		if (left < 0) return false;
		letters -= length;
		if (left-- > 0 && letters >= 0) return true;
		left = -1;
		unclear("a line too long for the guards to follow");
		return false;
	};

	/**
	 * `isPart`: the rules have judged the command it is an argument of, so `otherwise` doesn't count. `as` a "guess" it may
	 * be no command at all, but options of one; "named", its first word is a program, whatever it looks like.
	 */
	const judge = (
		{ words, bare, input }: Omit<Command, "bare"> & Partial<Command>,
		isPart: boolean,
		as?: "guess" | "named",
	) => {
		const isGuess = as === "guess";
		if (!mayRead(words.reduce((sum, word) => sum + word.length + 1, 0))) return;
		if (!isGuess)
			for (const word of words) {
				if (SETS_GIT.test(word)) unclear("other settings for git");
				if (HOME_OF_GIT.test(word)) isElsewhere = true;
				for (const text of textsIn(RUN_BY_GIT.exec(word)?.[1] ?? "")) run(text, true);
				run(EXPANDED.exec(word)?.[1] ?? "", true, "body");
			}
		// `coproc a { b; }` runs b, and `coproc a '{' b` runs a: the words don't tell, so both are judged.
		const named = as === undefined && bare !== undefined ? namedLikeSyntax(words, bare) : -1;
		if (named >= 0) judge({ words: words.slice(named), input }, isPart, "named");
		const coproc = as !== undefined ? -1 : words.indexOf("coproc");
		if (coproc >= 0 && isSyntax(words[coproc + 2])) judge({ words: words.slice(coproc + 2), input }, true);
		const [name = "", ...args] = as === undefined ? plain(words) : words;
		if (name === "") return;
		if (!isGuess) {
			// Zsh: `{ a } always { b }`, `if [[ a ]] b`, and `=a` for the program a.
			const end = words.findIndex(
				(word, at) => (word === "}" && bare?.[at] === Number.POSITIVE_INFINITY) || word === "]]",
			);
			if (end >= 0 && end + 1 < words.length)
				judge({ words: words.slice(end + 1), ...(bare && { bare: bare.slice(end + 1) }), input }, true);
			if (/^=./.test(name)) judge({ words: [name.slice(1), ...args], input }, true);
		}
		const program = name.slice(name.lastIndexOf("/") + 1).toLowerCase();
		const texts = [...new Set([name, program])].map((first) => [first, ...args].join(" "));
		const plainly = rules.filter(({ pattern }) => texts.some((text) => matches(pattern, text)));
		if (plainly.length === 0 && !isPart) found.push({ verdict: otherwise, because: `otherwise ${otherwise}` });
		// Read more finely, a call may only get stricter: no `allow`, and `otherwise` stands.
		const closely = [
			...new Set([
				...texts,
				...otherWords(program, args),
				...runsDownload(program, { words: [name, ...args], input }, fetched),
			]),
		];
		const strict = rules.filter(
			({ verdict, pattern }) => verdict !== "allow" && closely.some((text) => matches(pattern, text, true)),
		);
		found.push(...[...plainly, ...strict].map(because));
		if (!isGuess && COMPUTED.test(name) && name !== "[[")
			unclear(`a command whose name is only known when it runs: ${name}`);

		if (program === "eval") {
			run(args.join(" "), isPart);
			if (/^--?$/.test(args[0] ?? "")) run(args.slice(1).join(" "), isPart);
		}
		if (SHELLS.test(program)) {
			const flag = args.findIndex((arg) => /^-\w*c/.test(arg));
			const script = flag < 0 ? undefined : args.slice(flag + 1).find((arg) => !arg.startsWith("-"));
			for (const text of script === undefined ? input : [script]) run(text, isPart);
			if (!isPlainShell(program, args)) {
				unclear("a shell with options the guards don't know");
				for (const arg of args) for (const text of new Set([arg, ...textsIn(arg)])) run(text, true);
			}
		}
		if (/^(?:xargs|parallel)$/.test(program) && runsInput(program, args)) unclear("a command that a pipe brings");
		const hidden = program === "git" ? hiddenInGit(args) : undefined;
		if (hidden !== undefined) unclear(hidden);
		if (program === "git" && isElsewhere) unclear("other settings for git");
		if (RUNNERS.test(program) && !isGuess) {
			const parts = program === "git" ? withoutMessages(args) : args;
			for (const [index, arg] of parts.entries()) {
				judge({ words: parts.slice(index), input }, true, "guess");
				for (const text of textsIn(arg)) run(text, true);
				if (left < 0) break;
			}
		}
		if (!isGuess && words.some((word) => /(?:^|\/)(?:curl|wget)$/i.test(word))) fetched += ` ${words.join(" ")}`;
	};
	const run = (text: string, isPart: boolean, as?: "body") => {
		if (text !== line && !mayRead(text.length)) return;
		let read: Read;
		try {
			read = readShell(text, as);
		} catch (error) {
			if (!(error instanceof RangeError)) throw error;
			unclear("brackets too deep for the guards to follow");
			return;
		}
		if (read.unclear) unclear("a command the guards can't read to its end");
		for (const command of read.commands) judge(command, isPart);
	};

	/** C-c drops what was typed, C-u the line it stands on. What C-u drops is judged too: C-y brings it back. */
	const type = (text: string) => {
		for (const typed of text.split("\x03")) {
			const kept = typed
				.split("\n")
				.map((each) => each.slice(each.lastIndexOf("\x15") + 1))
				.join("\n");
			for (const script of new Set([kept, ...typed.split("\x15")])) {
				if (recalls(script)) unclear(OLD_COMMAND);
				const lines = script.split("\n");
				for (const [index, each] of lines.entries()) {
					if (!EDITS.test(each)) continue;
					// Keys alone, as in a menu, are a command that no rule matches, until Enter or C-o runs what they brought.
					if (/[^\s\p{Cc}]/u.test(each)) unclear("a line that keys change, which the guards can't follow");
					else {
						found.push({ verdict: otherwise, because: `otherwise ${otherwise}` });
						if (index < lines.length - 1 || each.slice(1).includes("\x0f")) unclear(OLD_COMMAND);
					}
				}
				run(script.replaceAll("\t", " ").replace(new RegExp(EDITS, "g"), ""), false);
			}
		}
		if (found.length === 0 && text !== "") found.push({ verdict: otherwise, because: `otherwise ${otherwise}` });
	};

	// With nothing to ask about or deny, nothing can hide.
	if (otherwise === "allow" && rules.every(({ verdict }) => verdict === "allow"))
		return { verdict: "allow", because: "otherwise allow" };
	if (isTyped) type(line);
	else run(line, false);
	return strictest(found) ?? { verdict: "allow", because: "no command" };
}
