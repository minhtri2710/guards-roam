// Commands and people's words as a person or a model reads them.
import { readShell } from "./shell.ts";

/** `text` as a person who allows it reads it: what would hide or turn round text is written out. */
export const written = (text: string): string =>
	text.replace(
		/(?![\n\t])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu,
		(mark) => `\\u{${mark.codePointAt(0)!.toString(16)}}`,
	);

/** Pi's own server on this machine, at the port it has unless a person chose another, or by the paths that are only its. */
const PI_SERVER = /(?:localhost|127(?:\.\d{1,3}){3}|\[::1?\]|0\.0\.0\.0):8799(?!\d)|\/_pi-roam(?![\w-])/i;
export const reachesPi = (text: string): boolean => PI_SERVER.test(text);

/** The start of a command, for a title. */
export const titled = (command: string): string => {
	const [line = ""] = command.split("\n");
	const start = [...line].slice(0, 80).join("");
	return start === command ? command : `${start}…`;
};

/** A command without its comments: they run nothing, and the agent wrote them. One without a clear end stays whole. */
export function uncommented(command: string): string {
	const { comments, closed } = readShell(command, { dir: undefined, known: false });
	if (!closed) return command;
	let out = "";
	let at = 0;
	for (const [from, to] of [...comments].sort((a, b) => a[0] - b[0])) {
		if (from < at) continue;
		out = (out + command.slice(at, from)).replace(/[ \t]+$/, "");
		at = to;
	}
	return out + command.slice(at);
}

// The shapes below are made from calibration.ts of pi-guards (MIT, Copyright (c) 2026 Tri Tran).
const SECRETS: readonly RegExp[] = [
	// A named secret and its value.
	/(?<![\w.-])(?=[\w.-]{0,60}(?:token|secret|passw(?:or)?d|passphrase|passcode|mysql_pwd|api[_-]?key|access[_-]?key|private[_-]?key|authorization|bearer|credential))[\w.-]+(?:\s*[=:]\s*|\s+)["']?[^\s"']/i,
	/\b(?:sk-[\w-]{8,}|gh[pousr]_[A-Za-z0-9]{12,}|github_pat_\w{12,}|gl(?:pat|ptt)-[\w-]{12,}|xox[abprs]-[\w-]{8,}|AKIA[0-9A-Z]{12,}|AIza[\w-]{20,}|npm_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,})/,
	/\beyJ[\w-]{8,}\.[\w-]{8,}/,
	/\b(?:bearer|basic)\s+[\w.~+/=-]{8,}/i,
	/\b\w{1,20}:\/\/[^\s/:@]{1,200}:[^\s/@]{1,200}@/,
	/-----BEGIN [A-Z ]*PRIVATE KEY|\bAGE-SECRET-KEY-1/,
	/m[aậ]t ?kh[aẩ]u/iu,
	// Made from secrets.ts of bots-roam and swarm-roam (MIT, Copyright (c) 2026 Tri Tran).
	/\bxapp-[\w-]{20,}|\bhooks\.slack\.com\/services\/|\bya29\.[\w-]{20,}|\bGOCSPX-|\bpypi-[\w-]{40,}|\bSG\.[\w-]{16,}\./,
	/\bdiscord(?:app)?\.com\/api\/webhooks\/|\b(?:gsk|whsec|sbp|ntn|lin_api|figd|glsa|dckr_pat|shpat)_\w{16,}|(?<!\d)\d{8,10}:AA[\w-]{33}/,
	/\bextraheader\b|:\/\/[^/\s@:]{16,}@/i,
	/[?&#](?:key|sig|signature|auth|pwd|pw|x-amz-signature)=[^&\s]{6}/i,
	/\b(?:sshpass|docker login|podman login|mongosh?)\b[^|;&]{0,500}?\s-p\s*\S|\bredis-cli\b[^|;&]{0,500}?\s-a\s+\S/,
	// curl -u user:password, mysql -ppassword.
	/\s(?:-[a-zA-Z]{0,20}[uU]|--(?:proxy-)?user)(?:=|\s*)[^\s:]{1,200}:(?!\/\/)\S/,
	/\b(?:mysql\w*|mariadb\w*|mycli)\b[^|;&]{0,500}?\s-p(?!\s|$)\S/,
];
/** A long run of letters and digits that is no path and no git hash: most keys look so. */
const isRandom = (word: string) =>
	word.length >= 28 && /\d/.test(word) && /[a-z]/.test(word) && /[A-Z]/.test(word) && !/^[0-9a-f]+$/i.test(word);

/** Whether `text` may hold a key, a token or a password, which no model is to read. In doubt it does. */
export const mayHoldSecret = (text: string): boolean =>
	SECRETS.some((shape) => shape.test(text)) || (text.match(/[A-Za-z0-9_+=-]{28,}/g) ?? []).some(isRandom);
