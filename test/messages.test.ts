// Every reason a command is held for has its words in both languages.
import assert from "node:assert/strict";
import { it } from "node:test";
import { messages } from "../messages.ts";
import * as reasons from "../src/reasons.ts";

it("says every reason in English and Vietnamese", () => {
	type Words = { reason: (reason: string) => string };
	const [en, vi] = ["en", "vi"].map(
		(locale) => messages.translations.find((one) => one.locale === locale)!.messages as never as Words,
	) as [Words, Words];
	const names = Object.values(reasons).filter((value) => typeof value === "string");
	assert.ok(names.length > 15);
	for (const name of names) {
		assert.notEqual(en.reason(name), name);
		assert.notEqual(vi.reason(name), name);
		assert.notEqual(vi.reason(name), en.reason(name), name);
	}
});
