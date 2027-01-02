// What reaches the bash: from the agent itself, its scripts, its subagents and its terminals, before and after a person's
// answer and a restart. The bash here runs nothing.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, it } from "node:test";
import * as R from "../src/reasons.ts";
import { pause, script, World } from "./world.node.ts";

let w: World;
before(async () => {
	w = await World.open();
});
after(() => w?.close());
beforeEach(() => w.forget());
afterEach(async () => {
	await w.set({ on: true, deny: [], ask: [] });
	assert.deepEqual(await w.requests(), []);
});

it("runs everyday commands and asks nobody", async () => {
	assert.match(await w.run(script("npm test")), /ran/);
	assert.match(await w.run(script("git push origin feat/x && rm -rf build")), /ran/);
	assert.equal(w.ran().length, 2);
});

for (const [how, code] of [
	["called straight", "bash git push --force"],
	["in a script", script("git push --force")],
] as const)
	it(`holds a dangerous command ${how} until a person allows it, once`, async () => {
		const running = w.run(code);
		const request = await w.asked();
		assert.deepEqual(w.ran(), []);
		const input = await w.inputOf<{ command: string; folder: string; reasons: string[] }>(request);
		assert.deepEqual(input, { command: "git push --force", folder: w.project, reasons: [R.PUSH] });
		await w.yes(request);
		assert.match(await running, /ran/);
		assert.deepEqual(w.ran(), ["git push --force"]);

		// The yes was for that one time.
		const again = w.run(code);
		await w.no(await w.asked());
		assert.match(await again, /A person refused this command/);
		assert.deepEqual(w.ran(), ["git push --force"]);
	});

it("holds a subagent's command too", async () => {
	w.scripts.sub.push(script("sudo true"));
	const running = w.run(
		'return await tools.pi__subagents__tools__spawn({ name: "sub", task: "You are the subagent.", wait: true }).catch(String)',
	);
	const request = await w.asked();
	assert.deepEqual(w.ran(), []);
	await w.no(request);
	await running;
	assert.deepEqual(w.ran(), []);
});

it("holds what a new terminal is to run, and refuses what is typed into one", async () => {
	const open = (args: object) =>
		`return await tools.pi__terminals__tools__open(${JSON.stringify(args)}).then(() => "opened", String)`;
	const opening = w.run(open({ command: "npm publish", cwd: "packages/a" }));
	const request = await w.asked();
	assert.equal((await w.inputOf<{ folder: string }>(request)).folder, join(w.project, "packages/a"));
	await w.no(request);
	assert.match(await opening, /A person refused/);

	const send = (...keys: string[]) =>
		w.run(
			`return await tools.pi__terminals__tools__send({ window: "1", keys: ${JSON.stringify(keys)} }).then(() => "sent", String)`,
		);
	for (const keys of [
		["sudo reboot", "Enter"],
		["cd ~", "Enter", "rm -rf ", "x", "Enter"],
		["git push", "Space", "--force\r"],
	])
		assert.match(await send(...keys), /Run it with bash/, keys.join());
	// No terminal is open: what is let pass gets as far as that.
	assert.doesNotMatch(await send("it's fine", "Enter"), /Guards/);
});

it("keeps the command waiting over a restart, and runs it on a person's yes alone", async () => {
	w.run(script("sudo true --now")).catch(() => {});
	const request = await w.asked();
	for (let at = 0; at < 2; at++) {
		await w.restart();
		await w.entries();
		await pause(1500);
		assert.deepEqual(w.ran(), []);
	}
	assert.deepEqual(
		(await w.requests()).map((row) => row.request),
		[request],
	);
	// Nor does turning Guards off run what a person was already asked about.
	await w.set({ on: false });
	await pause(500);
	assert.deepEqual(w.ran(), []);
	await w.yes(request);
	assert.deepEqual(await w.ranAll(1), ["sudo true --now"]);
});

it("takes no answer that the server doesn't have", async () => {
	const running = w.run("bash git push --force");
	const request = await w.asked();
	await w.forge(request);
	assert.match(await running, /Nobody allowed this command/);
	assert.deepEqual(w.ran(), []);
	await w.no(request).catch(() => {});
});

it("refuses a command too long to show whole, and writes out what would hide a part of one", async () => {
	const long = `sudo echo ${"a ".repeat(11_000)}`;
	assert.match(await w.run(script(long)), /too long to show/);
	const running = w.run(script("sudo echo \u202e\u200bx"));
	const request = await w.asked();
	assert.equal((await w.inputOf<{ command: string }>(request)).command, "sudo echo \\u{202e}\\u{200b}x");
	await w.no(request);
	await running;
	assert.deepEqual(w.ran(), []);
});

it("asks about a checkout only where it may lose something, or a person wants to be asked", async () => {
	w.commit("a.ts", "one\n");
	const command = "git checkout HEAD -- a.ts";
	assert.match(await w.run(script(command)), /ran/);
	assert.deepEqual(w.reviews, []);

	await w.set({ ask: ["git checkout"] });
	const listed = w.run(script(command));
	await w.no(await w.asked());
	assert.match(await listed, /A person refused/);
	await w.set({ ask: [] });

	writeFileSync(join(w.project, "a.ts"), "mine\n");
	const running = w.run(script(command));
	const request = await w.asked();
	assert.deepEqual((await w.inputOf<{ reasons: string[] }>(request)).reasons, [R.GIT_LOSS]);
	// Nor does it run once it would lose nothing any more: a person was asked.
	w.commit("a.ts", "mine\n");
	await pause(500);
	assert.deepEqual(w.ran(), [command]);
	await w.no(request);
	assert.match(await running, /A person refused/);
});

it("never runs what is on the deny list, and asks about what is on the ask list", async () => {
	await w.set({ deny: ["  docker   push", "git * main"], ask: ["make tables"] });
	for (const command of [
		"docker push x",
		"cd a && X=1 timeout 5 docker push x",
		"bash -c 'docker push'",
		"git push origin main",
	])
		assert.match(await w.run(script(command)), /on the deny list/, command);
	assert.deepEqual(w.ran(), []);
	assert.deepEqual(await w.requests(), []);
	assert.match(await w.run(script("docker pull x && make build")), /ran/);
	const running = w.run(script("make tables NOW=1"));
	const request = await w.asked();
	const { reasons, rule } = await w.inputOf<{ reasons: string[]; rule: string }>(request);
	assert.deepEqual([reasons, rule], [[R.LISTED], "make tables"]);
	await w.yes(request);
	assert.match(await running, /ran/);
});

it("holds nothing where a person turned it off", async () => {
	await w.set({ on: false });
	assert.match(await w.run(script("sudo true")), /ran/);
	assert.deepEqual(w.ran(), ["sudo true"]);
});

it("lets no agent turn it off, hide, move or remove its settings", async () => {
	const thing = await w.as(w.owner, async (ctx) => (await w.guards(ctx)).thing);
	for (const code of [
		'tools.pi__control__plugins__switch({ plugins: ["beowulf.guards"], on: false })',
		'tools.pi__control__plugins__remove({ source: "git:github.com/x/guards-roam" })',
		`tools.pi__things__workspace__remove({ thing: "${thing}" })`,
		`tools.pi__things__workspace__hide({ thing: "${thing}", workspace: "${w.pi}", shown: false })`,
	])
		assert.match(await w.run(`return await ${code}.then(() => "did it", String)`), /Only a person changes/, code);
});
