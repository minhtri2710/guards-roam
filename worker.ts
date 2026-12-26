// The gate on every tool call of every conversation, a script's calls and those of subagents too. It is always installed
// and asks the server for the rules at each pass. Durable blocks a call whose hook throws, so a gate that can't read the
// rules or ask lets nothing through.
import {
	agentTool,
	type Context,
	contribute,
	defineFacet,
	type RequestId,
	SessionRequestWrites,
} from "@earendil-works/pi-roam/v1";
import { TerminalToolsKind } from "@earendil-works/pi-roam/v1/terminals";
import {
	chord,
	defineExtension,
	hook,
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	ToolTask,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { BECAUSE_MAX, COMMAND_MAX, CommandRequest, Gate } from "./contract.ts";
import { guardsPlugin } from "./plugin.ts";
import { decideCommand, decideTool, parseRules, strictest } from "./src/rules.ts";

const BASH = "bash";
const OPEN = agentTool(TerminalToolsKind.name, "open");
const SEND = agentTool(TerminalToolsKind.name, "send");
const TYPED: Readonly<Record<string, string>> = { Enter: "\n", "C-m": "\n", "C-j": "\n", Space: " ", Tab: " " };

/** The command line a call runs or types; undefined for any other tool. */
export function commandOf(name: string, args: Readonly<Record<string, unknown>>): string | undefined {
	if (name === BASH) return String(args.command ?? "");
	const typed = name === OPEN ? [args.command ?? ""] : name === SEND ? args.keys : undefined;
	if (!Array.isArray(typed)) return undefined;
	// In a terminal a carriage return is Enter too.
	return typed
		.map((key) => TYPED[String(key)] ?? String(key))
		.join("")
		.replaceAll("\r", "\n");
}

/** The call as a person reads it, whole: what would hide or turn round text is written out. */
export const shownOf = (name: string, args: Readonly<Record<string, unknown>>) =>
	(name === BASH ? String(args.command) : `${name} ${JSON.stringify(args, null, 2)}`).replace(
		/(?![\n\t])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,
		(mark) => `\\u{${mark.codePointAt(0)!.toString(16)}}`,
	);

const WHY = "The guards ask a person before this runs.";
const ASKED = guardsPlugin.id("asked");
type Asked = { readonly request: RequestId; readonly call: string };

export const gate = hook(ToolTask, {
	beforeTool: async (call, api, context) => {
		const text = await chord(async (ctx) => (await ctx.get(Gate, {})).rules({}, ctx), context);
		const rules = parseRules(text);
		const command = commandOf(call.name, call.arguments);
		const said = [decideTool(rules, call.name), command === undefined ? undefined : decideCommand(rules, command)];
		const decision = strictest(said.filter((one) => one !== undefined));
		const asked = await api.memo<Asked>(ASKED, context);
		if (decision?.verdict === "deny") {
			if (asked !== undefined) await takeBack(asked.request, context);
			return { block: `The guards refuse this (rule: ${decision.because}). Don't do it another way; ask a person.` };
		}
		if (asked === undefined && decision?.verdict !== "ask") return undefined;

		const whole = JSON.stringify([call.name, call.arguments]);
		if (asked !== undefined && asked.call !== whole)
			return { block: "This call changed after a person was asked about it." };
		const settled = asked && (await api.readSignal(RequestSettled, asked.request, context));
		if (settled?.kind === "value") return isYes(settled.value) ? undefined : { block: refusal(settled.value.status) };

		const shown = shownOf(call.name, call.arguments);
		if (shown.length > COMMAND_MAX)
			return { block: `This is too long to show a person whole (${shown.length} characters).` };
		const input = { command: shown, because: (decision?.because ?? "").slice(0, BECAUSE_MAX) };
		const gated = { conversationId: api.conversationId, callId: call.id, taskId: api.taskId };
		let receipt: Awaited<ReturnType<typeof raiseAsAgents>>;
		try {
			// The same call raises the same request again.
			receipt = await raiseAsAgents(CommandRequest, { input, why: WHY }, withRequestInvocation(gated, context));
		} catch (error) {
			if (asked === undefined) throw error;
			return { sleep: { signals: [RequestSettled.key(asked.request)] } };
		}
		if (asked === undefined) await api.memo<Asked>(ASKED, { request: receipt.request, call: whole }, context);
		// Closed while no wake could come.
		if (receipt.status !== "open" && receipt.status !== "resolved") return { block: refusal(receipt.status) };
		return { sleep: { signals: [RequestSettled.key(receipt.request)] } };
	},
});

/** Asks nobody any longer about a call refused without them; a question that can't be taken back runs out by itself. */
const takeBack = (request: RequestId, context: Context) =>
	chord(async (ctx) => {
		if (ctx.principal?.kind !== "worker") return;
		await (await ctx.get(SessionRequestWrites, { session: ctx.principal.session })).withdraw({ request }, ctx);
	}, context).catch(() => {});

const isYes = ({ status, result }: RequestSettledValue) =>
	status === "resolved" && (result as { allow?: unknown } | undefined)?.allow === true;

const refusal = (status: string) =>
	status === "expired" || status === "closed"
		? "Nobody allowed this, so it didn't run."
		: "A person said no to this. Don't do it again, or another way, unless a person asks for it.";

export default defineFacet((host) => {
	contribute(host, guardsPlugin.id("gate"), (self) => {
		self.contribute(HarnessPlugins, [defineExtension({ name: guardsPlugin.id("gate"), hooks: [gate] })]);
	});
});
