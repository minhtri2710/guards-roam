// A command that waits while Guards itself is loaded again, as an update does.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { context, pause, script, World } from "./world.node.ts";

let w: World;
before(async () => {
	w = await World.open();
});
after(() => w?.close());

it("keeps the command waiting while Guards is updated, and then heeds the answer", async () => {
	const running = w.run(script("git push --force"));
	const request = await w.asked();
	const file = join(w.own, "src/gate.ts");
	writeFileSync(file, readFileSync(file, "utf8").replace("A person refused this command.", "A person said no."));
	await w.t.apply(context);
	await pause(2000);
	assert.deepEqual(w.ran(), []);
	assert.deepEqual(
		(await w.requests()).map((row) => row.request),
		[request],
	);
	await w.no(request);
	assert.match(await running, /A person said no/);
	assert.deepEqual(w.ran(), []);
});
