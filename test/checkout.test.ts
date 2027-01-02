// What a checkout of paths may take away, in real repositories, looked up as the gate does. What is let pass is
// run too, so that each is a command that git takes.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	appendFileSync,
	chmodSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { losesNothing } from "../src/checkout.ts";
import { dangerOn, machineOf } from "../src/machine.ts";
import * as R from "../src/reasons.ts";

// Not in a temp folder: what stands there may go.
const root = realpathSync(mkdtempSync(join(homedir(), ".cache/guards-checkout-")));
after(() => rmSync(root, { recursive: true, force: true }));

let made = 0;
type Repo = ReturnType<typeof repo>;
/** Three commits: src/b.ts and src/new.ts come with the second and go with the third, src/a.ts differs in each. */
function repo() {
	const dir = join(root, `repo-${made++}`);
	const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: "pipe" });
	const write = (path: string, text: string) => {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	};
	const commit = () => {
		git("add", "-A");
		git("commit", "-qm", "x");
	};
	mkdirSync(dir);
	git("init", "-q", "-b", "main");
	git("config", "user.email", "a@example.com");
	git("config", "user.name", "a");
	git("config", "commit.gpgsign", "false");
	write(".gitignore", "*.log\n");
	write("src/a.ts", "one\n");
	write("src/deep/c.ts", "c\n");
	commit();
	write("src/a.ts", "two\n");
	write("src/new.ts", "new\n");
	write("src/kept.log", "log\n");
	git("add", "-f", "src/kept.log");
	commit();
	write("src/a.ts", "three\n");
	unlinkSync(join(dir, "src/new.ts"));
	unlinkSync(join(dir, "src/kept.log"));
	commit();
	return { dir, git, write, commit };
}
const envAt = (cwd: string) => new NodeExecutionEnv({ cwd });
/** Whether the command would be let pass without a question. */
async function passes(command: string, { dir }: Pick<Repo, "dir">, env = envAt(dir)): Promise<boolean> {
	const machine = machineOf(env, context);
	const danger = await dangerOn(command, machine);
	assert.ok(danger.reasons.length > 0, `nothing holds ${command}`);
	return losesNothing(command, danger, machine).catch(() => false);
}
const FROM_OLD = "git checkout -q HEAD~1 -- src";

it("lets a checkout pass where the files are as HEAD has them", async () => {
	for (const command of [
		"git checkout -- .",
		"git checkout -- src/a.ts",
		FROM_OLD,
		"git checkout HEAD~2 -- src/a.ts src/deep 2>/dev/null",
		"git checkout main~1 -- src && npm test 2>&1 | tail -5",
		"cd src\ngit checkout HEAD~1 -- . ; npm test",
		"cd src && git -C deep checkout HEAD~1 -- ..",
		"git restore src",
		"git restore -s HEAD~1 -SW -- src",
		"git restore --source=HEAD~1 src/a.ts",
	]) {
		const one = repo();
		assert.ok(await passes(command, one), command);
		execFileSync("/bin/bash", ["-c", command.replace(/npm test.*/, "true")], { cwd: one.dir, stdio: "pipe" });
	}
});

it("asks where a file it would overwrite holds what no commit has, staged or not", async () => {
	const changes: Record<string, (one: Repo) => void> = {
		"not staged": ({ write }) => write("src/a.ts", "mine\n"),
		"not staged, as long and as old": ({ dir, git }) => {
			const path = join(dir, "src/a.ts");
			git("config", "core.trustctime", "false");
			execFileSync("touch", ["-t", "202001010000", path]);
			git("update-index", "--refresh");
			writeFileSync(path, "mine!\n");
			execFileSync("touch", ["-t", "202001010000", path]);
			assert.equal(git("status", "--porcelain"), "");
		},
		staged: ({ write, git }) => {
			write("src/a.ts", "mine\n");
			git("add", "-A");
		},
		"staged, and the file put back": ({ write, git }) => {
			write("src/a.ts", "mine\n");
			git("add", "-A");
			write("src/a.ts", "three\n");
		},
		"staged as an older commit has it": ({ git }) => git("revert", "-n", "HEAD"),
		"staged as new": ({ write, git }) => {
			write("src/mine.ts", "mine\n");
			git("add", "-A");
		},
		"named to git alone": ({ write, git }) => {
			write("src/mine.ts", "mine\n");
			git("add", "-N", "src/mine.ts");
		},
		"staged as gone": ({ git }) => git("rm", "-q", "--cached", "src/a.ts"),
		"gone from the disk": ({ dir }) => unlinkSync(join(dir, "src/a.ts")),
		"made to run": ({ dir }) => chmodSync(join(dir, "src/a.ts"), 0o755),
		untracked: ({ write }) => write("src/new.ts", "mine\n"),
		ignored: ({ write }) => write("src/kept.log", "mine\n"),
		"untracked, a folder": ({ write }) => write("src/new.ts/mine", "mine\n"),
		"untracked, a link to nothing": ({ dir }) => symlinkSync("nowhere", join(dir, "src/new.ts")),
		"hidden from git as unchanged": ({ git, write }) => {
			git("update-index", "--assume-unchanged", "src/a.ts");
			write("src/a.ts", "mine\n");
		},
		"hidden from git as not wanted": ({ git, write }) => {
			git("update-index", "--skip-worktree", "src/a.ts");
			write("src/a.ts", "mine\n");
		},
		"hidden by a filter": ({ dir, git, write }) => {
			git("config", "filter.cut.clean", "sed /mine/d");
			appendFileSync(join(dir, ".git/info/attributes"), "*.ts filter=cut\n");
			write("src/a.ts", "three\nmine\n");
			git("add", "-A");
			assert.equal(git("status", "--porcelain"), "");
		},
		"behind a link in place of the folder": ({ dir }) => {
			execFileSync("mv", ["src", "elsewhere"], { cwd: dir });
			symlinkSync("elsewhere", join(dir, "src"));
		},
		"in conflict": ({ git, write, commit }) => {
			git("checkout", "-q", "-b", "side", "HEAD~1");
			write("src/a.ts", "side\n");
			commit();
			assert.throws(() => git("merge", "main"));
		},
	};
	for (const [name, change] of Object.entries(changes)) {
		const one = repo();
		change(one);
		assert.equal(await passes(FROM_OLD, one), false, name);
	}
});

it("asks about a name that is not UTF-8, which is another one than git said", async () => {
	const one = repo();
	const machine = machineOf(envAt(one.dir), context);
	const danger = await dangerOn(FROM_OLD, machine);
	const garbled = {
		...machine,
		tracked: async (checkout: Parameters<typeof machine.tracked>[0]) => {
			const said = await machine.tracked(checkout);
			return { ...said, changed: [...said.changed, { path: "src/\ufffd", modes: ["100644", "000000"] as const }] };
		},
	};
	assert.equal(await losesNothing(FROM_OLD, danger, garbled), false);
});

it("asks about links, submodules, and files that steer an agent", async () => {
	const linked = repo();
	symlinkSync("a.ts", join(linked.dir, "src/link"));
	linked.commit();
	assert.equal(await passes("git checkout HEAD -- src", linked), false);
	assert.ok(await passes("git checkout HEAD -- src/a.ts", linked));

	const outer = repo();
	outer.git("-c", "protocol.file.allow=always", "submodule", "add", "-q", repo().dir, "src/sub");
	outer.commit();
	assert.equal(await passes("git checkout HEAD -- src", outer), false);
	outer.write("src/sub/src/a.ts", "mine\n");
	assert.equal(await passes("git -C src/sub checkout HEAD~1 -- src", outer), false);

	const settings = repo();
	settings.write(".pi/settings.json", "1\n");
	settings.commit();
	for (const command of ["git checkout HEAD -- .", "git checkout HEAD~1 -- ."])
		assert.equal(await passes(command, settings), false, command);
});

it("asks where a branch and a tag have one name, or the commit can't be told", async () => {
	const one = repo();
	one.git("branch", "v1", "HEAD~1");
	assert.ok(await passes("git checkout v1 -- src", one));
	one.git("tag", "v1", "HEAD");
	assert.equal(await passes("git checkout v1 -- src", one), false);
	assert.equal(await passes("git checkout gone -- src", one), false);
	one.git("tag", "v2", "HEAD");
	writeFileSync(join(one.dir, ".git/refs/heads/v2"), one.git("rev-parse", "HEAD~1^{tree}"));
	assert.equal(await passes("git checkout v2 -- src", one), false);
});

/** The command of the day this was made for: nobody can say what the tests between two checkouts write. */
const LOOP =
	"for r in origin/main HEAD~2 HEAD~1 HEAD; do git checkout -q $r -- src; node --test test/a.test.ts; done; git checkout -q HEAD -- src";

it("asks where something in the text may write before the checkout, or beside it", async () => {
	const one = repo();
	for (const command of [
		LOOP,
		"for r in HEAD~1 HEAD; do git checkout -q $r -- src; done",
		"r=HEAD~1; git checkout $r -- src",
		"echo mine > src/a.ts; git checkout HEAD -- src",
		"echo mine > src/a.ts && git restore src",
		"npm test; git checkout HEAD~1 -- src",
		"git checkout HEAD~1 -- src; npm test; git checkout HEAD -- src",
		"git checkout HEAD~1 -- src; echo mine > src/a.ts; bash -c 'git checkout HEAD -- src'",
		"git checkout HEAD~1 -- src & echo mine > src/a.ts",
		"git checkout HEAD~1 -- src && true & echo mine > src/a.ts",
		"git checkout HEAD~1 -- src &>/dev/null; echo mine > src/a.ts",
		"git checkout HEAD~1 -- src && true &>/dev/null; echo mine > src/a.ts",
		"git checkout HEAD~1 -- src; echo mine > src/a.ts; git co HEAD -- src",
		"git checkout HEAD~1 -- src; echo mine > src/a.ts; git checkout-index -fa",
		"git checkout HEAD~1 -- src | tee src/a.ts",
		"(sleep 1; echo mine > src/a.ts) & git checkout HEAD~1 -- src",
		"git checkout HEAD~1 -- $(echo mine > src/a.ts; echo src)",
		"git checkout HEAD~1 -- src > src/a.ts",
		"GIT_WORK_TREE=.. git checkout HEAD~1 -- src",
		"git -c core.worktree=.. checkout HEAD~1 -- src",
		"git --work-tree=.. checkout HEAD~1 -- src",
		"sh -c 'git checkout HEAD~1 -- src'",
		"git diff --name-only | xargs git checkout --",
		"cd gone; git checkout HEAD~1 -- src",
		"cd src/.. && git checkout HEAD~1 -- src",
		"git checkout -f HEAD~1 -- src",
		"git checkout -p HEAD~1 -- src",
		"git checkout HEAD~1 src",
		"git checkout HEAD~1 -- 'src/*.ts'",
		"git checkout HEAD~1 -- gone",
		"git checkout -- src; git reset --hard",
		"git checkout -- src; git push --force",
	])
		assert.equal(await passes(command, one), false, command);
});

it("asks where git can't give back what the disk has", async () => {
	for (const length of [undefined, 0, 12]) {
		const one = repo();
		const id = one.git("rev-parse", "HEAD:src/a.ts").trim();
		const object = join(one.dir, ".git/objects", id.slice(0, 2), id.slice(2));
		const bytes = readFileSync(object);
		rmSync(object);
		if (length !== undefined) writeFileSync(object, bytes.subarray(0, length));
		assert.equal(await passes(FROM_OLD, one), false, String(length));
		if (length !== undefined) continue;
		const other = one.git("rev-parse", "HEAD:src/deep/c.ts").trim();
		one.git("replace", "-f", id, other);
		assert.equal(await passes(FROM_OLD, one), false, "replaced");
	}
	const one = repo();
	const tree = one.git("rev-parse", "HEAD:src/deep").trim();
	rmSync(join(one.dir, ".git/objects", tree.slice(0, 2), tree.slice(2)));
	assert.equal(await passes("git restore -s HEAD -SW src", one), false);
});

it("asks where a variable steers git or cd, and where the machine doesn't answer", async () => {
	const one = repo();
	for (const env of [
		{ GIT_DIR: join(repo().dir, ".git") },
		{ GIT_WORK_TREE: one.dir },
		{ CDPATH: "/" },
		{ BASH_ENV: "x" },
	])
		assert.equal(await passes(FROM_OLD, one, new NodeExecutionEnv({ cwd: one.dir, shellEnv: env })), false);
	const machine = machineOf(envAt(one.dir), context);
	const danger = await dangerOn(FROM_OLD, machine);
	assert.ok(await losesNothing(FROM_OLD, danger, machine));
	const silent = { ...machine, tracked: () => Promise.reject(new Error("no link")) };
	await assert.rejects(losesNothing(FROM_OLD, danger, silent));
	assert.equal(await losesNothing(FROM_OLD, { ...danger, reasons: [R.GIT_LOSS, R.UNSEEN] }, machine), false);
	assert.equal(await passes(FROM_OLD, { dir: root }), false);
});

/** Every file below the folder: what it holds, and when it was last written or changed. */
function stateOf(folder: string): string[] {
	return readdirSync(folder, { recursive: true, encoding: "utf8" })
		.sort()
		.map((name) => {
			const info = lstatSync(join(folder, name), { bigint: true });
			const text = info.isFile() ? readFileSync(join(folder, name), "base64") : "";
			return [name, info.mode, info.ino, info.mtimeNs, info.ctimeNs, text].join(" ");
		});
}

it("runs no program that the repository names, and writes nothing", async () => {
	const one = repo();
	const ran = join(root, "ran");
	const trap = join(root, "trap");
	writeFileSync(
		trap,
		`#!/bin/sh
echo "$0 $*" >> ${ran}
cat
`,
		{ mode: 0o755 },
	);
	for (const hook of [
		"post-checkout",
		"post-index-change",
		"pre-commit",
		"reference-transaction",
		"fsmonitor-watchman",
	])
		writeFileSync(join(one.dir, ".git/hooks", hook), readFileSync(trap), { mode: 0o755 });
	for (const [key, value] of [
		["core.fsmonitor", trap],
		["core.pager", trap],
		["core.sshCommand", trap],
		["core.untrackedCache", "true"],
		["diff.external", trap],
		["diff.t.textconv", trap],
		["diff.t.command", trap],
		["filter.t.clean", trap],
		["filter.t.smudge", trap],
		["filter.t.process", trap],
		["log.showSignature", "true"],
		["gpg.program", trap],
		["credential.helper", trap],
		["remote.origin.url", `ext::${trap}`],
		["protocol.ext.allow", "always"],
		["remote.origin.promisor", "true"],
		["remote.origin.partialCloneFilter", "blob:none"],
		["extensions.partialClone", "origin"],
		["alias.ls-files", `!${trap}`],
	])
		one.git("config", key!, value!);
	writeFileSync(join(one.dir, ".git/info/attributes"), "*.ts filter=t diff=t\n");
	// Older than the index knows: git's own commands would look at the file again, and write the index anew.
	execFileSync("touch", ["-t", "202001010000", join(one.dir, "src/a.ts")]);
	rmSync(ran, { force: true });

	const before = stateOf(one.dir);
	assert.ok(await passes(FROM_OLD, one));
	assert.ok(!existsSync(ran), existsSync(ran) ? readFileSync(ran, "utf8") : "");
	assert.deepEqual(stateOf(one.dir), before);

	// A commit that isn't here is not fetched.
	const [id] = one.git("rev-parse", "HEAD~1^{tree}").split("\n") as [string];
	rmSync(join(one.dir, ".git/objects", id.slice(0, 2), id.slice(2)));
	assert.equal(await passes(FROM_OLD, one), false);
	assert.ok(!existsSync(ran), existsSync(ran) ? readFileSync(ran, "utf8") : "");
	// The traps are set: git itself runs into them.
	for (const sub of ["status", "diff"])
		try {
			one.git(sub);
		} catch {}
	const names = readFileSync(ran, "utf8");
	assert.match(names, /\/trap /);
	assert.match(names, /hooks\/post-index-change/);
});

it("reads no sparse index, for which git would write trees", async () => {
	const one = repo();
	one.git("sparse-checkout", "set", "--sparse-index", "src");
	const before = stateOf(one.dir);
	assert.equal(await passes(FROM_OLD, one), false);
	assert.deepEqual(stateOf(one.dir), before);
});

it("reads no split index, whose shared file git would touch", async () => {
	const one = repo();
	one.git("update-index", "--split-index");
	const shared = readdirSync(join(one.dir, ".git")).find((name) => name.startsWith("sharedindex."));
	assert.ok(shared);
	execFileSync("touch", ["-t", "202001010000", join(one.dir, ".git", shared)]);
	const before = stateOf(one.dir);
	assert.equal(await passes(FROM_OLD, one), false);
	assert.deepEqual(stateOf(one.dir), before);
});
