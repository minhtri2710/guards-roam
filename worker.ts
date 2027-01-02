import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { TypedModels } from "@earendil-works/pi-roam/v1/worker/providers";
import { guardsPlugin } from "./plugin.ts";
import { gate } from "./src/gate.ts";

export default defineFacet((host) => {
	// Installed whatever the session holds, so that no list that comes late leaves a command unchecked.
	contribute(host, guardsPlugin.id("gate"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const harness = self.registry(SessionHarness);
		const typed = self.registry(TypedModels);
		const hooks = [
			gate({ session: () => runtime.value.session, harness: () => harness.value, typed: () => typed.value }),
		];
		self.contribute(HarnessPlugins, [defineExtension({ name: guardsPlugin.id("gate"), hooks })]);
	});
});
