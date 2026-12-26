// The guards: one text of rules for the whole Pi, and the question a person answers before a command they name runs.
import { admin, bool, method, obj, opt, participant, Server, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { guardsPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export const RulesText = str({ max: 20_000 });

/**
 * Seeded in Pi, so nobody removes or moves it. `edit` is for people: no role gives it to an agent. With `was`, the text a
 * change started from, `setRules` refuses when somebody changed the rules since.
 */
export const RulesKind = guardsPlugin.thing("rules", {
	version: 1,
	state: { rules: str() },
	methods: { setRules: method(obj({ rules: RulesText, was: opt(str()) })) },
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["rules"], atLeast: viewer },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setRules"], atLeast: admin },
	},
	seed: { name: "Guards", input: {} },
});

/** The rules for a session's worker, whatever its agents hold, hide or may read. */
export const Gate = guardsPlugin.remote("gate", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { rules: method(obj({}), str()) },
});

/** The longest command a person is asked about: a longer one can't be shown whole, so it is refused. */
export const COMMAND_MAX = 20_000;
export const BECAUSE_MAX = 600;

/** May this one call run? Only a signed-in person can answer a request. */
export const CommandRequest = guardsPlugin.request("command", {
	version: 1,
	input: obj({ command: str({ max: COMMAND_MAX }), because: str({ max: BECAUSE_MAX }) }),
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	// The held call learns the answer itself.
	notice: false,
	title: messages.message("requestTitle"),
	// Without the gate nothing holds the call: Pi Roam asks only the gates still installed.
	describe: ({ command, because }) =>
		`${command}\n\nRule: ${because}\n\nAnswer before you switch Guards off or remove it, or the command runs.`,
	waiting: "Waiting for a person to allow a command",
});
