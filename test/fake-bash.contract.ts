// A way for a test to do what another plugin's code in the worker could: say that a request was answered.
import { method, obj, plugin, Session, SessionId, str } from "@earendil-works/pi-roam/v1";

export const Forge = plugin("beowulf.test-fake-bash").remote("forge", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: { resolved: method(obj({ request: str() })) },
});
