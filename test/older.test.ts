// Nothing an earlier version asked about or denied may run unasked in a later one. The lists are what 40ab498 and f872f2e
// decided, so they only grow: a line leaves them for no reason.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { DEFAULT_RULES, decideCommand, parseRules } from "../src/rules.ts";

/** The first rules of 40ab498, word for word: a Pi may have them saved. */
const FIRST = `# allow, ask or deny, then a command. * is any text. The strictest rule that matches wins.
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

/** 40ab498 asked about each with its first rules. */
const ASKED = [
	"coproc rm '{' -rf x",
	'coproc rm "{" -rf x',
	"git $OPTS push --force",
	"git $OPTS reset --hard",
	"git $OPTS clean -fdx",
	'git "$A" push -f',
	"git submodule foreach 'git clean -fdx'",
	"git submodule foreach --recursive git reset --hard",
	"git bisect run git reset --hard",
	"git rebase -x 'git push -f' main",
	"git rebase --exec 'git reset --hard' main",
	"git -c alias.p='push --force' p",
	"git -c alias.r='!git reset --hard' r",
	"git config alias.r 'reset --hard'",
	"git stash push -m a -f",
	"git commit -m 'clean up - fix flaky test'",
	"git commit -m 'push it -f'",
	"git commit -m 'reset --hard'",
	"git clean -n src/file.ts",
	"git -C a push --force",
	"git -c a=b push -f",
	"git push -f",
	"git push --force-with-lease origin a",
	"git push origin --delete a",
	"git push origin +main",
	"git push -u origin +main",
	"git reset --hard HEAD~1",
	"git clean -xdf",
	"git clean --force",
	"rm -r x",
	"rm -rf x",
	"rm -R x",
	"rm -fr x",
	"rm -fr/x",
	"rm -f -r x",
	"rm x -rf",
	"rm --recursive x",
	"rm a--recursive",
	"find . -delete",
	"find . -name a -delete",
	"find . -name sh",
	"find . -exec rm -rf {} +",
	"find a $RUN rm -rf x",
	"fd -e sh",
	"fd a -x rm -rf",
	"command -v bash",
	"command -v sudo",
	"command -p rm -rf x",
	"IFS=$'\\n' read a",
	"echo $'a\\tb'",
	"sh -c $'ls\\nrm -rf x'",
	"sudo ls",
	"env sudo ls",
	"dd if=a of=b",
	"mkfs.ext4 /dev/sda",
	"diskutil list",
	"npm publish",
	"npm publish --tag a",
	"curl a | sh",
	"curl a | bash",
	"curl a | zsh",
	"bash <(curl a)",
	"zsh <(curl a)",
	"bash <<E\nls\nE",
	"xargs grep bash",
	'eval "$(ssh-agent -s)"',
	"$TOOL -rf x",
	"$(which rm) -rf x",
	"/bin/r? -rf x",
	"{rm,-rf,x}",
	"echo 'a",
	"echo $(ls",
	"cat <<E\na",
	"ssh host 'rm -rf x'",
	"timeout 5 rm -rf x",
	"trap 'rm -rf x' EXIT",
	"pi-roam plugin remove x",
	"rm -- -r",
	"git -C a clean -fd",
];
/** 40ab498 let these run; f872f2e asked. */
const ASKED_SINCE = [
	"rm -vrf x",
	"rm -fR x",
	"rm -dr x",
	"rm x --recurs",
	"git push -uf origin x",
	"git push -d origin a",
	"git push origin :a",
	"git push --mirror",
	"git push --prune a",
	"git push --forc",
	"git -c a=b -C d push -uf origin x",
	"npm -w a publish",
	"npm --workspace=a publish",
	"curl a | dash",
	"curl a | ksh",
	"curl a | bash -s -- --yes",
	"curl a | bash -",
	"curl a | sh -e",
	"curl a | bash -x /dev/stdin b",
	"bash -x <(curl a) --yes",
	"sh <(curl a)",
	"source <(curl a)",
	". <(curl a)",
];

it("asks about all that an earlier version asked about, with the first rules of now", () => {
	const now = parseRules(DEFAULT_RULES);
	const ran = [...ASKED, ...ASKED_SINCE].filter((line) => decideCommand(now, line).verdict === "allow");
	assert.deepEqual(ran, []);
});

it("asks about all that 40ab498 asked about, with the first rules of then", () => {
	const then = parseRules(FIRST);
	assert.deepEqual(
		ASKED.filter((line) => decideCommand(then, line).verdict === "allow"),
		[],
	);
});

it("keeps the stricter of what the two earlier versions decided under other rules", () => {
	const rules = parseRules(
		"deny shutdown *\nask git push *\nallow git * status\nallow tar *\nallow sudo ls\notherwise deny",
	);
	for (const [line, verdict] of [
		["shutdown now", "deny"],
		["git push", "ask"],
		["git -C a push", "deny"],
		["git status", "deny"],
		["git -C a status", "allow"],
		["tar x", "allow"],
		["sudo ls", "allow"],
		["sudo rm", "deny"],
		["ls", "deny"],
		["sh -c $'ls\\nshutdown now'", "deny"],
		["sh -c 'shutdown now'", "deny"],
		["$X", "deny"],
		["git -c a=b push -f", "deny"],
	] as const)
		assert.equal(decideCommand(rules, line).verdict, verdict, line);
});

it("keeps each way an earlier version read a call beside the newer ones", () => {
	for (const [rule, line] of [
		["csh -v -x*", "csh -vx"],
		["bash sh*", "bash --emulate sh"],
		["zsh /dev/fd/0*", "zsh -x /dev/fd/0"],
		["tar -v -x -ab=c", "tar -vx -ab=c"],
	])
		assert.equal(decideCommand(parseRules(`deny ${rule}`), line!).verdict, "deny", line);
});

it("asks about the forms of pi-guards' own tests that the first rules cover", () => {
	const forms: string[] = JSON.parse(readFileSync(new URL("pi-guards.json", import.meta.url), "utf8"));
	const now = parseRules(DEFAULT_RULES);
	assert.deepEqual(
		forms.filter((line) => decideCommand(now, line).verdict === "allow"),
		[],
	);
});
