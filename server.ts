import {
	allow,
	constant,
	defineFacet,
	deny,
	type IdOf,
	invalid,
	PI_WORKSPACE,
	str,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing, ServerRuntime, serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { CommandRequest, Gate, RulesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { guardsPlugin } from "./plugin.ts";
import { DEFAULT_RULES, parseRules } from "./src/rules.ts";

const Rules = guardsPlugin.thingValue(RulesKind, "text", { version: 1, schema: str(), empty: DEFAULT_RULES });

export default defineFacet((host, self) => {
	serveRequestTypes(self, [CommandRequest]);

	thingServer(host, RulesKind, {
		values: [Rules],
		implement: ({ thing, self }) => {
			const rules = Rules.at(self, thing);
			return {
				rules: () => rules.value,
				setRules: ({ rules: text, was }, ctx) => {
					// A line that is no rule would guard nothing without anyone noticing.
					const bad = parseRules(text).problems.join(", ");
					if (bad !== "")
						throw invalid("args", `guards: no rule in line ${bad}`, {
							message: messages.message("badLines", bad),
						});
					return rules.update((now) => {
						if (was !== undefined && was !== now)
							throw invalid("args", "guards: the rules changed since", {
								message: messages.message("changedSince"),
							});
						return text;
					}, ctx);
				},
			};
		},
	});

	host.serve(
		Gate,
		(_params, _principal, _admitted, self) => {
			const { thing } = self.get(OneThing, { kind: RulesKind.name });
			const runtime = self.registry(ServerRuntime);
			return {
				rules: (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						const at = { workspace: PI_WORKSPACE, thing: thing.value as IdOf<typeof RulesKind> };
						const read = withTicks(await root.get(RulesKind.contract, at), "read");
						if (read === undefined) throw new Error("guards: the rules can't be read now");
						return read.rules.value;
					}, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({}) : deny("guards: a session's worker asks this")),
		},
	);
});
