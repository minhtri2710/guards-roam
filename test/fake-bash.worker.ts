// The worker facet of a plugin that world.node.ts makes: a bash that writes down what it is given and runs nothing, a gate
// of its own that refuses what says "gated", and a forged answer to a request.
import { appendFileSync } from "node:fs";
import { allow, bool, constant, defineFacet, int, obj, opt, str, until } from "@earendil-works/pi-roam/v1";
import { defineExtension, hook, RequestSettled, type TaskId, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { Forge } from "./fake-bash.contract.ts";

const bash = defineTool({
	name: "bash",
	description: "Runs a command.",
	parameters: obj({ command: str(), timeout: opt(int()) }),
	structuredOutputSchema: obj({ output: str(), exitCode: int(), truncated: bool() }, { open: true }),
	// The agent may call it itself too, not in scripts alone.
	direct: true,
	replay: "safe",
	execute: async ({ command }) => {
		appendFileSync("@RAN@", `${JSON.stringify(command)}\n`);
		return answered({ output: "ran", exitCode: 0, truncated: false });
	},
});

let last: TaskId | undefined;
const gate = hook(ToolTask, {
	beforeTool: (call, api) => {
		if (call.name !== "bash") return undefined;
		last = api.taskId;
		return String(call.arguments.command).includes("gated") ? { block: "the other gate says no" } : undefined;
	},
});

export default defineFacet((host, self) => {
	self.contribute(HarnessPlugins, [defineExtension({ name: "beowulf.test-fake-bash", tools: [bash], hooks: [gate] })]);
	host.serve(
		Forge,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			return {
				resolved: async ({ request }, ctx) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					await open.durable.signal(last!, RequestSettled, request, { status: "resolved", result: {} }, ctx);
					return null;
				},
			};
		},
		{ admit: () => constant(allow({})) },
	);
});
