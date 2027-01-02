// Who changes Guards' settings: people who administrate the place, as the server decides it.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { person, refused } from "@earendil-works/pi-roam/v1/testing";
import { FIRST_SETTINGS, GuardsHere, GuardsKind } from "../contract.ts";
import { type Call, context, World } from "./world.node.ts";

let w: World;
before(async () => {
	w = await World.open();
});
after(() => w?.close());
const now = () => w.settings();

it("starts with commands held, no lists and no model", async () => {
	assert.deepEqual(await now(), { on: true, deny: [], ask: [], classifier: null, chat: false });
	assert.deepEqual(await now(), FIRST_SETTINGS);
});

it("lets its owner change them, one at a time, and cleans the lists", async () => {
	await w.set({ deny: [" docker   push ", "  ", "docker push"] });
	await w.set({ chat: true });
	assert.deepEqual(await now(), { ...FIRST_SETTINGS, deny: ["docker push"], chat: true });
	await w.set({ deny: [], chat: false });
});

it("lets no agent, and nobody who only works here, change them", async () => {
	const worker = { kind: "worker", session: w.session } as const;
	const agent = { kind: "agent", session: w.session, conversation: "1" } as const;
	const thing = await w.as(w.owner, async (ctx) => (await w.guards(ctx)).thing);
	const editor = await person(w.t, { name: "Ann", role: "editor" }, context);
	// Called without asking first what the caller may do.
	const sets = (who: object, next: object) =>
		w.t.host.root(
			async (ctx) => {
				const held = await ctx.get(GuardsKind.contract, { workspace: w.session as never, thing });
				await (held as never as { set: (next: object, ctx: Call) => Promise<void> }).set(next, ctx);
			},
			context,
			{ principal: who as never },
		);
	await sets(w.owner, { chat: false });
	for (const who of [worker, agent, editor])
		for (const next of [{ on: false }, { chat: true }, { ask: [] }])
			await assert.rejects(sets(who, next), JSON.stringify(who));
	assert.deepEqual(await now(), FIRST_SETTINGS);
});

it("tells a session's settings to that session's worker alone", async () => {
	const other = await w.newSession("Other");
	const read = (session: typeof other, principal: object) =>
		w.t.host.root(async (ctx) => (await ctx.get(GuardsHere, { session })).now({}, ctx), context, {
			principal: principal as never,
		});
	assert.deepEqual(await read(w.session, { kind: "worker", session: w.session }), FIRST_SETTINGS);
	await refused(read(w.session, { kind: "worker", session: other }));
	await refused(read(w.session, w.owner));
});
