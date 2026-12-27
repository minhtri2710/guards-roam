// Reads a shell command line as bash splits it, far enough to say which commands it runs and with which words: quotes,
// chains, groups, substitutions, here-documents. It expands nothing: `$X` stays `$X`. What it can't follow is `unclear`.

/**
 * `words` without quotes and redirections; `bare`: how many letters each has before its first quote or backslash, all of
 * them without one; `input`: the here-documents and here-strings it reads.
 */
export type Command = { readonly words: string[]; readonly bare: number[]; readonly input: string[] };
export type Read = { readonly commands: readonly Command[]; readonly unclear: boolean };

type HereDocument = { readonly command: Command; readonly end: string; readonly tabs: boolean; readonly raw: boolean };

/** What `$'\n'` and the like stand for. The others (`$'\x72'`) can spell anything, so a text with one is unclear. */
const ESCAPES: Readonly<Record<string, string>> = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"' };

/** Reads `text` as a script, or as the `body` of a here-document, where only substitutions run. */
export function readShell(text: string, as: "script" | "body" = "script"): Read {
	const commands: Command[] = [];
	let unclear = false;
	let at = 0;

	const inner = (script: string, how: "script" | "body" = "script") => {
		const read = readShell(script, how);
		commands.push(...read.commands);
		unclear ||= read.unclear;
	};

	/** From behind a backtick to behind the next one. `inQuotes`: between double quotes, where `\"` is a quote too. */
	const backticks = (inQuotes: boolean) => {
		let script = "";
		for (; at < text.length && text[at] !== "`"; at++) {
			if (text[at] === "\\" && (inQuotes ? /[\\$`"]/ : /[\\$`]/).test(text[at + 1] ?? "")) at++;
			script += text[at];
		}
		if (text[at++] !== "`") unclear = true;
		inner(script);
	};

	/** What a `$` or a backtick just read stands for, as a word shows it. */
	const substitution = (mark: string, inQuotes = false): string => {
		if (mark === "`") backticks(inQuotes);
		else if (text[at] !== "(") return mark;
		else {
			at++;
			script(true, text[at] === "(");
		}
		return "$()";
	};

	/** Text between double quotes, from behind the first to behind the last; a body ends with its text. */
	const quoted = (): string => {
		let word = "";
		while (at < text.length) {
			const c = text[at++]!;
			if (c === '"' && as === "script") return word;
			if (c === "\\" && /[\\$`"\n]/.test(text[at] ?? "")) {
				const next = text[at++]!;
				if (next !== "\n") word += next;
			} else word += c === "$" || c === "`" ? substitution(c, as === "script") : c;
		}
		if (as === "script") unclear = true;
		return word;
	};

	/** The lines after the current one that the here-documents of that line take. */
	const bodies = (documents: readonly HereDocument[]) => {
		for (const { command, end, tabs, raw } of documents) {
			const lines: string[] = [];
			for (;;) {
				if (at >= text.length) {
					unclear = true;
					break;
				}
				const stop = text.indexOf("\n", at);
				const line = text.slice(at, stop < 0 ? text.length : stop);
				at = stop < 0 ? text.length : stop + 1;
				if ((tabs ? line.replace(/^\t+/, "") : line) === end) break;
				lines.push(line);
			}
			const body = lines.join("\n");
			command.input.push(body);
			if (!raw) inner(body, "body");
		}
	};

	/** Commands up to the end of the text or, `nested`, to behind the `)` that closes them. `sums`: `((` begins it. */
	const script = (nested: boolean, sums = false): void => {
		let command: Command = { words: [], bare: [], input: [] };
		let word: string | undefined;
		/** The command's words and the current one with the escapes of `$'…'` as written. */
		let written: string[] = [];
		let raw = "";
		let isQuoted = false;
		let bare = 0;
		/** What the next word is, when it is none of the command's. */
		let next: "target" | "string" | "document" | "tabbed document" | undefined;
		let documents: HereDocument[] = [];

		const endWord = () => {
			if (word === undefined) return;
			if (next === undefined) {
				command.words.push(word);
				command.bare.push(isQuoted ? bare : Number.POSITIVE_INFINITY);
				written.push(raw);
			} else if (next === "string") command.input.push(...new Set([word, raw]));
			else if (next !== "target")
				documents.push({ command, end: word, tabs: next === "tabbed document", raw: isQuoted });
			word = next = undefined;
			raw = "";
			isQuoted = false;
		};
		const endCommand = () => {
			endWord();
			// The `)` of its arms looks like the one that closes the substitution.
			if (nested && command.words.includes("case")) unclear = true;
			if (command.words.length > 0 || command.input.length > 0 || documents.some((one) => one.command === command))
				commands.push(command);
			if (written.some((one, index) => one !== command.words[index]))
				commands.push({ words: written, bare: command.bare, input: command.input });
			command = { words: [], bare: [], input: [] };
			written = [];
		};
		const add = (more: string, quotes = false, asWritten = more) => {
			if (quotes && !isQuoted) bare = (word ?? "").length;
			word = (word ?? "") + more;
			raw += asWritten;
			isQuoted ||= quotes;
		};

		while (at < text.length) {
			const c = text[at++]!;
			if (c === "\\") {
				const escaped = text[at++] ?? "";
				if (escaped !== "\n") add(escaped, true);
			} else if (c === "'") {
				const end = text.indexOf("'", at);
				if (end < 0) unclear = true;
				add(text.slice(at, end < 0 ? text.length : end), true);
				at = end < 0 ? text.length : end + 1;
			} else if (c === '"' || (c === "$" && text[at] === '"')) {
				if (c === "$") at++;
				add("", true);
				add(quoted());
			} else if (c === "$" && text[at] === "'") {
				const [whole = "", inside = ""] = /^'((?:[^\\']|\\[\s\S])*)'/.exec(text.slice(at)) ?? [];
				if (whole === "" || inside.includes("\\")) unclear = true;
				at = whole === "" ? text.length : at + whole.length;
				add(
					inside.replace(/\\([\s\S])/g, (_, mark: string) => ESCAPES[mark] ?? ""),
					true,
					inside,
				);
			} else if (c === "$" || c === "`") add(substitution(c));
			else if (c === "#" && word === undefined) {
				const end = text.indexOf("\n", at);
				at = end < 0 ? text.length : end;
			} else if ((c === "<" || c === ">") && text[at] === "(") {
				at++;
				script(true);
				add(`${c}()`);
			} else if (c === "<" || c === ">" || (c === "&" && text[at] === ">")) {
				if (word !== undefined && /^\d+$/.test(word) && !isQuoted) {
					word = undefined;
					raw = "";
				}
				endWord();
				const [sign] = /^(?:<<<|<<-|<<|<&|<>|&>>|&>|>>|>&|>\||<|>)/.exec(text.slice(at - 1, at + 2))!;
				at += sign.length - 1;
				if (sign === "<<<") next = "string";
				else if (!sign.startsWith("<<")) next = "target";
				else if (sums) unclear = true;
				else next = sign === "<<" ? "document" : "tabbed document";
			} else if (c === "\n") {
				endCommand();
				bodies(documents);
				documents = [];
			} else if (c === ";" || c === "&" || c === "|") endCommand();
			else if (c === "(") {
				endCommand();
				script(true, sums || text[at] === "(");
			} else if (c === ")") {
				endCommand();
				if (!nested) continue;
				if (documents.length > 0) unclear = true;
				return;
			} else if (c === " " || c === "\t") endWord();
			else add(c);
		}
		endCommand();
		if (nested || documents.length > 0) unclear = true;
	};

	if (as === "body") quoted();
	else script(false);
	return { commands, unclear };
}
