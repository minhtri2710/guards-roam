/**
 * Where a path leads, and what a change or a read there means. It touches no disk: what stands on the machine that the
 * command runs on is given to it as `Facts`, and what it still has to know is noted in `wanted`.
 *
 * Made from paths.ts of pi-guards (MIT, Copyright (c) 2026 Tri Tran).
 */
import { basename, dirname, join, resolve } from "node:path/posix";
import { DISK, GRANTS, HOME_CONFIG, METADATA, SYSTEM_FILE } from "./reasons.ts";

/** macOS takes names of any case for one file; elsewhere this only makes more of them alike. */
export const folded = (text: string) => text.toLowerCase();
const same = (a: string, b: string) => a.length === b.length && folded(a) === folded(b);
const within = (parent: string, path: string) =>
	same(parent, path.slice(0, parent.length)) &&
	(path.length === parent.length || parent.endsWith("/") || path[parent.length] === "/");

/** What stands at a path: a folder, anything else that is no link, the text of a link, nothing, or what may not be seen. */
export type Found = "folder" | "file" | "nothing" | "closed" | { readonly link: string };
/** What is known of the machine a command runs on. `at` holds what stands at each path looked up so far. */
export type Facts = {
	readonly cwd: string;
	readonly home: string | undefined;
	readonly temps: readonly string[];
	readonly at: ReadonlyMap<string, Found>;
};

/** Tells whether a text is "pattern", where "*" stands for any text: each literal part is found once, left to right. */
export function matcher(pattern: string): (text: string) => boolean {
	const parts = pattern.split("*"),
		first = parts.shift()!,
		last = parts.pop();
	if (last === undefined) return (text) => text === pattern;
	return (text) => {
		const end = text.length - last.length;
		if (end < first.length || !text.startsWith(first) || !text.endsWith(last)) return false;
		let at = first.length;
		for (const part of parts) {
			const found = text.indexOf(part, at);
			if (found < 0) return false;
			at = found + part.length;
		}
		return at <= end;
	};
}
/** Longer than any system opens. */
export const MAX_PATH = 4096;
const MAX_LINKS = 40;
const DEVICE = /^\/dev\//;
const STREAM = /^\/dev\/(?:null|zero|full|u?random|std(?:in|out|err)|tty\w*|fd\/\d+)$/;
// /var/folders holds each user's temp and cache directories, not system files.
const SYSTEM =
	/^\/(?:etc|bin|sbin|usr|opt|var(?!\/folders\/)|boot|lib\w*|System|Library|Applications|private\/(?:etc|var(?!\/folders\/)))(?:\/|$)/i;
const STARTUP = /^\/Library\/(?:LaunchAgents|LaunchDaemons|StartupItems)(?:\/|$)/i;
const VCS = [".git", ".jj", ".hg"];
/** Folders agents read their settings and rules from, in a project or at home. */
const AGENT_FOLDERS = [".pi", ".claude", ".codex"];
/** A checkout that only lives under such a folder, .pi/worktrees/<host>/<name>/ or .claude/worktrees/<name>/: project files. */
const WORKTREE = /(^|\/)(?:\.pi\/worktrees\/[a-z0-9][^/]*|\.claude\/worktrees)\/[a-z0-9][^/]*\/(?=[^/])/gi;
const METADATA_NAME = /(?:^|\/)\.(?:git|jj|hg|pi|claude|codex)(?:\/|$)/i;
const namesMetadata = (path: string) => METADATA_NAME.test(path.replace(WORKTREE, "$1"));
/** What Pi itself keeps at home: its settings, sign-ins and the store that Guards' own settings are in. */
const PI_HOME = ["/.pi/agent", "/.config/pi", "/.local/share/pi", "/Library/Application Support/Pi"];
/** Folders of the system that people put projects in. */
const SYSTEM_PROJECT = /^\/(?:opt|srv|var|private\/var|usr\/(?:local\/)?src)\/[^/]+/i;

/**
 * What a path is to the user. "inside" is in the project, "project" the project itself, "above" a folder that holds the
 * project or home, "home" the home folder, "temp" in a temp folder and "temp folder" such a folder itself.
 */
type Place =
	| "inside"
	| "project"
	| "above"
	| "home"
	| "temp"
	| "temp folder"
	| "stream"
	| "device"
	| "system"
	| "grants"
	| "metadata"
	| "home config"
	| "outside"
	| "unknown";
/** The places whose files steer the system, the user's tools or Pi: a change to one always asks. */
export const PROTECTED: Readonly<Partial<Record<Place, string>>> = {
	device: DISK,
	system: SYSTEM_FILE,
	grants: GRANTS,
	metadata: METADATA,
	"home config": HOME_CONFIG,
};

/** How many characters that are only looked at, as those of a path, cost as much as one of a script that is read. */
const LOOKED_AT = 15;
/** Where a path leads: "real" with its links followed, "named" as it is spelled out. Either is undefined when it cannot be told. */
type Led = { real: string | undefined; named: string | undefined };
/**
 * The file system as one check sees it: each name is looked up once, however often a text repeats it. It also holds what
 * the check may still spend, as each file of a short text can lie in a very long folder.
 */
export class Files {
	/** Characters that may still be read. Once it is spent, no path can be told. */
	left = Infinity;
	/** The paths it had no fact of. Each was taken for a folder, so that what lies below it is asked for too. */
	readonly wanted = new Set<string>();
	/** What was asked for, by the folder it was seen from. */
	readonly #asked = new Map<string, Map<string, Led>>();
	readonly #tracked = new Map<string, boolean>();
	readonly #gone = new Set<string>();
	readonly #places = new Map<string, Place>();
	readonly #facts: Facts;
	readonly project: string;
	readonly home: string | undefined;
	readonly temps: readonly string[];

	constructor(facts: Facts) {
		this.#facts = facts;
		this.project = this.real(facts.cwd) ?? facts.cwd;
		this.home = facts.home ? this.real(facts.home) : undefined;
		this.temps = facts.temps.flatMap((path) => {
			const real = this.real(path);
			return real && real !== "/" ? [real] : [];
		});
	}

	/** Takes the cost of so many characters, and tells whether it could be paid. */
	spend(read: number, lookedAt = 0): boolean {
		this.left -= read + lookedAt / LOOKED_AT;
		return this.left > 0;
	}
	#look(path: string): Found {
		if (this.#gone.has(path)) return "nothing";
		const found = this.#facts.at.get(path);
		if (found !== undefined) return found;
		this.wanted.add(path);
		return "folder";
	}
	/**
	 * The real path of one that is absolute or seen from the real folder "dir", its links followed as the system does, one
	 * to nothing included; what does not exist is kept as written. Undefined when it cannot be told: no folder is known, a
	 * loop of links, or no permission.
	 */
	real(path: string, dir?: string): string | undefined {
		return this.find(path, dir).real;
	}
	find(path: string, dir?: string): Led {
		const from = path.startsWith("/") ? "/" : dir;
		if (path.length > MAX_PATH || from === undefined) return { real: undefined, named: undefined };
		let asked = this.#asked.get(from);
		if (!asked) {
			asked = new Map();
			this.#asked.set(from, asked);
		}
		let found = asked.get(path);
		if (!found) {
			found = this.#follow(path, from);
			asked.set(path, found);
		}
		return found;
	}
	#follow(path: string, from: string): Led {
		const names = path.split("/").reverse();
		// "missing" counts the names behind the last that exists: nothing stands in a folder that is not there.
		let at = from,
			links = 0,
			missing = 0;
		const lost = () => ({ real: undefined, named: this.left > 0 ? resolve(from, path) : undefined });
		while (names.length) {
			const name = names.pop()!;
			if (!name || name === ".") continue;
			if (name === "..") {
				if (!this.spend(0, at.length)) return lost();
				at = dirname(at);
				if (missing) missing--;
				continue;
			}
			const next = at === "/" ? `/${name}` : `${at}/${name}`;
			if (!missing && !this.spend(0, next.length)) return lost();
			const found = missing ? "nothing" : this.#look(next);
			if (found === "closed") return lost();
			if (typeof found === "string") {
				at = next;
				if (found === "nothing") missing++;
				continue;
			}
			if (++links > MAX_LINKS) return lost();
			if (found.link.startsWith("/")) at = "/";
			names.push(...found.link.split("/").reverse());
		}
		if (at.length > MAX_PATH) return lost();
		if (missing) {
			if (missing > 1 && !this.spend(0, at.length)) return lost();
			this.#gone.add(at);
		}
		return { real: at, named: links ? resolve(from, path) : at };
	}
	exists(real: string): boolean {
		return real === "/" || !/^(?:nothing|closed)$/.test(String(this.#look(real)));
	}
	/** Of a real path, which holds no link but one that leads nowhere. */
	isFolder(real: string): boolean {
		return real === "/" || this.#look(real) === "folder";
	}
	/** Whether a repository holds the file, so that git can give it back. */
	inRepository(real: string): boolean {
		const folder = dirname(real);
		const known = this.#tracked.get(folder);
		if (known !== undefined) return known;
		let tracked = false;
		// All of them are looked up, also above the first that is there: else each folder would take a question of its own.
		for (let dir = folder; ; dir = dirname(dir)) {
			for (const name of VCS) if (this.exists(join(dir, name))) tracked = true;
			if (dir === dirname(dir) || !this.spend(0, dir.length)) break;
		}
		this.#tracked.set(folder, tracked);
		return tracked;
	}

	/** What the real path is, whether anything stands there or not. */
	place(real: string | undefined): Place {
		if (real === undefined) return "unknown";
		let place = this.#places.get(real);
		if (!place) {
			place = this.#placeOf(real);
			this.#places.set(real, place);
		}
		return place;
	}
	#placeOf(real: string): Place {
		const { home, project } = this;
		if (STREAM.test(real)) return "stream";
		const inside = within(project, real);
		if (this.#piHome().some((folder) => within(folder, real) && !within(folder, project))) return "grants";
		if (home && within(home, real) && STARTUP.test(real.slice(home.length))) return "system";
		if (DEVICE.test(real)) return "device";
		if (SYSTEM.test(real) && !(inside && SYSTEM_PROJECT.test(project))) return "system";
		// A project that lives under a dot folder is no metadata itself.
		if (namesMetadata(inside ? real.slice(project.length) : real)) return "metadata";
		if (
			home &&
			within(home, real) &&
			/^\/\.(?!cache\/)/.test(real.slice(home.length)) &&
			!(inside && this.#ownsConfig())
		)
			return "home config";
		if (same(real, project)) return "project";
		if (inside) return "inside";
		if (home && same(real, home)) return "home";
		if (within(real, project) || (home && within(real, home))) return "above";
		if (this.temps.some((temp) => same(real, temp))) return "temp folder";
		return this.temps.some((temp) => within(temp, real)) ? "temp" : "outside";
	}
	/** Whether hidden files of home in the project are the project's own: not when it is home, holds it, or is a first-level hidden folder such as ~/.ssh. */
	#ownsConfig(): boolean {
		const { home, project } = this;
		return (
			!home || !(within(project, home) || (within(home, project) && /^\/\.[^/]*$/.test(project.slice(home.length))))
		);
	}
	/** Whether the folder is one of home's own, or beside it, while the session works in home or above it: no project's part. */
	isOfHome(real: string): boolean {
		const { home, project } = this;
		return home !== undefined && within(project, home) && within(dirname(real), home);
	}
	#piHome(): string[] {
		const { home } = this;
		return home ? PI_HOME.map((folder) => this.real(home + folder) ?? home + folder) : [];
	}
	/** Whether Pi's own folder, home or the project goes with this folder, which need not be there now. */
	holdsGrants(real: string): boolean {
		return /^(?:home|above|grants)$/.test(this.place(real)) || this.#piHome().some((folder) => within(real, folder));
	}
	/** What of Pi's own folders, home, the project and its metadata a pattern in the real folder may name: as the paths it would match. */
	matched(folder: string, pattern: readonly string[]): string[] {
		const { home, project } = this,
			depth = folder === "/" ? 1 : folder.split("/").length,
			tests = pattern.map((part) => {
				const matches = matcher(folded(part.replace(/\[.*\]|\?/g, "*")));
				// A pattern leaves out hidden files unless it starts with their dot.
				return (name: string | undefined) =>
					name !== undefined && (part.startsWith(".") || !name.startsWith(".")) && matches(folded(name));
			});
		const kept = [...this.#piHome(), ...(home ? [home] : []), project];
		for (const name of [...VCS, ...AGENT_FOLDERS])
			if (this.exists(join(project, name))) kept.push(join(project, name));
		return kept.flatMap((path) => {
			const names = path.split("/");
			return within(folder, path) && tests.every((test, at) => test(names[depth + at]))
				? [names.slice(0, depth + tests.length).join("/")]
				: [];
		});
	}
}

const SECRET_FILE =
	/(?:^|[/=@:])(?:\.env(?:\.(?!example$|sample$|template$)[^/]+)?|\.netrc|\.npmrc|\.pypirc|\.git-credentials|id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?|[^/=@:]+\.(?:pem|key|p12|pfx)|(?:(?:mcp-)?auth|credentials|application_default_credentials|service[-_]?account)\.json|\.aws\/(?:credentials|config)|\.kube\/config|\.docker\/config\.json|proc\/(?:self|\d+)\/environ)$/i;
const SECRET_FOLDER = /(?:^|[/=@:])(?:\.ssh|\.aws|\.gnupg|\.kube|\.docker|\.config\/(?:gcloud|gh))(?:\/|$)/i;
const PUBLIC_KEY = /\.pub$|(?:^|[/._-])pub(?:lic)?(?:[._-][^/]*)?\.(?:pem|key)$/i;
/** The folder of the texts of a page in one language. */
const TRANSLATIONS = /(?:^|\/)(?:locales?|i18n|lang|languages?|translations?|messages)\//i;
/** Whether a file is named like one that holds keys, tokens or passwords. A pattern counts by what is spelled of the name. */
export const namesSecret = (path: string) => {
	const end = path.slice(-MAX_PATH),
		spelled = end.replace(/[*?[\]{}]/g, "").replace(/\.+$/, "");
	// {,.bak} stands for nothing too.
	return [end, spelled, end.replace(/\{,[^{}]*\}/g, "")].some(
		(name) =>
			(SECRET_FILE.test(name) || SECRET_FOLDER.test(name)) &&
			!PUBLIC_KEY.test(name) &&
			!(/[^/]\.json$/i.test(name) && TRANSLATIONS.test(name)),
	);
};
/** The last name of a path, as programs are told apart. */
export const nameOf = (path: string) => folded(basename(path));
