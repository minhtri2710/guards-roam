// Guards' settings at a place: on or off, the two lists, and the models that may look first.
import { Button, Field, Stack, TextArea } from "@earendil-works/elanor-react";
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import {
	ErrorLine,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { type GuardsKind, messages } from "../contract.ts";

export const SETTINGS_READ = ["settings"] as const;
type Props = ThingSettingsProps<typeof GuardsKind, typeof SETTINGS_READ>;
type Offer = { readonly provider: ProviderId; readonly model: ModelId; readonly label: string; readonly from: string };
const keyOf = ({ provider, model }: { provider: string; model: string }) => JSON.stringify([provider, model]);

export function GuardsSettings({ held, readOnly }: Props) {
	const { t } = useMessages(messages);
	const { on, deny, ask, classifier, chat } = held.data.settings;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const set =
		edit &&
		((next: Parameters<typeof edit.set>[0]) => {
			void action.overlap((ctx) => edit.set(next, ctx));
		});
	return (
		<Stack align="stretch" gap="small">
			<RowList>
				<SwitchRow
					checked={on}
					description={t("onLine")}
					label={t("on")}
					{...(set && { onChange: (to: boolean) => set({ on: to }) })}
				/>
			</RowList>
			<RowNote>{t("onlyHere")}</RowNote>
			<RowHeading>{t("lists")}</RowHeading>
			<RowNote>{t("listsNote")}</RowNote>
			<List edit={edit} kept={deny} list="deny" />
			<List edit={edit} kept={ask} list="ask" />
			<RowHeading>{t("models")}</RowHeading>
			<RowNote>{t("modelsNote")}</RowNote>
			<Classifier chosen={classifier} edit={edit} />
			<RowList>
				<SwitchRow
					checked={chat}
					description={t("chatNote")}
					label={t("chat")}
					{...(set && { onChange: (to: boolean) => set({ chat: to }) })}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

type Edit = Props["held"]["can"]["edit"];

/** One list, a command a line. What is typed is saved by Save alone. */
function List({
	list,
	kept,
	edit,
}: {
	readonly list: "deny" | "ask";
	readonly kept: readonly string[];
	readonly edit: Edit;
}) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	const [draft, setDraft] = useState<string>();
	const now = kept.join("\n");
	const save = async () => {
		if (draft === undefined || edit === undefined) return;
		const lines = draft.split("\n").filter((line) => line.trim() !== "");
		const isSaved = await action.run(async (ctx) => {
			await edit.set({ [list]: lines }, ctx);
			return true;
		});
		if (isSaved) setDraft(undefined);
	};
	return (
		<Stack align="stretch" gap="xSmall">
			<Field.Root>
				<Field.Label>{t(list)}</Field.Label>
				<TextArea
					onChange={(event) => setDraft(event.target.value)}
					readOnly={edit === undefined}
					rows={3}
					spellCheck={false}
					value={draft ?? now}
				/>
			</Field.Root>
			<ErrorLine text={action.error} />
			{draft === undefined || draft === now ? null : (
				<Button disabled={action.pending} onClick={() => void save()}>
					{t("save")}
				</Button>
			)}
		</Stack>
	);
}

function Classifier({
	chosen,
	edit,
}: {
	readonly chosen: Props["held"]["data"]["settings"]["classifier"];
	readonly edit: Edit;
}) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	const [offers, setOffers] = useState<readonly Offer[]>();
	const load = useAction(edit);
	// Read once a page: providers seldom change while it is open.
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new reference of the same thing is no reason to read again.
	useEffect(() => {
		if (edit === undefined) return;
		void load.run(async (ctx) => {
			const rows = await edit.classifiers({}, ctx);
			setOffers(
				rows.flatMap(({ provider, name, models }) =>
					models.map((one) => ({ provider, model: one.model, label: one.name, from: name })),
				),
			);
		});
	}, [edit === undefined]);
	const now = chosen === null ? undefined : offers?.find((one) => keyOf(one) === keyOf(chosen));
	const label = chosen === null ? t("classifierNone") : (now?.label ?? chosen.model);
	const options = [
		{ value: "", label: t("classifierNone") },
		...(offers ?? []).map((one) => ({ value: keyOf(one), label: `${one.label} · ${one.from}` })),
		...(chosen !== null && offers !== undefined && now === undefined
			? [{ value: keyOf(chosen), label: t("classifierGone", chosen.model) }]
			: []),
	];
	return (
		<>
			<RowList>
				{edit === undefined || offers === undefined ? (
					<ValueRow label={t("classifier")} value={label} />
				) : (
					<PickRow
						description={t("classifierNote")}
						label={t("classifier")}
						onPick={(picked) => {
							const next = offers.find((one) => keyOf(one) === picked);
							if (picked !== "" && next === undefined) return;
							const classifier = next === undefined ? null : { provider: next.provider, model: next.model };
							void action.overlap((ctx) => edit.set({ classifier }, ctx));
						}}
						options={options}
						presentation="dropdown"
						value={chosen === null ? "" : keyOf(chosen)}
					/>
				)}
			</RowList>
			{chosen === null ? null : <RowNote>{t("classifierSends", now?.from ?? chosen.model)}</RowNote>}
			{offers?.length === 0 ? <RowNote>{t("classifiersNone")}</RowNote> : null}
			<ErrorLine text={action.error ?? load.error} />
		</>
	);
}
