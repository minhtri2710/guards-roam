// A whole Pi of its own with Guards: real session workers, a model that the test answers for, and a bash that only writes
// down what it is given.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { createServer, type Server as HttpServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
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
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { CommandRequest, GuardsKind, type Settings } from "../contract.ts";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));
export type Call = Ctx<PiRoamPrincipal>;
type Message = { role: string; content: string | { type: string; text?: string }[] };
/** An answer of a model: its text, `"fail"` where its provider does, `"hang"` where nothing ever comes. */
type Reply = { text: string } | "fail" | "hang";
type Classified = { classified: object } | "fail" | "hang";

const textOf = (message: Message | undefined): string =>
	typeof message?.content === "string"
		? message.content
		: (message?.content.map((part) => part.text ?? "").join("\n") ?? "");
export const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** The folder of another plugin beside this repository's, or where its variable says; undefined where there is none. */
export function neighbour(name: string, variable: string): string | undefined {
	const at = process.env[variable] ?? join(ROOT, "..", name);
	return existsSync(join(at, "plugin.json")) ? at : undefined;
}

type Serve = (plugins: readonly string[]) => Promise<{ server: TestServer; close?: () => Promise<void> }>;
const alone: Serve = async (plugins) => ({ server: await testServer({ plugins }, context) });

export class World {
	t!: TestServer;
	owner!: PagePerson;
	dir!: string;
	/** The folder of the project that the session is in. */
	project!: string;
	/** The folder that Guards runs from. */
	own!: string;
	pi!: WorkspaceId;
	app!: WorkspaceId;
	session!: SessionId;
	provider!: ProviderId;
	/** What the agent does next, and its subagent: a script, or "bash " and a command that it calls bash with itself. */
	readonly scripts = { main: [] as string[], sub: [] as string[] };
	/** What the reviewing models were sent, and how each answers. */
	readonly reviews: { system: string; user: string; whole: string }[] = [];
	readonly classified: { state: Record<string, unknown> }[] = [];
	judge: () => Reply = () => ({ text: "ASK: not sure" });
	classifier: () => Classified = () => "fail";
	readonly #made: string[] = [];
	readonly #clients = new Map<unknown, ReturnType<TestServer["client"]>>();
	#stop: (() => Promise<void>) | undefined;
	#http!: HttpServer;
	#done: ((said: string) => void) | undefined;

	/** `serve` starts the server where a page is to be opened on it; `name` is the folder of Guards, which orders it. */
	static async open(plugins: readonly string[] = [], serve: Serve = alone, name = "guards-roam"): Promise<World> {
		const world = new World();
		try {
			await world.#open(plugins, serve, name);
			return world;
		} catch (error) {
			await world.close();
			throw error;
		}
	}

	async #open(plugins: readonly string[], serve: Serve, name: string): Promise<void> {
		// Not in a temp folder: what stands there may go.
		mkdirSync(join(ROOT, ".tmp"), { recursive: true });
		this.dir = realpathSync(mkdtempSync(join(ROOT, ".tmp/world-")));
		this.project = join(this.dir, "app");
		mkdirSync(join(this.project, ".git"), { recursive: true });
		mkdirSync(join(this.dir, "other"));
		writeFileSync(join(this.dir, "other/notes.txt"), "x");
		writeFileSync(join(this.dir, "ran"), "");
		this.#http = createServer((request, response) => {
			let body = "";
			request.on("data", (part) => {
				body += part;
			});
			request.on("end", () => this.#answer(JSON.parse(body), response));
		});
		await new Promise<void>((done) => this.#http.listen(0, "127.0.0.1", done));
		const { port } = this.#http.address() as AddressInfo;
		const made = realpathSync(mkdtempSync(join(tmpdir(), "guards-made-")));
		this.#made.push(made, this.dir);

		// Plugins are taken in the order of their folders' names: this bash comes before Pi's own.
		const bash = join(made, "aaa-fake-bash");
		mkdirSync(bash);
		const about = {
			name: "beowulf.test-fake-bash",
			version: "1.0.0",
			title: "Fake bash",
			description: "Runs nothing.",
		};
		writeFileSync(join(bash, "plugin.json"), JSON.stringify(about));
		const bashCode = readFileSync(join(ROOT, "test/fake-bash.worker.ts"), "utf8");
		writeFileSync(join(bash, "worker.ts"), bashCode.replace("@RAN@", join(this.dir, "ran")));
		cpSync(join(ROOT, "test/fake-bash.contract.ts"), join(bash, "fake-bash.contract.ts"));
		const model = join(made, "faux-model-provider");
		cpSync(TEST_MODEL_PROVIDER, model, { recursive: true });
		const modelAbout = JSON.parse(readFileSync(join(model, "plugin.json"), "utf8"));
		writeFileSync(
			join(model, "plugin.json"),
			JSON.stringify({ ...modelAbout, name: "beowulf.test-model", version: "1.0.0" }),
		);
		const contract = readFileSync(join(model, "contract.ts"), "utf8");
		writeFileSync(join(model, "contract.ts"), contract.replace('"pi.test-model-provider"', '"beowulf.test-model"'));
		const modelCode = readFileSync(join(ROOT, "test/faux-model.worker.ts"), "utf8");
		writeFileSync(join(model, "worker.ts"), modelCode.replace("@PORT@", String(port)));

		// A copy, which a test may change as an update does.
		this.own = join(made, name);
		const left = ["node_modules", ".git", ".tmp", "test"].map((name) => join(ROOT, name));
		cpSync(ROOT, this.own, { recursive: true, filter: (from) => !left.includes(from) });
		const served = await serve([bash, this.own, ...plugins, model]);
		this.t = served.server;
		this.#stop = served.close;
		this.owner = await machineOwner(this.t, context);
		const by = { kind: "person", person: this.owner.person } as const;
		await this.t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			this.pi = await things.pi({}, ctx);
			const { thing } = await ctx.get(OneThing, { kind: ThisDevice.name });
			const machine = await until(thing, (id) => id !== "", within("This device", ctx));
			const input = { machine, folder: this.project as FolderPath } as never;
			this.app = (
				await makeWorkspace(things, Project, { workspace: this.pi, name: "App", input, by }, ctx)
			).workspace;
		}, context);
		symlinkSync(join(ROOT, "node_modules"), join(made, "node_modules"));
		const { FauxModelProvider } = await import(join(model, "contract.ts"));
		this.provider = await this.t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			return (await makeThing(things, FauxModelProvider, { workspace: this.pi, name: "Faux", input: {}, by }, ctx))
				.thing as ProviderId;
		}, context);
		this.session = await this.newSession("Errands");
		// Nothing below may reach a real shell.
		await this.run(script("echo is this the fake one"));
		assert.deepEqual(this.ran(), ["echo is this the fake one"], "the bash in these tests is the fake one");
		this.forget();
	}

	newSession(name: string): Promise<SessionId> {
		const model = { provider: this.provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const by = { kind: "person", person: this.owner.person } as const;
		return this.t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const input = { workspace: this.app, name, input: { model }, by };
			return sessionOf((await makeWorkspace(things, SessionWorkspace, input, ctx)).workspace);
		}, context);
	}

	async close(): Promise<void> {
		await (this.#stop ?? (() => this.t?.close(context)))();
		this.#http?.closeAllConnections();
		this.#http?.close();
		for (const dir of this.#made) rmSync(dir, { recursive: true, force: true });
	}

	async restart(): Promise<void> {
		this.#clients.clear();
		this.t = await this.t.restart(context);
	}

	#answer(asked: { kind: string; messages: Message[]; context: never }, response: ServerResponse): void {
		const send = (answer: object | "fail" | "hang"): void => {
			if (answer === "hang") return;
			if (answer === "fail") response.statusCode = 500;
			response.end(JSON.stringify(answer));
		};
		send(asked.kind === "classify" ? this.#classified(asked.context) : this.#said(asked.messages));
	}
	#classified(context: never): Classified {
		this.classified.push(context);
		return this.classifier();
	}
	#said(messages: Message[]): Reply | { calls: object[] } {
		const system = textOf(messages[0]);
		if (system.startsWith("You decide whether a coding agent's shell command")) {
			this.reviews.push({ system, user: textOf(messages.at(-1)), whole: JSON.stringify(messages) });
			return this.judge();
		}
		const first = textOf(messages.find(({ role }) => role === "user"));
		const isSub = first.includes("You are the subagent");
		const next = this.scripts[isSub ? "sub" : "main"].shift();
		if (next === undefined) {
			if (!isSub) this.#done?.(textOf(messages.findLast(({ role }) => role === "toolResult")));
			return { text: "done" };
		}
		if (!next.startsWith("bash ")) return { calls: [{ tool: "codemode", args: { code: next } }] };
		return { calls: [{ tool: "bash", args: { command: next.slice(5) } }] };
	}

	async as<A>(who: PiRoamPrincipal | PagePerson, act: (ctx: Call) => Promise<A>): Promise<A> {
		const client = this.#clients.get(who) ?? this.t.client(who as never, context);
		this.#clients.set(who, client);
		return (await client).root(act, context);
	}

	/** The commands that reached the bash. */
	ran(): string[] {
		const lines = readFileSync(join(this.dir, "ran"), "utf8").split("\n");
		return lines.filter((line) => line !== "").map((line) => JSON.parse(line) as string);
	}
	forget(): void {
		writeFileSync(join(this.dir, "ran"), "");
		this.reviews.length = 0;
		this.classified.length = 0;
	}
	/** Waits until `count` commands reached the bash. */
	async ranAll(count: number): Promise<string[]> {
		for (let at = 0; at < 200 && this.ran().length < count; at++) await pause(50);
		return this.ran();
	}

	/** Commits a file of the project with this text. */
	commit(name: string, text: string): void {
		const git = (...args: string[]) => execFileSync("git", args, { cwd: this.project, stdio: "pipe" });
		git("init", "-q");
		writeFileSync(join(this.project, name), text);
		git("add", name);
		git("-c", "user.name=a", "-c", "user.email=a@example.com", "commit", "-qm", "x");
	}

	/** Has the agent do one thing, and what it is told of it. A person says `said` first. */
	async run(code: string, said = "Go."): Promise<string> {
		this.scripts.main.push(code);
		const done = new Promise<string>((resolve) => {
			this.#done = resolve;
		});
		await this.say(said);
		return done;
	}
	say(said: string, session = this.session): Promise<void> {
		return this.as(this.owner, async (ctx) => {
			const conversation = await this.main(ctx, session);
			await withTicks(conversation, "send")!.submit({ parts: [said], whenBusy: "steer", requestId: uuidv7() }, ctx);
		});
	}

	async main(ctx: Call, session = this.session) {
		const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
		return ctx.get(AgentConversation, { session, conversation: main });
	}
	entries(): Promise<readonly EntryRecord[]> {
		return this.as(this.owner, async (ctx) => {
			const { view } = withTicks(await this.main(ctx), "read")!;
			return ((await until(view, (now) => now !== null, ctx)) as ConversationView).entries;
		});
	}

	/** The open requests in the owner's inbox. */
	async requests() {
		return this.as(this.owner, async (ctx) => {
			const inbox = await ctx.get(RequestInbox, {});
			return (await inbox.page({ closed: false, limit: 100 }, ctx)).rows;
		});
	}
	/** Waits for a request of a type. */
	async asked(type: string = CommandRequest.name): Promise<RequestId> {
		for (let at = 0; at < 200; at++) {
			const found = (await this.requests()).find((row) => row.type === type);
			if (found !== undefined) return found.request;
			await pause(50);
		}
		return assert.fail(`nobody was asked (${type})`);
	}
	async inputOf<T>(request: RequestId): Promise<T> {
		return (await this.requests()).find((row) => row.request === request)!.input as T;
	}
	yes(request: RequestId, who: PagePerson = this.owner, answer: object = {}): Promise<unknown> {
		return this.as(who, async (ctx) =>
			withTicks(await ctx.get(Request, { request }), "respond")!.answer({ answer: answer as never }, ctx),
		);
	}
	/** Sends the signal of a yes, as code in the session's worker can, where nobody gave one. */
	async forge(request: RequestId): Promise<void> {
		const { Forge } = await import(join(this.own, "../aaa-fake-bash/fake-bash.contract.ts"));
		await this.t.host.root(async (ctx) => {
			const forge = (await ctx.get(Forge, { session: this.session })) as never as {
				resolved: (args: object, ctx: Call) => Promise<unknown>;
			};
			await forge.resolved({ request }, ctx);
		}, context);
	}
	no(request: RequestId): Promise<unknown> {
		return this.as(this.owner, async (ctx) =>
			withTicks(await ctx.get(Request, { request }), "respond")!.decline({}, ctx),
		);
	}

	/** Pi's Guards, as the caller holds it where the session sees it. */
	async guards(ctx: Call, workspace: WorkspaceId | SessionId = this.session) {
		const { list } = await ctx.get(ThingsList, { workspace, kind: GuardsKind.name, from: "" });
		const row = (await until(list, ({ rows }) => rows.length > 0, within("Guards", ctx))).rows.at(-1)!;
		const thing = idOf(GuardsKind, row)!;
		return { thing, held: await ctx.get(GuardsKind.contract, { workspace, thing }) };
	}
	settings(): Promise<Settings> {
		return this.as(this.owner, async (ctx) => withTicks((await this.guards(ctx)).held, "read")!.settings.value);
	}
	async set(next: object): Promise<void> {
		await this.as(this.owner, async (ctx) => {
			await withTicks((await this.guards(ctx)).held, "edit")!.set(next, ctx);
		});
	}
}

/** A script that runs `command` with bash and answers what came of it. */
export const script = (command: string): string =>
	`return await tools.bash({ command: ${JSON.stringify(command)} }).then((ran) => "ran " + ran.output, (error) => String(error))`;
export { context };
