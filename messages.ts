import { guardsPlugin } from "./plugin.ts";

export const messages = guardsPlugin.messages({
	en: {
		kindTitle: "Guards",
		tickRead: "Read",
		tickEdit: "Edit",
		rules: "Rules",
		about:
			"These rules hold for every agent of this Pi, and only people can change them. If several match, Block wins, " +
			"then Ask me, then Allow.",
		deny: "Block",
		ask: "Ask me",
		allow: "Allow",
		denyAbout: "Never runs.",
		askAbout: "Waits until a person says yes.",
		allowAbout: "Runs without a question.",
		noRules: "No rules",
		aTool: "Tool",
		otherwise: "Any other command",
		remove: "Remove",
		removeRule: (rule: string) => `Remove ${rule}`,
		removeTitle: "Remove this rule?",
		removeText: (rule: string) => `${rule}. This holds from the next command on.`,
		add: "Add a rule",
		stepVerdict: "1. What should happen?",
		stepKind: "2. For what?",
		stepWhich: "3. Which one?",
		command: "A command",
		tool: "A tool",
		whichCommand: "Which command",
		whichTool: "Which tool",
		commandHelp: "As you would type it, without quotes. * is any text: git push * is also git push origin main.",
		toolHelp: "Its full name; * is any text. Every call of it counts, whatever its arguments.",
		ruleWords: (verdict: string, which: string) => `${verdict}: ${which}`,
		inText: (line: string) => `In the text: ${line}`,
		notOneRule: "This can't be a rule for a command: it starts with the word tool.",
		quotesHelp:
			"A command is matched without its quotes and backslashes, so this rule may never match. Write rm -rf x, not rm '-rf' x.",
		toolSpaces: "A tool's name has no spaces, so this rule could never match.",
		saveRule: "Save this rule",
		cancel: "Cancel",
		textFirst: "The text at the end of this page has changes that aren't saved. Save or discard them first.",
		asText: "Edit as text",
		textHelp:
			"The same rules, one per line: deny is Block, ask is Ask me, allow is Allow, then a command, or tool and a name. " +
			"Lines with # are notes.",
		discard: "Discard",
		changedSince: "Somebody changed the rules since. Nothing is saved: discard your change and make it again.",
		badLines: (lines: string) => `No rule, so nothing is saved: line ${lines}`,
		save: "Save",
		requestTitle: "Allow a command",
	},
});
