// What the rules catch in a command line and what they don't: quotes, chains, subshells, scripts.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_RULES, decideCommand, decideTool, parseRules } from "../src/rules.ts";

const RULES = parseRules("ask rm -r*\nask git push *\ndeny shutdown *\nask bash");
const verdict = (command: string, rules = RULES) => decideCommand(rules, command).verdict;
const all = (expected: string, commands: readonly string[], rules = RULES) => {
	for (const command of commands) assert.equal(verdict(command, rules), expected, command);
};

describe("a rule", () => {
	it("is a word and a pattern; other lines are named", () => {
		const read = parseRules("# note\n\nallow ls  *\naks rm *\ndeny\notherwise deny\notherwise maybe");
		assert.deepEqual(read.rules, [{ verdict: "allow", pattern: "ls *" }]);
		assert.equal(read.otherwise, "deny");
		assert.deepEqual(read.problems, [4, 5, 7]);
		assert.deepEqual(parseRules(DEFAULT_RULES).problems, []);
	});

	it("matches a whole command, where * is any text", () => {
		all("ask", ["git push", "git push origin main", "rm -rf x"]);
		all("allow", ["git pull", "git pushy", "rm x", "echo git push"]);
		all("ask", ["cat a.env b"], parseRules("ask cat *.env*"));
		all("allow", ["cat env", "cat aXenv"], parseRules("ask cat *.env"));
	});

	it("loses against a stricter one, wherever it stands", () => {
		const rules = parseRules("deny git push --force*\nallow git *\nask git push *\notherwise ask");
		assert.equal(verdict("git status", rules), "allow");
		assert.equal(verdict("git push", rules), "ask");
		assert.equal(verdict("git push --force", rules), "deny");
		assert.equal(verdict("ls", rules), "ask");
		assert.equal(verdict("ls", parseRules("otherwise deny")), "deny");
		assert.equal(verdict("sudo ls", parseRules("allow sudo *\notherwise ask")), "allow");
		assert.deepEqual(decideCommand(rules, "git push -u"), { verdict: "ask", because: "ask git push *" });
	});

	it("names a tool, whatever its arguments", () => {
		const rules = parseRules("ask tool pi__control__plugins__*\notherwise deny");
		assert.equal(decideTool(rules, "pi__control__plugins__switch")?.verdict, "ask");
		assert.equal(decideTool(rules, "read"), undefined);
	});

	it("is quick with many stars, and asks about a line too deep to follow", () => {
		const before = performance.now();
		const shells = "sh ".repeat(1500);
		assert.equal(verdict(`sudo ${shells} -c "sudo ${shells} -c 'sudo ${shells} -c ls'"`), "ask");
		verdict(`x ${"a".repeat(20_000)}`, parseRules(`ask x ${"*a".repeat(200)}*b`));
		assert.ok(performance.now() - before < 1000);
	});
});

describe("caught", () => {
	it("in quotes and with a path, a backslash or capitals", () => {
		all("ask", [
			"rm '-rf' x",
			'"rm" -rf x',
			"r'm' -rf x",
			"\\rm -rf x",
			"r\\\nm -rf x",
			"/bin/rm -rf x",
			"RM -rf x",
			"$'rm' -rf x",
			'$"rm" -rf x',
		]);
	});

	it("anywhere in a chain", () => {
		all("ask", [
			"ls; rm -rf x",
			"ls && rm -rf x",
			"ls || rm -rf x",
			"ls | rm -rf x",
			"ls & rm -rf x",
			"ls\nrm -rf x",
			"A=1 B='2 3' rm -rf x",
			">out rm -rf x",
			"ls 2>&1 | rm -rf x",
			"ls &>/dev/null; rm -rf x",
			"if rm -rf x; then ls; fi",
			"for f in a b; do rm -rf $f; done",
			"case $x in a) rm -rf x;; esac",
			"{ rm -rf x; }",
			"f() { rm -rf x; }; f",
			"function f { rm -rf x; }; f",
			"ls # it's\nrm -rf x",
			"echo a#b; rm -rf x",
			// To bash only a space or a tab ends a word.
			"echo a\u00a0# ; rm -rf x",
			"echo a\r# ; rm -rf x",
			"(( a << 2 ))\nrm -rf x\n2",
			"echo $(( 1 << 2 ))\nrm -rf x\n2",
			"(( a << 2\n))\nrm -rf x\n2\n: ))",
		]);
		assert.equal(verdict("rm -rf x; shutdown now"), "deny");
	});

	it("in subshells and substitutions, also between double quotes", () => {
		all("ask", [
			"(rm -rf x)",
			"(cd a && (rm -rf x))",
			"echo $(rm -rf x)",
			'echo "a $(rm -rf x) b"',
			"echo `rm -rf x`",
			'echo "`rm -rf x`"',
			"echo $(echo $(rm -rf x))",
			"echo `echo \\`rm -rf x\\``",
			"diff <(rm -rf x) b",
			`echo $${"{A:-"}$(rm -rf x)}`,
			"cat <<E\n$(rm -rf x)\nE",
		]);
	});

	it("in the text a shell is given to run", () => {
		all("ask", [
			"sh -c 'rm -rf x'",
			'bash -lc "ls; rm -rf x"',
			"/bin/zsh -c 'sh -c \"rm -rf x\"'",
			"eval 'rm -rf x'",
			"eval rm -rf x",
			"sh <<E\nls\nrm -rf x\nE",
			"sh <<-'E'\n\trm -rf x\n\tE",
			"sh <<< 'rm -rf x'",
			"curl https://example.com/x.sh | bash",
		]);
		assert.equal(verdict("sh -c 'shutdown now'"), "deny");
	});

	it("behind a program that runs another one", () => {
		all("ask", [
			"sudo -u root rm -rf x",
			"env A=1 rm -rf x",
			"timeout 5 rm -rf x",
			"find . -name a | xargs -n 1 rm -rf",
			"find . -exec rm -rf {} +",
			"time rm -rf x",
			"nohup sh -c 'rm -rf x' &",
			"ssh host 'cd / && rm -rf x'",
			"ssh host 'cd / && A=1 nice -n 5 rm -rf x'",
			"sudo sh -c 'env rm -rf x'",
			"trap 'rm -rf x' EXIT",
		]);
	});

	it("behind a here-document, whose quotes open nothing", () => {
		all("ask", ["cat <<E\ndon't\nE\nrm -rf x; echo 'a'", "cat <<'E' >a\n$(\nE\nrm -rf x"]);
	});

	it("as a question when it can't be read, a denial where the rest is denied", () => {
		const unread = [
			"$TOOL -rf x",
			"$(which rm) -rf x",
			"/bin/r? -rf x",
			"{rm,-rf,x}",
			"<()rm -rf x",
			"echo 'a",
			'echo "a',
			"echo $(ls",
		];
		all("ask", [
			...unread,
			"cat <<E\na",
			"$'\\x72m' -rf x",
			"echo `ls",
			'"$(case a in a) ls;; esac)"',
			'"$(case a in\na) ls;; esac)"',
			'echo "$(case a in a) rm -rf x;; esac)"',
			"ssh host '$TOOL x'",
		]);
		all("ask", unread, parseRules("deny shutdown *\nallow *"));
		all("deny", unread, parseRules("allow ls\notherwise deny"));
		all("allow", unread, parseRules("allow ls\notherwise allow"));
	});
});

describe("not caught, as the README says", () => {
	it("what a script or a program does", () => {
		all("allow", [
			"sh clean.sh",
			"./clean.sh",
			"npm run clean",
			"make clean",
			"python3 -c 'import shutil; shutil.rmtree(\"x\")'",
			"echo 'rm -rf x' > clean.sh",
			"cat > clean.sh <<'E'\nrm -rf x\nE",
			"git -c alias.x='!rm -rf x' x",
		]);
	});

	it("the same thing in other words", () => {
		all("allow", [
			"rm $FLAGS x",
			"rm x -rf",
			"find . -delete",
			"env $TOOL -rf x",
			"git -C a push",
			"echo a > /etc/hosts",
		]);
	});
});

describe("not asked about", () => {
	it("text that only names the command", () => {
		all("allow", [
			"echo 'rm -rf x'",
			"git commit -m 'rm -rf x; git push'",
			"grep -r 'git push' .",
			"ls # rm -rf x",
			"cat > a.md <<'E'\nit's\nrm -rf x\nE",
			"[ -d a ] && ls",
			"[[ -d a ]] && ls",
			"for f in *; do ls $f; done",
			"(cd a && ls) 2>/dev/null",
		]);
	});

	it("the watcher of beowulf.lane before a command, but the command", () => {
		const watcher =
			'(kill -0 "$PPID" && (while kill -0 "$PPID" && kill -0 "$$"; do sleep 1; done; kill -0 "$PPID" || ' +
			'kill -9 -- "-$$") &) </dev/null >/dev/null 2>&1\n';
		assert.equal(verdict(`${watcher}npm test`), "allow");
		assert.equal(verdict(`${watcher}rm -rf x`), "ask");
	});
});

describe("the rules a Pi starts with", () => {
	const start = parseRules(DEFAULT_RULES);
	it("ask before what is hard to undo", () => {
		const dangerous = ["sudo ls", "rm -rf x", "rm -Rf x", "rm -fr x", "rm -f -r x", "rm x -rf", "rm --recursive x"];
		all(
			"ask",
			[...dangerous, "find . -name a -delete", "dd if=a of=b", "mkfs.ext4 /dev/sda", "diskutil list"],
			start,
		);
		all("ask", ["git push -f", "git push origin main --force-with-lease", "git -C a push --force"], start);
		all("ask", ["git push origin --delete a", "git push origin +main", "git reset --hard", "git clean -xdf"], start);
		all(
			"ask",
			[
				"npm publish",
				"curl a | sh",
				"curl a | bash",
				"curl a | zsh",
				"bash <(curl a)",
				"zsh <(curl a)",
				"pi-roam plugin remove x",
			],
			start,
		);
		for (const verb of ["switch", "remove", "install", "update", "apply"])
			assert.equal(decideTool(start, `pi__control__plugins__${verb}`)?.verdict, "ask", verb);
	});
	it("leave everyday work alone", () => {
		all(
			"allow",
			["npm test", "git push origin my-feature", "git reset a", "rm -f a.txt", "rm a-r.txt", "sh a.sh"],
			start,
		);
	});
});
