import {
	Button,
	InlineCode,
	Input,
	ProgressiveDisclosure,
	SegmentedControl,
	Stack,
	Text,
	TextArea,
} from "@earendil-works/elanor-react";
import {
	type Access,
	ConfirmPopover,
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { RulesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { parseRules, type Rule, type Verdict, withoutLine, withRule } from "./src/rules.ts";

export const SETTINGS_READ = ["rules"] as const;
type Held = ThingSettingsProps<typeof RulesKind, typeof SETTINGS_READ>["held"];
type Edit = Access<typeof RulesKind.contract, "edit">;

const LISTS = ["deny", "ask", "allow"] as const satisfies readonly Verdict[];
const ABOUT = { deny: "denyAbout", ask: "askAbout", allow: "allowAbout" } as const;
const CODE = { fontFamily: "monospace", overflowWrap: "anywhere", whiteSpace: "pre-wrap" } as const;

/** The rules as three lists and as the text they are read from: the text is all that is stored. */
export function RulesSettings({ held, readOnly }: ThingSettingsProps<typeof RulesKind, typeof SETTINGS_READ>) {
	const { rules } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const { t } = useMessages(messages);
	/** The text as somebody is changing it, and the saved one they started from. */
	const [draft, setDraft] = useState<Draft>();
	const read = parseRules(rules);
	const locked = draft !== undefined;
	return (
		<Stack align="stretch" gap="small">
			<RowNote>{t("about")}</RowNote>
			{edit === undefined ? null : <AddRule edit={edit} held={held} locked={locked} />}
			{LISTS.map((verdict) => (
				<section aria-label={t(verdict)} key={verdict}>
					<RowHeading>{t(verdict)}</RowHeading>
					<RowNote>{t(ABOUT[verdict])}</RowNote>
					<RowList>
						{read.rules
							.filter((rule) => rule.verdict === verdict)
							// By its words, not its line: an open question stays with its rule when lines move.
							.map((rule, index, all) => (
								<RuleRow
									edit={edit}
									key={keyOf(rule, all.slice(0, index))}
									locked={locked}
									rule={rule}
									rules={rules}
								/>
							))}
						{read.rules.some((rule) => rule.verdict === verdict) ? null : <ValueRow label={t("noRules")} />}
					</RowList>
				</section>
			))}
			<RowList>
				<ValueRow label={t("otherwise")} value={t(read.otherwise)} />
			</RowList>
			{edit === undefined ? (
				<Text style={CODE}>{rules}</Text>
			) : (
				<TextForm draft={draft} edit={edit} held={held} setDraft={setDraft} />
			)}
		</Stack>
	);
}

/** A rule's words, and which of the same ones `before` it. */
const keyOf = ({ pattern }: Rule, before: readonly Rule[]) =>
	`${before.filter((other) => other.pattern === pattern).length} ${pattern}`;

/** One rule; with `edit`, a button that takes its line out of the text. */
function RuleRow({
	rule: { verdict, pattern, line },
	rules,
	edit,
	locked,
}: {
	readonly rule: Rule;
	readonly rules: string;
	readonly edit: Edit | undefined;
	readonly locked: boolean;
}) {
	const { t } = useMessages(messages);
	const isTool = pattern.startsWith("tool ");
	const words = t("ruleWords", t(verdict), isTool ? pattern.slice(5) : pattern);
	return (
		<ValueRow
			label={<span style={CODE}>{isTool ? pattern.slice(5) : pattern}</span>}
			description={isTool ? t("aTool") : undefined}
			control={
				edit === undefined ? undefined : (
					<ConfirmPopover
						trigger={
							<Button aria-label={t("removeRule", words)} disabled={locked} hierarchy="tertiary">
								{t("remove")}
							</Button>
						}
						title={t("removeTitle")}
						text={t("removeText", words)}
						act={t("remove")}
						onConfirm={async (ctx) => {
							await edit.setRules({ rules: withoutLine(rules, line), was: rules }, ctx);
						}}
					/>
				)
			}
		/>
	);
}

/** A new rule in three steps, shown as its line before it is saved. */
function AddRule({ held, edit, locked }: { readonly held: Held; readonly edit: Edit; readonly locked: boolean }) {
	const { rules } = held.data;
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [open, setOpen] = useState(false);
	const [verdict, setVerdict] = useState<Verdict>();
	const [kind, setKind] = useState<"command" | "tool">();
	const [which, setWhich] = useState("");
	const close = () => {
		setOpen(false);
		setVerdict(undefined);
		setKind(undefined);
		setWhich("");
	};
	const words = which.trim().replace(/\s+/g, " ");
	const line = `${verdict} ${kind === "tool" ? "tool " : ""}${words}`;
	const isTool = kind === "tool";
	const isRule = parseRules(line).rules[0]?.pattern.startsWith("tool ") === isTool && !(isTool && words.includes(" "));
	const ready = words !== "" && isRule && !locked;
	const save = async () => {
		if (!ready) return;
		const result = await action.run((ctx) => edit.setRules({ rules: withRule(rules, line), was: rules }, ctx));
		if (result.kind === "done") close();
	};
	return (
		<Stack align="stretch" gap="small">
			{locked ? <RowNote>{t("textFirst")}</RowNote> : null}
			{open ? null : (
				<Button disabled={locked} hierarchy="secondary" onClick={() => setOpen(true)}>
					{t("add")}
				</Button>
			)}
			{open ? (
				<>
					<Text>{t("stepVerdict")}</Text>
					<SegmentedControl.Root
						aria-label={t("stepVerdict")}
						value={verdict === undefined ? [] : [verdict]}
						onValueChange={([next]) => setVerdict((now) => next ?? now)}
					>
						{LISTS.map((each) => (
							<SegmentedControl.Item key={each} value={each}>
								{t(each)}
							</SegmentedControl.Item>
						))}
					</SegmentedControl.Root>
				</>
			) : null}
			{open && verdict !== undefined ? (
				<>
					<Text>{t("stepKind")}</Text>
					<SegmentedControl.Root
						aria-label={t("stepKind")}
						value={kind === undefined ? [] : [kind]}
						onValueChange={([next]) => setKind((now) => next ?? now)}
					>
						<SegmentedControl.Item value="command">{t("command")}</SegmentedControl.Item>
						<SegmentedControl.Item value="tool">{t("tool")}</SegmentedControl.Item>
					</SegmentedControl.Root>
				</>
			) : null}
			{open && verdict !== undefined && kind !== undefined ? (
				<>
					<Text>{t("stepWhich")}</Text>
					<Input
						aria-label={t(kind === "command" ? "whichCommand" : "whichTool")}
						autoCapitalize="off"
						autoComplete="off"
						placeholder={kind === "command" ? "git push *" : "pi__control__plugins__*"}
						spellCheck={false}
						style={{ fontFamily: "monospace" }}
						value={which}
						onChange={(event) => setWhich(event.currentTarget.value)}
						onKeyDown={(event) => {
							if (event.key === "Enter" && !event.nativeEvent.isComposing) void save();
						}}
					/>
					<RowNote>{t(kind === "command" ? "commandHelp" : "toolHelp")}</RowNote>
					{words === "" ? null : isRule && verdict !== undefined ? (
						<>
							<Text>
								<InlineCode style={CODE}>{t("ruleWords", t(verdict), words)}</InlineCode>
							</Text>
							<RowNote>
								<span style={{ display: "block", overflowWrap: "anywhere" }}>{t("inText", line)}</span>
							</RowNote>
							{!isTool && /['"\\]/.test(words) ? <Text>{t("quotesHelp")}</Text> : null}
						</>
					) : (
						<Text>{t(isTool ? "toolSpaces" : "notOneRule")}</Text>
					)}
				</>
			) : null}
			{open ? (
				<Stack direction="row" gap="xSmall">
					<Button hierarchy="secondary" onClick={close}>
						{t("cancel")}
					</Button>
					<Button
						disabled={verdict === undefined || kind === undefined || !ready}
						pending={action.pending}
						onClick={save}
					>
						{t("saveRule")}
					</Button>
				</Stack>
			) : null}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** `refused`: why it wasn't saved, until it is saved, changed or discarded. */
type Draft = { readonly text: string; readonly was: string; readonly refused?: string };

/** The text itself. While it has changes that aren't saved, the lists can't be changed: they show the saved one. */
function TextForm({
	held,
	edit,
	draft,
	setDraft,
}: {
	readonly held: Held;
	readonly edit: Edit;
	readonly draft: Draft | undefined;
	readonly setDraft: (next: Draft | undefined | ((now: Draft | undefined) => Draft | undefined)) => void;
}) {
	const { rules } = held.data;
	const { t } = useMessages(messages);
	const action = useAction(held);
	const text = draft?.text ?? rules;
	const { problems } = parseRules(text);
	const save = async () => {
		if (draft === undefined) return;
		const result = await action.run((ctx) => edit.setRules({ rules: draft.text, was: draft.was }, ctx));
		if (result.kind === "failed") setDraft((now) => now && { ...now, refused: result.error });
		// Typed on while it was saved: what was saved is what the rest started from.
		if (result.kind === "done")
			setDraft((now) => (now === undefined || now.text === draft.text ? undefined : { ...now, was: draft.text }));
	};
	return (
		<ProgressiveDisclosure.Root>
			<ProgressiveDisclosure.Trigger render={<Button hierarchy="tertiary" />}>
				{t("asText")}
			</ProgressiveDisclosure.Trigger>
			<ProgressiveDisclosure.Panel>
				<Stack align="stretch" gap="xSmall">
					<Text>{t("textHelp")}</Text>
					<TextArea
						aria-label={t("rules")}
						value={text}
						rows={16}
						style={{ fontFamily: "monospace" }}
						onChange={(event) => {
							const next = event.currentTarget.value;
							setDraft((now) => (next === rules ? undefined : { text: next, was: now?.was ?? rules }));
						}}
					/>
					{problems.length === 0 ? null : <Text>{t("badLines", problems.join(", "))}</Text>}
					<Stack direction="row" gap="xSmall">
						<Button disabled={draft === undefined} hierarchy="secondary" onClick={() => setDraft(undefined)}>
							{t("discard")}
						</Button>
						<Button disabled={draft === undefined || problems.length > 0} pending={action.pending} onClick={save}>
							{t("save")}
						</Button>
					</Stack>
					<ErrorLine text={draft?.refused} />
				</Stack>
			</ProgressiveDisclosure.Panel>
		</ProgressiveDisclosure.Root>
	);
}
