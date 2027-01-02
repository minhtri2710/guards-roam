import {
	allow,
	type Ctx,
	constant,
	defineFacet,
	deny,
	idOf,
	isChordError,
	type PiRoamPrincipal,
	type SessionId,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { ServerRuntime, serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { CommandRequest, FIRST_SETTINGS, GuardsHere, GuardsKind, Settings } from "./contract.ts";
import { guardsPlugin } from "./plugin.ts";

const SettingsValue = guardsPlugin.thingValue(GuardsKind, "settings", {
	version: 1,
	schema: Settings,
	empty: FIRST_SETTINGS,
});

/** A session's id is its workspace's. */
const workspaceOf = (session: SessionId) => session as unknown as WorkspaceId;

const cleaned = (lines: readonly string[]) => [
	...new Set(lines.map((line) => line.trim().replace(/\s+/g, " ")).filter((line) => line !== "")),
];

const rowsAt = async (workspace: WorkspaceId, root: Ctx<PiRoamPrincipal>) => {
	const { list } = await root.get(ThingsList, { workspace, kind: GuardsKind.name, from: "" });
	return (await until(list, () => true, root)).rows;
};

export default defineFacet((host, self) => {
	serveRequestTypes(self, [CommandRequest]);
	thingServer(host, GuardsKind, {
		values: [SettingsValue],
		implement: ({ thing, workspace, self }) => {
			const stored = SettingsValue.at(self, thing);
			const runtime = self.registry(ServerRuntime);
			return {
				settings: () => stored.value,
				set: ({ deny, ask, ...next }, ctx) =>
					stored.update(
						(now) => ({
							...now,
							...next,
							...(deny && { deny: cleaned(deny) }),
							...(ask && { ask: cleaned(ask) }),
						}),
						ctx,
					),
				classifiers: (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						const models = await root.get(SessionModels, { workspace, agents: "new" });
						await until(models.complete, (complete) => complete, root);
						return withTicks(models, "worker")!.typed({ type: "classifier" }, root);
					}, ctx),
			};
		},
	});
	host.serve(
		GuardsHere,
		({ session }, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			return {
				// A place where people hid all of Guards' settings has the first ones: they hold commands.
				now: (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						const workspace = workspaceOf(session);
						const row = (await rowsAt(workspace, root)).findLast(({ hidden }) => !hidden);
						if (row === undefined) return FIRST_SETTINGS;
						const held = await root.get(GuardsKind.contract, { workspace, thing: idOf(GuardsKind, row)! });
						return withTicks(held, "read")!.settings.value;
					}, ctx),
				isOurs: ({ workspace = workspaceOf(session), thing }, ctx) =>
					runtime.value.host.root(async (root) => {
						try {
							return (await rowsAt(workspace, root)).some((row) => row.thing === thing);
						} catch (error) {
							// No such place: the tool says so itself.
							if (isChordError(error)) return false;
							throw error;
						}
					}, ctx),
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("guards: a session's own worker only"),
				),
		},
	);
});
