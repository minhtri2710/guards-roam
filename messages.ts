import { guardsPlugin } from "./plugin.ts";

export const messages = guardsPlugin.messages({
	en: {
		kindTitle: "Guards",
		tickRead: "Read",
		tickEdit: "Edit",
		rules: "Rules",
		rulesHelp:
			"One rule per line: allow, ask or deny, then a command; * is any text. The strictest rule that matches wins. " +
			"These rules hold for every agent of this Pi, and only people can change them.",
		badLines: (lines: string) => `No rule, so nothing is saved: line ${lines}`,
		save: "Save",
		requestTitle: "Allow a command",
	},
});
