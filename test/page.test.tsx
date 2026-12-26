// The rules' settings and the question in a page of a real browser on a real Pi.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type IdOf, type RequestId, type Source, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { RequestSheet, useRequest, useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { RulesKind } from "../contract.ts";
import { RulesSettings, SETTINGS_READ } from "../settings.tsx";
import { DEFAULT_RULES } from "../src/rules.ts";
import { ask, ended } from "./page.node.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

type Rules = IdOf<typeof RulesKind>;
function Shown({ rules, at }: { rules: Rules; at: WorkspaceId }) {
	const hold = useThing(RulesKind, at, rules, SETTINGS_READ);
	return hold.kind === "ready" ? (
		<RulesSettings held={hold.held} kept={null} readOnly={false} route={NO_ROUTE} thing={rules} workspace={at} />
	) : null;
}

const Question = ({ request }: { request: RequestId }) => <RequestSheet state={useRequest(request)} />;

async function settings(as: "owner" | "editor") {
	const on = await componentPage({ as });
	const row = (await on.things.placesIn(on.pi)).find(({ kind }) => kind === RulesKind.name)!;
	on.render(<Shown rules={row.thing as Rules} at={as === "owner" ? on.pi : on.team} />);
	return on;
}
const saves = (on: ComponentPage) => on.calls.log.filter(({ method }) => method === "setRules").map(({ args }) => args);

it("saves the rules a person wrote, and no line that is no rule", async () => {
	const on = await settings("owner");
	const field = (await on.screen.findByRole("textbox", { name: "Rules" })) as HTMLTextAreaElement;
	assert.equal(field.value, DEFAULT_RULES);
	const save = on.screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
	assert.equal(save.disabled, true);
	await on.loaded();
	await on.user.click(field);
	await on.user.keyboard("{Control>}{End}{/Control}");
	field.setSelectionRange(field.value.length, field.value.length);
	await on.user.keyboard("aks x");
	await on.screen.findByText(/nothing is saved: line \d+/);
	assert.equal(save.disabled, true);
	await on.user.keyboard("{Backspace}{Backspace}{Backspace}{Backspace}sk x");
	await waitFor(() => assert.equal(save.disabled, false));
	await on.user.click(save);
	await waitFor(() => assert.deepEqual(saves(on), [[{ rules: `${DEFAULT_RULES}ask x` }]]));
	await waitFor(() => assert.equal(save.disabled, true));
	assert.equal(field.value, `${DEFAULT_RULES}ask x`);
	await on.setViewport({ width: 390, height: 844, phone: true });
	assert.ok(document.documentElement.scrollWidth <= innerWidth, "fits a phone");
});

it("only shows the rules to one who is no Admin of Pi", async () => {
	const on = await settings("editor");
	assert.ok(await on.screen.findByText(/^# allow, ask or deny, then a command/));
	assert.equal(on.screen.queryAllByRole("textbox").length + on.screen.queryAllByRole("button").length, 0);
});

it("asks with the whole command and its rule, says what switching Guards off does, and takes a yes", async () => {
	const on = await componentPage({ as: "participant" });
	const workspace = await on.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: on.team,
		name: "Shop",
		input: { model: null },
		by: BY,
	});
	const request = await ask(sessionOf(workspace)!, "cd a &&\n  rm -rf b", "ask rm * -r*");
	on.render(<Question request={request} />);
	assert.ok(await on.screen.findByText(/cd a &&\s+rm -rf b\s+Rule: ask rm \* -r\*/));
	await on.loaded();
	assert.ok(on.screen.getByText(/Answer before you switch Guards off or remove it, or the command runs\./));
	await on.user.click(on.screen.getByRole("button", { name: "Yes" }));
	assert.deepEqual(await ended(request), { allow: true });
});
