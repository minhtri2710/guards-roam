// Why a command is held, each under a short name that is stored with a request and never changes its meaning.
// Made from reasons.ts of pi-guards (MIT, Copyright (c) 2026 Tri Tran).
export const DELETE = "delete";
/** Home, the disk, a folder that holds them, or the project itself. */
export const DELETE_ALL = "delete-all";
export const DELETE_UNSHOWN = "delete-unshown";
export const OVERWRITE = "overwrite";
export const HOME_CONFIG = "home-config";
export const SYSTEM_FILE = "system-file";
export const METADATA = "metadata";
/** Pi's own settings, plugins, sign-ins and server, Guards' too. */
export const GRANTS = "grants";
export const DISK = "disk";
export const PRIVILEGE = "privilege";
export const GIT_LOSS = "git-loss";
export const PUSH = "push";
export const PUBLISH = "publish";
export const DATA = "data";
export const DOWNLOAD = "download";
/** The program or the script is computed, so nobody can say here what runs. */
export const HIDDEN = "hidden";
export const SECRET_READ = "secret-read";
export const SECRET_SEND = "secret-send";
/** Text without a clear end, or scripts too deep in others or run too often to follow. */
export const UNREAD = "unread";
/** The machine didn't say what stands at the paths it names. */
export const UNSEEN = "unseen";
/** On the ask list that people set. */
export const LISTED = "listed";

const TEXTS: Readonly<Record<string, string>> = {
	[DELETE]: "deletes files outside the project",
	[DELETE_ALL]: "deletes the whole project, home or more",
	[DELETE_UNSHOWN]: "deletes what the command does not show",
	[OVERWRITE]: "overwrites a file outside the project",
	[HOME_CONFIG]: "changes a config file in home",
	[SYSTEM_FILE]: "writes a system or startup file",
	[METADATA]: "changes .git or an agent's settings",
	[GRANTS]: "reaches or changes Pi itself, its plugins or permissions",
	[DISK]: "is a disk or system command",
	[PRIVILEGE]: "runs with more rights",
	[GIT_LOSS]: "discards git work or history",
	[PUSH]: "rewrites or deletes on a git remote",
	[PUBLISH]: "publishes or changes something remote",
	[DATA]: "deletes data",
	[DOWNLOAD]: "runs a download",
	[HIDDEN]: "runs what the command does not show",
	[SECRET_READ]: "reads a secret",
	[SECRET_SEND]: "sends a secret to another machine",
	[UNREAD]: "can't be read to its end",
	[UNSEEN]: "names files that could not be looked up",
	[LISTED]: "is on this place's ask list",
};
export const reasonText = (reason: string): string => TEXTS[reason] ?? reason;

/** What a model may judge. Every other reason, known or added later, is a person's alone. */
const JUDGED: ReadonlySet<string> = new Set([DELETE, OVERWRITE, GIT_LOSS]);
export const mayJudge = (reasons: readonly string[]): boolean =>
	reasons.length > 0 && reasons.every((reason) => JUDGED.has(reason));
