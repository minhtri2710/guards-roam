// The rules' settings and the question in a page of a real browser on a real Pi.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type IdOf, type RequestId, type Source, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { RequestSheet, useRequest, useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor, within } from "@testing-library/dom";
import { RulesKind } from "../contract.ts";
import { RulesSettings, SETTINGS_READ } from "../settings.tsx";
import { DEFAULT_RULES } from "../src/rules.ts";
import { ask, change, ended } from "./page.node.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

type Rules = IdOf<typeof RulesKind>;
function Shown({ rules, at, readOnly = false }: { rules: Rules; at: WorkspaceId; readOnly?: boolean }) {
	const hold = useThing(RulesKind, at, rules, SETTINGS_READ);
	return hold.kind === "ready" ? (
		<RulesSettings held={hold.held} kept={null} readOnly={readOnly} route={NO_ROUTE} thing={rules} workspace={at} />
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
	await on.user.click(await on.screen.findByRole("button", { name: "Edit as text" }));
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
	await waitFor(() => assert.deepEqual(saves(on), [[{ rules: `${DEFAULT_RULES}ask x`, was: DEFAULT_RULES }]]));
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

it("shows the rules as Block, Ask me and Allow, adds one in steps and removes one, and keeps the rest of the text", async () => {
	const on = await settings("owner");
	const list = (name: string) => on.screen.getByRole("region", { name });
	await on.screen.findByRole("region", { name: "Ask me" });
	await on.loaded();
	assert.ok(within(list("Ask me")).getByText("sudo *"));
	assert.ok(within(list("Ask me")).getByText("pi__control__plugins__switch"));
	assert.ok(within(list("Block")).getByText("No rules"));
	const press = (name: string) => on.user.click(on.screen.getByRole("button", { name }));

	await press("Add a rule");
	assert.equal(on.screen.queryByRole("button", { name: "A command" }), null);
	await press("Block");
	await press("A command");
	const add = on.screen.getByRole("button", { name: "Save this rule" }) as HTMLButtonElement;
	assert.equal(add.disabled, true);
	await on.user.type(on.screen.getByRole("textbox", { name: "Which command" }), "tool x");
	assert.equal(add.disabled, true, "a command rule doesn't turn into a tool rule");
	await on.user.clear(on.screen.getByRole("textbox", { name: "Which command" }));
	await on.user.type(on.screen.getByRole("textbox", { name: "Which command" }), " git  push * ");
	assert.ok(on.screen.getByText("Block: git push *"));
	assert.ok(on.screen.getByText("In the text: deny git push *"));
	assert.equal(saves(on).length, 0);
	await on.user.click(add);
	const added = `${DEFAULT_RULES}deny git push *\n`;
	await waitFor(() => assert.ok(within(list("Block")).getByText("git push *")));
	assert.deepEqual(saves(on), [[{ rules: added, was: DEFAULT_RULES }]]);

	// The form closes once the rule is saved, and the lists move up.
	await on.screen.findByRole("button", { name: "Add a rule" });
	await on.loaded();
	await press("Remove Ask me: sudo *");
	await on.user.click(await on.screen.findByRole("button", { name: "Remove" }));
	await waitFor(() => assert.equal(within(list("Ask me")).queryByText("sudo *"), null));
	const removed = added.replace("ask sudo *\n", "");
	assert.deepEqual(saves(on)[1], [{ rules: removed, was: added }]);

	await press("Edit as text");
	const field = (await on.screen.findByRole("textbox", { name: "Rules" })) as HTMLTextAreaElement;
	assert.equal(field.value, removed);
	await on.user.type(field, "x");
	assert.equal((on.screen.getByRole("button", { name: "Add a rule" }) as HTMLButtonElement).disabled, true);
	assert.equal((on.screen.getByRole("button", { name: "Remove Ask me: dd *" }) as HTMLButtonElement).disabled, true);
	await press("Discard");
	assert.equal(field.value, removed);
	assert.equal((on.screen.getByRole("button", { name: "Add a rule" }) as HTMLButtonElement).disabled, false);
	await on.setViewport({ width: 390, height: 844, phone: true });
	assert.ok(document.documentElement.scrollWidth <= innerWidth, "fits a phone");
});

it("gives an Admin no controls where the page is read only", async () => {
	const on = await componentPage({ as: "owner" });
	const row = (await on.things.placesIn(on.pi)).find(({ kind }) => kind === RulesKind.name)!;
	on.render(<Shown rules={row.thing as Rules} at={on.pi} readOnly />);
	await on.screen.findByRole("region", { name: "Ask me" });
	await on.loaded();
	assert.equal(on.screen.queryAllByRole("textbox").length + on.screen.queryAllByRole("button").length, 0);
});

it("saves no text over another Admin's change, and keeps what was typed until it is discarded", async () => {
	const on = await settings("owner");
	const rules = (await on.things.placesIn(on.pi)).find(({ kind }) => kind === RulesKind.name)!.thing as Rules;
	await on.user.click(await on.screen.findByRole("button", { name: "Edit as text" }));
	const field = (await on.screen.findByRole("textbox", { name: "Rules" })) as HTMLTextAreaElement;
	await on.loaded();
	await on.user.click(field);
	field.setSelectionRange(field.value.length, field.value.length);
	await on.user.keyboard("ask mine");
	await change(on.pi, rules, "ask theirs\n");
	await on.screen.findByText("theirs");
	await on.user.click(on.screen.getByRole("button", { name: "Save" }));
	await on.loaded();
	assert.ok(on.screen.queryByText(/Somebody changed the rules since/) !== null, "the save is refused");
	assert.equal(field.value, `${DEFAULT_RULES}ask mine`);
	await on.user.click(on.screen.getByRole("button", { name: "Discard" }));
	assert.equal(field.value, "ask theirs\n");
	assert.equal(on.screen.queryByText(/Somebody changed the rules since/), null);
});

it("says when a new rule could never match, and shows a long one whole on a phone", async () => {
	const on = await settings("owner");
	await on.setViewport({ width: 390, height: 844, phone: true });
	const press = async (name: string) => on.user.click(await on.screen.findByRole("button", { name }));
	const type = async (name: string, text: string) => {
		const field = on.screen.getByRole("textbox", { name });
		await on.user.clear(field);
		await on.user.type(field, text);
	};
	const save = () => on.screen.getByRole("button", { name: "Save this rule" }) as HTMLButtonElement;
	await press("Add a rule");
	await press("Block");
	await press("A command");
	await type("Which command", "rm '-rf' x");
	assert.ok(on.screen.getByText(/without its quotes and backslashes/));
	await type("Which command", "a".repeat(80));
	assert.equal(on.screen.queryByText(/without its quotes and backslashes/), null);
	const line = on.screen.getByText(/^In the text: deny a+$/);
	assert.ok(line.getBoundingClientRect().right <= innerWidth && line.scrollWidth <= line.clientWidth + 1);
	assert.equal(save().disabled, false);
	await press("A tool");
	await type("Which tool", "read file");
	assert.ok(on.screen.getByText(/A tool's name has no spaces/));
	assert.equal(save().disabled, true);
	assert.equal(saves(on).length, 0);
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
