// The request to run a held command, and the line a model's decision leaves in the chat.
import { Button } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type CommandRequest, messages, type Reviewed } from "../contract.ts";
import styles from "./card.module.css";
import { LISTED } from "./reasons.ts";
import { titled } from "./words.ts";

type Props = RequestFormProps<Static<typeof CommandRequest.input>, Static<typeof CommandRequest.answer>>;

export function CommandDescription({ input }: Pick<Props, "input">) {
	const { t } = useMessages(messages);
	return t("requestShort", titled(input.command));
}

const START_LINES = 6;
const START_LETTERS = 400;
/** What a card in the chat shows of a long command: its yes is in the full view, beside all of it. */
function startOf(command: string): string {
	const lines = command.split("\n").slice(0, START_LINES).join("\n");
	return lines.length > START_LETTERS ? [...lines].slice(0, START_LETTERS).join("") : lines;
}

export function CommandForm(form: Props) {
	const { t } = useMessages(messages);
	const { input, compact, pending, refreshing, failed, canAnswer, answer, decline, openSheet } = form;
	const { command, folder, reasons, rule, said } = input;
	const start = compact ? startOf(command) : command;
	const isCut = start !== command;
	const why = reasons.filter((reason) => reason !== LISTED || rule === undefined).map((reason) => t("reason", reason));
	return (
		<div className={styles.request} data-refreshing={refreshing || undefined} inert={pending}>
			<pre className={styles.command} data-guards-command="" tabIndex={compact ? undefined : 0}>
				{start}
			</pre>
			{isCut ? <p className={styles.quiet}>{t("onlyPart")}</p> : null}
			{why.length === 0 ? null : <p>{t("requestWhy", why.join(", "))}</p>}
			{rule === undefined ? null : <p>{t("requestRule", rule)}</p>}
			{said === undefined ? null : (
				<p className={styles.quiet}>
					{said.why === "" ? t("requestSilent", said.model) : t("requestSaid", said.model, said.why)}
				</p>
			)}
			{folder === undefined ? null : <p className={styles.quiet}>{t("requestFolder", folder)}</p>}
			{failed ? <ErrorLine text={t("answerFailed")} /> : null}
			{canAnswer || refreshing ? (
				<>
					<p className={styles.quiet}>{t("requestLine")}</p>
					<div className={styles.ends}>
						<Button disabled={pending} hierarchy="tertiary" onClick={() => void decline()}>
							{t("refuse")}
						</Button>
						{isCut ? (
							<Button onClick={openSheet}>{t("look")}</Button>
						) : (
							<Button disabled={pending} onClick={() => void answer({})}>
								{t("runOnce")}
							</Button>
						)}
					</div>
				</>
			) : null}
		</div>
	);
}

export function ReviewedView({ entry: { data } }: EntryRendererProps<Reviewed>) {
	const { t } = useMessages(messages);
	return (
		<p className={styles.note} data-guards-reviewed={data.verdict}>
			{t(data.verdict === "allow" ? "reviewedAllow" : "reviewedBlock", data.model, data.why)}
		</p>
	);
}
