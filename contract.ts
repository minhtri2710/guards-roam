// The settings of a place, the request a person answers, and the line a model's decision leaves in the chat.
import {
	admin,
	arr,
	bool,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	Server,
	SessionId,
	type Static,
	str,
	union,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ModelId, ProviderId, TypedProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import { guardsPlugin } from "./plugin.ts";
import { titled } from "./src/words.ts";

export { messages } from "./messages.ts";

/** Commands, one a line: each by the words it starts with, where "*" stands for any text. */
export const Lines = arr(str({ min: 1, max: 200 }), { max: 100 });
const ClassifierChoice = obj({ provider: ProviderId, model: ModelId });
export type ClassifierChoice = Static<typeof ClassifierChoice>;

/** `classifier` and `chat`: the models that may look at a held command before a person is asked. */
export const Settings = obj({
	on: bool(),
	deny: Lines,
	ask: Lines,
	classifier: union([ClassifierChoice, nul()]),
	chat: bool(),
});
export type Settings = Static<typeof Settings>;
export const FIRST_SETTINGS: Settings = { on: true, deny: [], ask: [], classifier: null, chat: false };

export const GuardsKind = guardsPlugin.thing("guards", {
	version: 1,
	override: true,
	make: { atLeast: admin, for: "people" },
	// Hiding or removing one gives the place other settings, so that takes as much as an edit.
	placeAtLeast: admin,
	seed: { name: "Guards", input: {} },
	state: { settings: Settings },
	methods: {
		set: method(
			obj({
				on: opt(bool()),
				deny: opt(Lines),
				ask: opt(Lines),
				classifier: opt(union([ClassifierChoice, nul()])),
				chat: opt(bool()),
			}),
		),
		/** The classifier models that sessions made at `workspace` may use, where the caller sees this thing. */
		classifiers: method(obj({}), arr(TypedProviderRows)),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["settings"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "set", "classifiers"],
			atLeast: admin,
		},
	},
	input: obj({}),
});

/** For a session's own worker: the settings that hold for the session. */
export const GuardsHere = guardsPlugin.remote("here", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		now: method(obj({}), Settings),
		/** Whether `thing` at a place, the session's own when left out, is one of Guards' settings. */
		isOurs: method(obj({ workspace: opt(WorkspaceId), thing: str({ max: 200 }) }), bool()),
	},
});

/** The longest command a person is asked about: a longer one can't be read whole. */
export const COMMAND_MAX = 20_000;

/** May this command run, this one time? Raised by the gate from the call it parks. */
export const CommandRequest = guardsPlugin.request("command", {
	version: 1,
	input: obj({
		command: str({ max: COMMAND_MAX }),
		folder: opt(str({ max: 4_096 })),
		reasons: arr(str({ max: 40 }), { max: 40 }),
		/** The line of the ask list that it matches. */
		rule: opt(str({ max: 200 })),
		/** What a model that looked at it said, or that it didn't answer (`why` empty). */
		said: opt(obj({ model: str({ max: 200 }), why: str({ max: 300 }) })),
	}),
	answer: obj({}),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	// The parked call learns the answer itself.
	notice: false,
	title: messages.message("requestTitle"),
	describe: ({ command }) => `Run: ${titled(command)}`,
	waiting: "Waiting for a person to allow the command",
});

/** Stored in conversations, which are never migrated: only optional fields may join. */
export const Reviewed = obj({ verdict: oneOf("allow", "block"), model: str(), why: str() });
export type Reviewed = Static<typeof Reviewed>;
export const ReviewedEntry = guardsPlugin.entry<Reviewed>("reviewed");
