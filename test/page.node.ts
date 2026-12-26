// The question a page's case answers, on its server: asked by a session's agent, and how it ended there.
import {
	BACKGROUND_CONTEXT as context,
	type IdOf,
	type RequestId,
	type SessionId,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { RequestOutcomeOf } from "@earendil-works/pi-roam/v1/server";
import { agentAsks, caseServer, owner } from "@earendil-works/pi-roam/v1/testing";
import { CommandRequest, RulesKind } from "../contract.ts";

export async function ask(session: SessionId, command: string, because: string): Promise<RequestId> {
	return agentAsks(caseServer().host, session, CommandRequest, { input: { command, because }, why: "" }, context);
}

/** Another Admin's change, made while the page is open. */
export async function change(workspace: WorkspaceId, thing: IdOf<typeof RulesKind>, rules: string): Promise<void> {
	const server = caseServer();
	const other = await server.client(await owner(server, context), context);
	await other.root(async (ctx) => {
		await withTicks(await ctx.get(RulesKind.contract, { workspace, thing }), "edit")!.setRules({ rules }, ctx);
	}, context);
}

export async function ended(request: RequestId): Promise<unknown> {
	return caseServer().host.root(async (ctx) => {
		const { outcome } = await ctx.get(RequestOutcomeOf, { request });
		const end = await until(outcome, ({ kind }) => kind !== "open", ctx);
		return end.kind === "resolved" ? end.result : end.kind;
	}, context);
}
