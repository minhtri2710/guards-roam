// The worker facet of Pi's test model provider as world.node.ts installs it: each request is answered by the test itself,
// over HTTP, so that a test sees what every model was sent and says what it answers, or that it never does.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
// @ts-expect-error: world.node.ts puts this file beside Pi's contract.ts.
import { FAUX_PROVIDER, FauxModelProvider } from "./contract.ts";

type Answer = { text?: string; calls?: { tool: string; args: never }[]; classified?: object };
async function asked(kind: "chat" | "classify", body: object): Promise<Answer> {
	const answer = await fetch("http://127.0.0.1:@PORT@/", { method: "POST", body: JSON.stringify({ kind, ...body }) });
	if (!answer.ok) throw new Error("the test's model failed");
	return (await answer.json()) as Answer;
}

export default defineFacet((_host, self) => {
	thingHarness(self, FauxModelProvider);
	self.contribute(ModelProviderCode, [{ kind: FauxModelProvider.name, load: async () => provider() as never }]);
});

function provider() {
	const faux = fauxProvider({ provider: FAUX_PROVIDER });
	return {
		...faux.provider,
		classify: async (model: { api: string; provider: string; id: string }, context: object) => ({
			api: model.api,
			provider: model.provider,
			model: model.id,
			stopReason: "stop",
			timestamp: Date.now(),
			...(await asked("classify", { context })).classified,
		}),
		streamSimple: (...[model, context, options]: Parameters<typeof faux.provider.streamSimple>) => {
			faux.setResponses([
				async () => {
					const { text = "", calls } = await asked("chat", { messages: context.messages });
					if (calls === undefined) return fauxAssistantMessage(text);
					const made = calls.map(({ tool, args }) => fauxToolCall(tool, args));
					return fauxAssistantMessage(made, { stopReason: "toolUse" });
				},
			]);
			return faux.provider.streamSimple(model, context, options);
		},
	};
}
