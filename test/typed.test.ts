// What an agent types into a terminal, as the gate judges it: keys that change what stands on a line make it a question.
import assert from "node:assert/strict";
import { it } from "node:test";
import { decideCommand, parseRules } from "../src/rules.ts";
import { commandOf } from "../worker.ts";

const RULES = parseRules("ask rm * -r*\ndeny shutdown *");
const typed = (keys: readonly string[], rules = RULES) =>
	decideCommand(rules, commandOf("pi__terminals__tools__send", { keys })!, true).verdict;
const all = (expected: string, calls: readonly (readonly string[])[], rules = RULES) => {
	for (const keys of calls) assert.equal(typed(keys, rules), expected, JSON.stringify(keys));
};

it("asks about a line that keys changed", () => {
	all("ask", [
		["r", "x", "BSpace", "m", "Space", "-rf", "Space", "/", "Enter"],
		["rx\x7fm -rf /", "Enter"],
		["rx\bm -rf /\r"],
		["m -rf /", "Home", "r", "Enter"],
		["m -rf /", "C-a", "r", "Enter"],
		["m -rf /", "^A", "r", "Enter"],
		["m -rf /", "C-M-b", "r", "Enter"],
		["m -rf /\x01r\r"],
		["sud", "Tab", "ls", "Enter"],
		["sud\tls\r"],
		["Up", " -rf /", "Enter"],
		["ls", "Enter", "a", "Left", "b"],
	]);
	all("deny", [["shutdown", "Tab", "now", "Enter"], ["shutdown\tnow\r"]]);
	all("deny", [["ls", "BSpace", "Enter", "shutdown now", "Enter"]]);
	assert.equal(
		decideCommand(RULES, commandOf("pi__terminals__tools__open", { command: "rx\x7fm -rf /" })!, true).verdict,
		"ask",
	);
});

it("reads the line behind C-c and C-u as a new one", () => {
	all("ask", [["C-c", "rm -rf x", "Enter"], ["C-u", "rm -rf x", "Enter"], ["ls\x03rm -rf x\r"]]);
	all("deny", [["C-c", "shutdown now", "Enter"]]);
	all("allow", [
		["C-c", "ls", "Enter"],
		["rm", "C-u", "ls -r", "Enter"],
	]);
});

it("judges what C-u drops too, which C-y brings back, and letters typed as keys", () => {
	all("ask", [
		["rm -rf x", "C-u", "C-y", "Enter"],
		["rm \\", "Enter", "ls", "C-u", "-rf x", "Enter"],
		["'", "C-u", "rm -rf x", "Enter", "'"],
		["S-r", "S-m", "S-Space", "S--", "S-r", "Space", "x", "Enter"],
	]);
});

it("asks about an old command that keys bring back and run", () => {
	all("ask", [
		["Up", "Enter"],
		["Down", "Enter"],
		["C-p", "Enter"],
		["C-n", "Enter"],
		["C-r", "Enter"],
		["\x10\r"],
		["ls", "Enter", "Up", "Enter"],
		["C-c", "Up", "Up", "Enter"],
		["C-u", "Up", "Enter"],
		["Up", "Space", "Enter"],
		["Up", "C-o"],
		["rm -rf x", "C-o"],
	]);
	const { because } = decideCommand(RULES, commandOf("pi__terminals__tools__send", { keys: ["Up", "Enter"] })!, true);
	assert.match(because, /can't see/);
	all("allow", [["Up"], ["C-r"], ["Up", "C-c"], ["Up", "C-u", "Enter"], ["Enter"], ["Enter", "Enter"], ["C-o"]]);
});

it("asks about the history signs of a shell", () => {
	all("ask", [
		["!!", "Enter"],
		["sudo !!", "Enter"],
		["ls !$", "Enter"],
		["!-2\r"],
		["!rm", "Enter"],
		['echo "a !!"', "Enter"],
		['echo "it\'s !!"', "Enter"],
		["# it's", "Enter", "!!", "Enter"],
		["# it's", "Enter", "!! 'x'", "Enter"],
		["echo $'\\'' !! 'x'", "Enter"],
		["echo 'a", "Enter", "b' !! 'c'", "Enter"],
		["^ls^rm", "Enter"],
		["ls", "C-c", "!!", "Enter"],
	]);
	all("allow", [
		["echo 'a !!'", "Enter"],
		["echo a\\!\\!", "Enter"],
		["[ a != b ]", "Enter"],
		["! ls", "Enter"],
		['git commit -m "Done!"', "Enter"],
		["echo a!; ls", "Enter"],
		["ls a | grep '^b'", "Enter"],
	]);
	all("ask", [["echo $'\\'' !!", "Enter"]]);
	for (const command of ["!!", "\x10"])
		assert.equal(
			decideCommand(RULES, commandOf("pi__terminals__tools__open", { command })!, true).verdict,
			"ask",
			JSON.stringify(command),
		);
	assert.equal(decideCommand(RULES, "echo !!").verdict, "allow");
	assert.match(decideCommand(RULES, "!!\n", true).because, /can't see/);
});

it("takes keys alone for a command no rule matches", () => {
	all("ask", [["Up", "Enter"], ["C-c"], ["q"]], parseRules("otherwise ask"));
	all("deny", [["Up", "Enter"]], parseRules("allow ls\notherwise deny"));
});

it("asks nothing about keys alone, plain text, or where no rule asks", () => {
	all("allow", [["C-c"], ["Escape"], ["q"], ["Tab"], ["C-d"], ["npm test", "Enter"], ["Hello", "Enter"]]);
	all(
		"allow",
		[
			["rx", "BSpace", "m", "Enter"],
			["Up", "Enter"],
			["!!", "Enter"],
		],
		parseRules("allow ls"),
	);
});
