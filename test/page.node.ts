// The question a page's case answers, on its server: asked by a session's agent, and how it ended there.
import { BACKGROUND_CONTEXT as context, type RequestId, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { RequestOutcomeOf } from "@earendil-works/pi-roam/v1/server";
import { agentAsks, caseServer } from "@earendil-works/pi-roam/v1/testing";
import { CommandRequest } from "../contract.ts";

export async function ask(session: SessionId, command: string, because: string): Promise<RequestId> {
	return agentAsks(caseServer().host, session, CommandRequest, { input: { command, because }, why: "" }, context);
}

export async function ended(request: RequestId): Promise<unknown> {
	return caseServer().host.root(async (ctx) => {
		const { outcome } = await ctx.get(RequestOutcomeOf, { request });
		const end = await until(outcome, ({ kind }) => kind !== "open", ctx);
		return end.kind === "resolved" ? end.result : end.kind;
	}, context);
}
