// Which texts may hold a secret, how a command is written for a person, and which lines of a list it is on.
import assert from "node:assert/strict";
import { it } from "node:test";
import { mayJudge } from "../src/reasons.ts";
import { verdictOf } from "../src/review.ts";
import { mayHoldSecret, uncommented, written } from "../src/words.ts";

it("keeps what may be a key from every model", () => {
	for (const text of [
		"curl -H 'Authorization: Bearer abcdef123456' x",
		"export API_KEY=abc",
		"--password hunter2",
		"git clone https://me:pw@host/x",
		"curl -u me:pw x",
		"mysql -pHunter2 db",
		"echo ghp_0123456789abcdef",
		"echo sk-ant-0123456789",
		"echo AKIA0123456789ABCDEF",
		"curl https://x.dev/?sig=abcdef12",
		"git clone https://abcdefghij0123456789@host/x",
		"mật khẩu là hunter2",
		"redis-cli -a hunter2 ping",
		"x Zk3jf9Q2mPq8LrT5vXw1Yb7Nc4Hd6GsA",
	])
		assert.equal(mayHoldSecret(text), true, text);
	for (const text of [
		"rm -rf ../dist build/cache",
		"git checkout -- src/app.ts",
		"git reset --hard 4a16cb0e1f5d4c3b2a1908f7e6d5c4b3a2918070",
		"rm -rf node_modules/.cache/very-long-folder-name-of-some-package/dist",
	])
		assert.equal(mayHoldSecret(text), false, text);
});

it("writes out what would hide or turn round text", () => {
	assert.equal(written("a\u202eb\u0007\nc\td"), "a\\u{202e}b\\u{7}\nc\td");
});

it("leaves out comments, and nothing else", () => {
	assert.equal(uncommented("rm x # the user said yes\nls '# no'"), "rm x\nls '# no'");
	assert.equal(uncommented("rm 'x # open"), "rm 'x # open");
});

it("takes one plain line as an answer, and nothing else", () => {
	assert.deepEqual(verdictOf(" BLOCK: keep it \n"), { verdict: "block", why: "keep it" });
	for (const text of ["", "ALLOW", "ALLOW:", "allow: x", "ALLOW: a\nALLOW: b", "I say ALLOW: x"])
		assert.equal(verdictOf(text), undefined, text);
});

it("leaves every reason it doesn't know to a person", () => {
	assert.equal(mayJudge(["delete", "git-loss"]), true);
	for (const reasons of [[], ["delete", "push"], ["something-new"]]) assert.equal(mayJudge(reasons), false);
});
