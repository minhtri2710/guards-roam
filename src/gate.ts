// Holds the commands that can do harm until a person allows each, in every conversation of the session. It only ever lets a
// call go on, refuses it or parks it: what other plugins ask about a call stays theirs to ask.
import {
	type Context,
	type Reference,
	type RequestId,
	type SessionId,
	SessionRequests,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	chord,
	type HookApi,
	hook,
	LiveDoc,
	RequestSettled,
	raiseAsAgents,
	recordUsage,
	type TaskId,
	ToolTask,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import type { TypedModelAccess } from "@earendil-works/pi-roam/v1/worker/providers";
import { COMMAND_MAX, CommandRequest, GuardsHere, ReviewedEntry } from "../contract.ts";
import { guardsPlugin } from "../plugin.ts";
import { commandOf, folderOf, isAgainstGuards, isLane, thingOf } from "./calls.ts";
import { losesNothing } from "./checkout.ts";
import { dangerOn, type Machine, machineOf } from "./machine.ts";
import { GIT_LOSS, GRANTS, LISTED, reasonText, UNREAD } from "./reasons.ts";
import { type Review, review, within } from "./review.ts";
import { lineOf } from "./rules.ts";
import { reachesPi, written } from "./words.ts";

export type Sources = {
	readonly session: () => SessionId;
	readonly harness: () => OpenHarness | undefined;
	readonly typed: () => TypedModelAccess | undefined;
};

/** What a person was asked about; `what` is the command and where it would run. */
type Asked = { readonly request: RequestId; readonly what: string };
const ASKED = guardsPlugin.id("asked");
/** What the models said of `what`. */
type Said = { readonly what: string; readonly review: Review };
const SAID = guardsPlugin.id("said");
const TOLD = guardsPlugin.id("told");

const NO_MACHINE: Machine = {
	cwd: "/",
	folders: () => Promise.reject(new Error("guards: no machine")),
	look: () => Promise.reject(new Error("guards: no machine")),
};
/** What is found out about a checkout goes stale while it is looked up. */
const CHECKOUT_MS = 5_000;
const PEOPLE_ONLY = "Only a person changes or turns off Guards, in Pi's Settings. Don't try another way.";
const CHANGED = "This command changed after a person was asked about it, so it didn't run.";
const TYPED =
	"Guards holds commands like this one, and a person can't be shown one that is typed into a terminal. Run it with bash, where a person is asked.";

export const gate = ({ session, harness, typed }: Sources) =>
	hook(ToolTask, {
		beforeTool: async (call, api, context) => {
			if (isAgainstGuards(call)) return { block: PEOPLE_ONLY };
			const here = <T>(act: (guards: Here, ctx: Ctx) => Promise<T>) => withHere(session(), act, context);
			const thing = thingOf(call);
			if (thing !== undefined) {
				const args = thing as { thing: string; workspace?: WorkspaceId };
				return (await here((guards, ctx) => guards.isOurs(args, ctx))) ? { block: PEOPLE_ONLY } : undefined;
			}
			const found = commandOf(call);
			if (found === undefined) return undefined;
			if (call.name === "bash" && call.parent && (await isOfLane(call.parent.taskId, api, context)))
				return undefined;
			const { command, isTyped } = found;

			const settings = await here((guards, ctx) => guards.now({}, ctx));
			const asked = await api.memo<Asked>(ASKED, context);
			// One that a person was asked about waits for the answer, whatever changed since.
			if (!settings.on && asked === undefined) return undefined;

			const open = harness();
			const location = await open?.location(conversationKey(api.conversationId), context);
			const env = location && (await open?.env(location, context));
			const reached = env && machineOf(env, context);
			const machine: Machine = reached ?? NO_MACHINE;
			const folder = folderOf(machine.cwd, found);
			const what = JSON.stringify([call.name, command, location?.machine ?? null, folder]);
			if (asked !== undefined && asked.what !== what) return { block: CHANGED };

			const danger = await dangerOn(command, machine, isTyped ? null : found.cwd === undefined ? undefined : folder);
			const denied = settings.on ? lineOf(settings.deny, danger.runs) : undefined;
			if (denied !== undefined)
				return {
					block: `"${denied}" is on the deny list that people set for this place, so this didn't run. Don't try another way.`,
				};
			const rule = lineOf(settings.ask, danger.runs);
			// Text typed into a program need be no command, so what can't be read as one is no reason there.
			const read = danger.reasons.filter((reason) => !isTyped || reason !== UNREAD);
			const toPi = reachesPi(command) ? [GRANTS] : [];
			const reasons = [...new Set([...read, ...toPi, ...(rule === undefined ? [] : [LISTED])])];
			if (reasons.length === 0 && asked === undefined) return undefined;
			// Only bash runs at once: the lane waits for its turn, and a terminal starts the person's own shell first.
			// Another plugin that makes the call wait has all of this asked anew.
			if (asked === undefined && call.name === "bash" && reached && reasons.every((reason) => reason === GIT_LOSS)) {
				const isKept = within(CHECKOUT_MS, context, () => losesNothing(command, danger, reached));
				if (await isKept.catch(() => false)) return undefined;
				context.abortSignal?.throwIfAborted();
			}
			if (isTyped) return { block: `This ${whyOf(reasons)}. ${TYPED}` };

			const shown = written(command);
			if (shown.length > COMMAND_MAX)
				return {
					block: `This ${whyOf(reasons)}, and it is too long to show a person whole (${shown.length} characters). Run it in parts.`,
				};

			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked.request, context);
				if (settled?.kind === "value") {
					if (settled.value.status !== "resolved") return { block: refusal(settled.value.status) };
					// Any plugin's code in this worker could send that signal: what counts is what the server has.
					const { request } = asked;
					const kept = await chord(
						async (ctx) => (await ctx.get(SessionRequests, { session: session() })).read({ request }, ctx),
						context,
					);
					const isAllowed = kept.type === CommandRequest.name && kept.status === "resolved";
					return isAllowed ? undefined : { block: refusal(kept.status) };
				}
			}

			let said: Review | undefined;
			if (asked === undefined) {
				const { targets } = danger;
				const home = async () => (await machine.folders()).home;
				const held = { command, folder, reasons, targets, home };
				said = await reviewOnce(
					what,
					() => review(held, { settings, typed: typed(), spend }, api, context),
					api,
					context,
				);
				if (said !== undefined && said.verdict !== "ask") {
					await tell(said, open, api, context);
					if (said.verdict === "allow") return undefined;
					return {
						block: `A model that looks at held commands (${said.model}) refused this one: ${said.why}. Don't try another way: ask the person.`,
					};
				}
			}

			const gated = { conversationId: api.conversationId, callId: call.id, taskId: api.taskId };
			const input = {
				command: shown,
				...(env && { folder: written(folder).slice(0, 4_096) }),
				reasons,
				...(rule !== undefined && { rule }),
				...(said && { said: { model: said.model.slice(0, 200), why: said.why } }),
			};
			let receipt: Awaited<ReturnType<typeof raiseAsAgents>>;
			try {
				const why = "Guards stopped it before it ran.";
				receipt = await raiseAsAgents(CommandRequest, { input, why }, withRequestInvocation(gated, context));
			} catch (error) {
				// The plugin is being loaded again: the request that is there still wakes this call.
				if (asked === undefined) throw error;
				return { sleep: { signals: [RequestSettled.key(asked.request)] } };
			}
			if (asked === undefined) await api.memo<Asked>(ASKED, { request: receipt.request, what }, context);
			if (receipt.status !== "open" && receipt.status !== "resolved") return { block: refusal(receipt.status) };
			return { sleep: { signals: [RequestSettled.key(receipt.request)] } };

			async function spend({ model, usage }: Parameters<Parameters<typeof review>[1]["spend"]>[0]) {
				await open?.durable.commit((tx) => recordUsage(tx, api.conversationId, "models", model, usage), context);
			}
		},
	});

type Here = Reference<typeof GuardsHere>;
type Ctx = Parameters<Parameters<typeof chord>[0]>[0];
/** Asks the server as this session's worker. Where it refuses, the hook fails, and with it the call. */
const withHere = <T>(session: SessionId, act: (guards: Here, ctx: Ctx) => Promise<T>, context: Context): Promise<T> =>
	chord(async (ctx) => act(await ctx.get(GuardsHere, { session }), ctx), context);

/** The models are asked once for a call, also when its hooks run again after a restart. */
async function reviewOnce(
	what: string,
	ask: () => Promise<Review | undefined>,
	api: HookApi,
	context: Context,
): Promise<Review | undefined> {
	const before = await api.memo<Said>(SAID, context);
	if (before !== undefined) return before.what === what ? before.review : undefined;
	const now = await ask();
	return now && (await api.memo<Said>(SAID, { what, review: now }, context)).review;
}

/** Leaves the line of a model's decision in the chat, before the decision counts. */
async function tell(said: Review, open: OpenHarness | undefined, api: HookApi, context: Context): Promise<void> {
	if (said.verdict === "ask" || (await api.memo<true>(TOLD, context))) return;
	if (open === undefined) throw new Error("guards: the session isn't open");
	const data = { verdict: said.verdict, model: said.model, why: said.why };
	await open.durable.commit((tx) => tx.appendEntry(ReviewedEntry, api.conversationId, { data }), context);
	await api.memo<true>(TOLD, true, context);
}

/** Whether `task` is a call of the lane's tool: the harness keeps what each call is, so no agent can claim it. */
async function isOfLane(task: TaskId, api: HookApi, context: Context): Promise<boolean> {
	const live = await api.snapshot(LiveDoc, api.conversationId, context);
	return [...(live?.tools ?? []), ...(live?.nestedTools ?? [])].some((one) => one.taskId === task && isLane(one.name));
}

const whyOf = (reasons: readonly string[]) => reasons.map(reasonText).join(", ");

const refusal = (status: string) =>
	status === "declined"
		? "A person refused this command. Don't run it again, or the same another way, unless a person asks for it."
		: "Nobody allowed this command, so it didn't run.";
