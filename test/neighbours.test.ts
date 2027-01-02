// Beside Bots and Heavy lane, as they are in their own repositories: Guards takes nothing from what they ask.
// BOTS_ROAM and LANE_ROAM name their checkouts where they don't stand beside this one.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { withTicks } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { CommandRequest } from "../contract.ts";
import { context, neighbour, pause, ROOT, script, World } from "./world.node.ts";

const bots = neighbour("bots-roam", "BOTS_ROAM");
const lane = neighbour("lane-roam", "LANE_ROAM");
const skip = bots === undefined || lane === undefined ? "no checkout of bots-roam and lane-roam" : false;
const CALL = "beowulf.bots.call";

let made: string;
let beside: string[];
/** What is committed there, in a folder where Pi's API is found. */
function copied(from: string, name: string): string {
	const to = join(made, name);
	mkdirSync(to);
	const git = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" };
	const tar = execFileSync("git", ["-C", from, "archive", "HEAD"], { env: git, maxBuffer: 1 << 30 });
	execFileSync("tar", ["-x", "-C", to], { input: tar });
	return to;
}
before(async () => {
	if (skip) return;
	made = realpathSync(mkdtempSync(join(tmpdir(), "guards-beside-")));
	symlinkSync(join(ROOT, "node_modules"), join(made, "node_modules"));
	beside = [copied(bots!, "bots-roam"), copied(lane!, "lane-roam")];
});
after(async () => {
	if (made) rmSync(made, { recursive: true, force: true });
});
/** Plugins are taken in the order of their folders' names: nothing may hang on which gate is asked first. */
for (const [order, name] of [
	["before Bots", "aab-guards-roam"],
	["after Bots", "guards-roam"],
] as const)
	describe(order, () => {
		let w: World;
		before(async () => {
			if (!skip) w = await World.open(beside, undefined, name);
		});
		after(() => w?.close());
		beforeEach(() => w?.forget());
		afterEach(async () => {
			if (!w) return;
			w.judge = () => ({ text: "ASK: not sure" });
			await w.set({ chat: false });
		});

		it("holds what is run through Heavy lane, and asks once", { skip }, async () => {
			const lane = (command: string) =>
				`return await tools.beowulf__lane__tools__run({ command: ${JSON.stringify(command)} }).then(() => "ran", String)`;
			assert.match(await w.run(lane("npm test")), /ran/);
			w.forget();
			const refused = w.run(lane("git push --force"));
			await w.no(await w.asked());
			assert.match(await refused, /A person refused/);
			assert.deepEqual(w.ran(), []);

			const running = w.run(lane("git push --force"));
			await w.yes(await w.asked());
			assert.match(await running, /ran/);
			assert.equal(w.ran().length, 1);
			assert.match(w.ran()[0]!, /git push --force/);
			assert.deepEqual(await w.requests(), []);

			// Its turn may come hours later: that the files are all committed now says nothing of then.
			w.commit("a.ts", "one\n");
			const checkout = w.run(lane("git checkout HEAD -- a.ts"));
			await w.no(await w.asked());
			assert.match(await checkout, /A person refused/);
		});

		it("lets another gate refuse what a model let pass", { skip }, async () => {
			await w.set({ chat: true });
			w.judge = () => ({ text: "ALLOW: fine" });
			assert.match(await w.run(script("rm -rf ../other/gated")), /the other gate says no/);
			assert.deepEqual(w.ran(), []);
		});

		it("leaves every question of Bots to Bots, also where a model let the command pass", { skip }, async (test) => {
			const { CoordinatorKind } = await import(join(made, "bots-roam/contract.ts"));
			const by = { kind: "person", person: w.owner.person } as const;
			await w.t.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const { thing } = await makeThing(
					things,
					CoordinatorKind,
					{ workspace: w.app, name: "Boss", input: {}, by },
					ctx,
				);
				const held = await ctx.get(CoordinatorKind.contract, { workspace: w.app, thing });
				await (
					withTicks(held as never, "edit" as never) as never as { takeOn: (a: object, c: object) => Promise<void> }
				).takeOn({ session: w.session }, ctx);
			}, context);

			// An everyday command: Guards asks nothing, Bots does.
			const plain = w.run(script("npm test"));
			const first = await w.asked(CALL);
			assert.deepEqual(
				(await w.requests()).map(({ type }) => type),
				[CALL],
			);
			assert.deepEqual(w.ran(), []);
			await w.no(first);
			assert.match(await plain, /declined this call/);

			// One that a model let pass: Bots asks as before, and its no holds.
			await w.set({ chat: true });
			w.judge = () => ({ text: "ALLOW: fine" });
			const passed = w.run(script("rm -rf ../other"));
			const second = await w.asked(CALL);
			await pause(1000);
			assert.deepEqual(
				(await w.requests()).map(({ type }) => type),
				[CALL],
			);
			assert.deepEqual(w.ran(), []);
			await w.no(second);
			assert.match(await passed, /declined this call/);
			assert.deepEqual(w.ran(), []);

			// A checkout that would have lost nothing when it was called, and would now that Bots lets it go on.
			await w.set({ chat: false });
			w.commit("a.ts", "two\n");
			const checkout = w.run(script("git checkout HEAD -- a.ts"));
			const third = await w.asked(CALL);
			await pause(500);
			assert.equal((await w.requests()).length, 1);
			writeFileSync(join(w.project, "a.ts"), "mine\n");
			await w.yes(third);
			await w.no(await w.asked());
			assert.match(await checkout, /A person refused/);
			assert.deepEqual(w.ran(), []);

			// One that both hold: how many cards a person gets, and when. Neither yes stands for the other.
			const both = w.run(script("git push --force"));
			const seen: string[] = [];
			for (let card = 0; card < 2; card++) {
				for (let at = 0; at < 200 && (await w.requests()).length === 0; at++) await pause(50);
				await pause(500);
				const rows = await w.requests();
				seen.push(rows.map(({ type }) => type).join(" + "));
				assert.deepEqual(w.ran(), []);
				await w.yes(rows[0]!.request);
				await pause(500);
			}
			assert.match(await both, /ran/);
			test.diagnostic(`cards for one command that both hold: ${seen.join(", then ")}`);
			assert.deepEqual([...seen].sort(), [CALL, CommandRequest.name].sort());
		});
	});
