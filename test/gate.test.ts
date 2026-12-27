// The gate on a real server with real workers, the test model calling the tools: what runs, what waits for a person, what
// never runs, and what an agent may not do about it.
import assert from "node:assert/strict";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type Host,
	type IdOf,
	idOf,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { type HookApi, type ToolHooks, withChordHost } from "@earendil-works/pi-roam/v1/worker";
import { Gate, RulesKind } from "../contract.ts";
import { guardsPlugin } from "../plugin.ts";
import { DEFAULT_RULES } from "../src/rules.ts";
import { gate } from "../worker.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const RULES = "ask touch *\ndeny mkdir *\nask tool pi__docs__tools__list";

let t: TestServer;
let owner: PagePerson;
let dir: string;
let folder: string;
let plugin: string;
let pi: WorkspaceId;
let home: WorkspaceId;
let rules: IdOf<typeof RulesKind>;

before(async () => {
	dir = mkdtempSync(join(tmpdir(), "guards-"));
	folder = join(dir, "home");
	mkdirSync(folder);
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	// In the owner's plugin folder, as installed: a test's own plugins are required, so they can't be off or broken.
	plugin = join(t.userRoot, "guards-roam");
	for (const file of ["src", ...readdirSync(ROOT).filter((name) => /\.(ts|tsx|json)$/.test(name))])
		cpSync(join(ROOT, file), join(plugin, file), { recursive: true });
	symlinkSync(join(ROOT, "node_modules"), join(plugin, "node_modules"));
	await t.apply(context);
	owner = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	home = await t.host.root(async (ctx) => {
		const input = { folder: ids.folder(folder) };
		const args = { workspace: pi, name: "Home", input, by };
		return (await makeWorkspace(await ctx.get(Things, {}), Project, args, ctx)).workspace;
	}, context);
	rules = await t.host.root(async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: RulesKind.name });
		return (await until(thing, (id) => id !== "", within("the rules", ctx))) as IdOf<typeof RulesKind>;
	}, context);
});
after(async () => {
	await t?.close(context);
	if (dir) rmSync(dir, { recursive: true, force: true });
});

const made = (file: string) => existsSync(join(folder, file));
const as = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(who, context)).root(act, context);
/** As the agents of `session`, over the wire as their worker. */
const asAgents = <A>(session: SessionId, act: (ctx: Call) => Promise<A>): Promise<A> =>
	t.host.root(act, context, { principal: { kind: "worker", session } });
const setRules = (text: string, was?: string) =>
	as(owner, async (ctx) => {
		const held = await ctx.get(RulesKind.contract, { workspace: pi, thing: rules });
		await withTicks(held, "edit")!.setRules({ rules: text, ...(was === undefined ? {} : { was }) }, ctx);
	});

/** A session in Home whose agent makes one call once asked; its first input is sent. */
async function calling(tool: string, args: Readonly<Record<string, string | string[]>>): Promise<SessionId> {
	const script = [callAnswer(tool, args), "Done."];
	const provider = await testModelProvider(t, { workspace: home, by: owner, script }, context);
	const session = await t.host.root(async (ctx) => {
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const by = { kind: "person", person: owner.person } as const;
		const args = { workspace: home, name: "Errands", input: { model }, by };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace);
	}, context);
	await as(owner, async (ctx) => {
		const send = withTicks(await conversationOf(session, ctx), "send")!;
		await send.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
	return session;
}
const bash = (command: string) => calling("bash", { command });
const inScript = (tool: string, args: unknown) =>
	calling("codemode", {
		code: `try { return await tools.${tool}(${JSON.stringify(args)}); } catch (error) { return String(error); }`,
	});

async function conversationOf(session: SessionId, ctx: Call) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
	const { main } = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const conversation = (await until(main, (key) => key !== null, within("the conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation });
}

const textOf = (entry: ConversationView["entries"][number] | undefined) => {
	const content = entry?.model?.[0]?.content;
	if (!Array.isArray(content)) return "";
	return content.map((part) => (part.type === "text" ? part.text : "")).join("");
};
/** Waits until the agent is done; what its call answered it. */
const result = (session: SessionId): Promise<string> =>
	as(owner, async (ctx) => {
		const { view } = withTicks(await conversationOf(session, ctx), "read")!;
		const isDone = (now: ConversationView | null) =>
			now?.entries.some((entry) => entry.kind === "pi.assistant" && textOf(entry) === "Done.") === true;
		const now = (await until(view, (each) => isDone(each as ConversationView | null), within("the end", ctx)))!;
		return textOf((now as ConversationView).entries.findLast((entry) => entry.kind === "pi.tool-result"));
	});

/** Waits for the question the owner is asked. */
const question = (): Promise<RequestId> =>
	as(owner, async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		const watching = await inbox.revision.watch(ctx);
		try {
			for (;;) {
				const revision = inbox.revision.value;
				const [row] = (await inbox.actionablePage({ limit: 1 }, ctx)).rows;
				if (row !== undefined) return row.request;
				await until(inbox.revision, (now) => now !== revision, within("a question", ctx));
			}
		} finally {
			await watching.stop();
		}
	});
const open = () => as(owner, async (ctx) => (await ctx.get(RequestInbox, {})).count({}, ctx));
const answer = (request: RequestId, allow: boolean) =>
	as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow } }, ctx));

it("starts with the default rules", async () => {
	const text = await as(owner, async (ctx) => {
		const held = await ctx.get(RulesKind.contract, { workspace: pi, thing: rules });
		return withTicks(held, "read")!.rules.value;
	});
	assert.equal(text, DEFAULT_RULES);
	await setRules(RULES);
});

it("refuses a change made from rules that somebody changed since", async () => {
	await assert.rejects(setRules("otherwise allow", DEFAULT_RULES), /changed since/);
	await setRules(RULES, RULES);
});

it("runs what no rule names, and asks nobody", async () => {
	await result(await bash("echo a > free.txt"));
	assert.ok(made("free.txt"));
	assert.equal(await open(), 0);
});

it("never runs what is denied, and asks nobody", async () => {
	assert.match(await result(await bash("ls && mkdir denied")), /guards refuse this \(rule: deny mkdir \*\)/);
	assert.equal(made("denied"), false);
	assert.equal(await open(), 0);
});

it("runs a command after a yes, not before", async () => {
	const session = await bash("touch yes.txt");
	const request = await question();
	assert.equal(made("yes.txt"), false);
	await answer(request, true);
	await result(session);
	assert.ok(made("yes.txt"));
});

it("doesn't run it after a no or a decline", async () => {
	const no = await bash("touch no.txt");
	await answer(await question(), false);
	assert.match(await result(no), /A person said no/);
	const declined = await bash("touch no.txt");
	const request = await question();
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
	assert.match(await result(declined), /A person said no/);
	assert.equal(made("no.txt"), false);
});

it("asks about a script's calls, a terminal's commands and a tool a rule names", async () => {
	const terminal = "pi__terminals__tools__";
	for (const [tool, args] of [
		["bash", { command: "touch nested.txt" }],
		[`${terminal}open`, { command: "touch nested.txt" }],
		[`${terminal}send`, { window: 1, keys: ["touch", "Space", "nested.txt", "Enter"] }],
		[`${terminal}send`, { window: 1, keys: ["ls\rtouch nested.txt\r"] }],
		[`${terminal}send`, { window: 1, keys: ["tox", "BSpace", "uch nested.txt", "Enter"] }],
		["pi__docs__tools__list", {}],
	] as const) {
		const session = await inScript(tool, args);
		await answer(await question(), false);
		assert.match(await result(session), /A person said no/, tool);
	}
	assert.equal(made("nested.txt"), false);
});

it("shows a person the whole command, hidden marks written out", async () => {
	const session = await bash("touch a\u202eb.txt; echo c");
	const request = await question();
	const read = await as(owner, async (ctx) => (await ctx.get(Request, { request })).read!({}, ctx));
	assert.match(JSON.stringify(read), /touch a\\\\u\{202e\}b\.txt; echo c/);
	await answer(request, false);
	await result(session);
	const long = await calling("codemode", {
		code: 'try { await tools.bash({ command: "touch " + "a".repeat(20000) }); } catch (error) { return String(error); }',
	});
	assert.match(await result(long), /too long to show/);
});

/** The gate itself on a bash call of `command`, its server and its memory given. */
const judged = (command: string, root: (act: (ctx: Call) => Promise<unknown>) => Promise<unknown>, api: object) => {
	const { beforeTool } = gate.handlers as Pick<ToolHooks, "beforeTool">;
	return beforeTool(
		{ type: "toolCall", id: "c", name: "bash", arguments: { command } },
		api as HookApi,
		withChordHost({ root } as unknown as Host<PiRoamPrincipal>, context),
	);
};

it("holds a yes to the call a person read", async () => {
	const session = await bash("echo a");
	await result(session);
	// Asked about as "touch first.txt", with a yes.
	const asked = { request: "r", call: JSON.stringify(["bash", { command: "touch first.txt" }]) };
	const settled = { kind: "value", value: { status: "resolved", result: { allow: true } } };
	const api = { memo: async () => asked, readSignal: async () => settled };
	const root = (act: (ctx: Call) => Promise<unknown>) => asAgents(session, act);
	assert.equal(await judged("touch first.txt", root, api), undefined);
	const { block } = (await judged("touch second.txt", root, api)) as { block: string };
	assert.match(block, /changed after a person was asked/);
});

it("refuses a call whose question closed while no wake could come", async () => {
	for (const status of ["closed", "expired", "declined"]) {
		const answers = [RULES, { request: "r", status }];
		const api = { memo: async () => undefined, readSignal: async () => undefined };
		const { block } = (await judged("touch a", async () => answers.shift(), api)) as { block: string };
		assert.match(block, /didn't run|said no/, status);
	}
});

it("takes its question back when a rule now denies the call", async () => {
	const session = await bash("touch back.txt");
	await question();
	await setRules(`${RULES}\ndeny touch back*`);
	t = await t.restart(context);
	assert.match(await result(session), /rule: deny touch back\*/);
	assert.equal(await open(), 0);
	assert.equal(made("back.txt"), false);
	await setRules(RULES);
});

it("holds a yes to the rules of now", async () => {
	const session = await bash("touch late.txt");
	const request = await question();
	await setRules(`${RULES}\ndeny touch late*`);
	await answer(request, true);
	assert.match(await result(session), /rule: deny touch late\*/);
	assert.equal(made("late.txt"), false);
	await setRules(RULES);
});

it("keeps a question over a restart of Pi", async () => {
	const session = await bash("touch restart.txt");
	const request = await question();
	t = await t.restart(context);
	assert.equal(made("restart.txt"), false);
	await answer(request, true);
	await result(session);
	assert.ok(made("restart.txt"));
});

it("takes no answer from a Viewer, but from a Participant", async () => {
	const viewer = await person(t, { name: "Vi", in: [home], role: "viewer" }, context);
	const participant = await person(t, { name: "Pa", in: [home], role: "participant" }, context);
	const session = await bash("touch role.txt");
	const request = await question();
	const yes = (who: PagePerson) =>
		as(who, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow: true } }, ctx));
	await assert.rejects(yes(viewer), /the request is not given to this caller/);
	await yes(participant);
	await result(session);
	assert.ok(made("role.txt"));
});

it("lets no agent change the rules or answer, whatever its role", async () => {
	const session = await bash("touch agent.txt");
	const request = await question();
	await as(owner, async (ctx) => {
		const share = withTicks(await ctx.get(Workspace, { workspace: pi }), "share")!;
		await share.setRole({ party: { kind: "agent", session }, role: "admin" }, ctx);
	});
	await asAgents(session, async (ctx) => {
		const held = await ctx.get(RulesKind.contract, { workspace: pi, thing: rules });
		assert.deepEqual([held.granted.has("read"), held.granted.has("edit")], [true, false]);
		assert.equal((held as { setRules?: unknown }).setRules, undefined);
		// An Admin's Move is given, and doesn't reach a seeded thing.
		const move = withTicks(await ctx.get(Workspace, { workspace: pi }), "move")!;
		await assert.rejects(async () => move.removeThing({ thing: rules }, ctx), /is fixed in its workspace/);
	});
	await assert.rejects(
		asAgents(session, (ctx) => ctx.get(Request, { request })),
		/the request is not given to this caller/,
	);
	assert.equal(made("agent.txt"), false);
	await answer(request, false);
	await result(session);
});

it("guards a session that hides the rules", async () => {
	await as(owner, async (ctx) => {
		const hide = withTicks(await ctx.get(Workspace, { workspace: home }), "hide")!;
		await hide.hideThing({ thing: rules, shown: false }, ctx);
	});
	const session = await bash("touch hidden.txt");
	await answer(await question(), false);
	await result(session);
	assert.equal(made("hidden.txt"), false);
});

it("saves no text with a line that is no rule", async () => {
	await assert.rejects(setRules("ask touch *\nakss rm *"), /no rule in line 2/);
	await assert.rejects(
		as(owner, async (ctx) => (await ctx.get(Gate, {})).rules({}, ctx)),
		/a session's worker asks this/,
	);
});

it("guards nothing while switched off, as the README says: a waiting call runs unanswered", async () => {
	const turn = (on: boolean) =>
		as(owner, async (ctx) => {
			const plugins = await ctx.get(ControlPlugins, {});
			await plugins.switch({ plugins: [guardsPlugin.name], on, others: "leave" }, ctx);
		});
	const session = await bash("touch off.txt");
	await question();
	await turn(false);
	await result(session);
	assert.ok(made("off.txt"));
	await turn(true);
	assert.match(await result(await bash("mkdir denied")), /guards refuse this/);
});

it("guards nothing with a broken worker part, as the README says: a waiting call runs unanswered", async () => {
	const worker = join(plugin, "worker.ts");
	const text = readFileSync(worker, "utf8");
	const session = await bash("touch waiting.txt");
	await question();
	for (const broken of ['throw new Error("broken");', "syntax error ("]) {
		writeFileSync(worker, broken);
		await t.apply(context);
		await result(await bash("mkdir denied"));
		assert.ok(made("denied"), broken);
		rmSync(join(folder, "denied"), { recursive: true });
	}
	await result(session);
	assert.ok(made("waiting.txt"));
	writeFileSync(worker, text);
	await t.apply(context);
	assert.match(await result(await bash("mkdir denied")), /guards refuse this/);
});

it("doesn't run a call it can't ask about", async () => {
	const server = join(plugin, "server.ts");
	const text = readFileSync(server, "utf8");
	const broken = text.replace("serveRequestTypes(self, [CommandRequest]);", "serveRequestTypes(self, []);");
	assert.notEqual(broken, text);
	writeFileSync(server, broken);
	await t.apply(context);
	assert.match(await result(await bash("touch unasked.txt")), /blocked/);
	assert.equal(made("unasked.txt"), false);
	writeFileSync(server, text);
	await t.apply(context);
});

it("runs nothing while it can't read the rules", async () => {
	const server = join(plugin, "server.ts");
	const text = readFileSync(server, "utf8");
	const broken = text.replace("return read.rules.value;", 'throw new Error("guards: broken");');
	assert.notEqual(broken, text);
	writeFileSync(server, broken);
	await t.apply(context);
	assert.match(await result(await bash("echo a > broken.txt")), /broken/);
	assert.equal(made("broken.txt"), false);
	assert.deepEqual(t.errors, []);
});
