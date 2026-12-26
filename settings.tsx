import { Button, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingSettingsProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { RulesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { parseRules } from "./src/rules.ts";

export const SETTINGS_READ = ["rules"] as const;

/** The rules: a field and Save for those who may edit, the text for others. */
export function RulesSettings({ held, readOnly }: ThingSettingsProps<typeof RulesKind, typeof SETTINGS_READ>) {
	const { rules } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	const [draft, setDraft] = useState<string>();
	if (edit === undefined) return <Text style={{ whiteSpace: "pre-wrap", fontFamily: "monospace" }}>{rules}</Text>;
	const problems = parseRules(draft ?? rules).problems;
	const save = async () => {
		if (draft === undefined) return;
		const result = await action.run((ctx) => edit.setRules({ rules: draft }, ctx));
		if (result.kind === "done") setDraft((now) => (now === draft ? undefined : now));
	};
	return (
		<Stack gap="xSmall">
			<Text>{t("rulesHelp")}</Text>
			<TextArea
				aria-label={t("rules")}
				value={draft ?? rules}
				rows={16}
				style={{ fontFamily: "monospace" }}
				onChange={(event) => setDraft(event.currentTarget.value)}
			/>
			{problems.length === 0 ? null : <Text>{t("badLines", problems.join(", "))}</Text>}
			<Button disabled={draft === undefined || problems.length > 0} pending={action.pending} onClick={save}>
				{t("save")}
			</Button>
			<ErrorLine text={action.error} />
		</Stack>
	);
}
