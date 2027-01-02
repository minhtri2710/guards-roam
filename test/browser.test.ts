// The request in the chat and the settings in a real browser on a real server. Runs with PI_ROAM_BROWSER_TESTS=1 and
// CHROMIUM_BIN; screenshots go to PI_ROAM_SHOTS.
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { LocaleChoice } from "@earendil-works/pi-roam/v1";
import { DESKTOP, type OpenedPage, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { context, script, World } from "./world.node.ts";

const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
const SIZES = [
	["1280", { ...DESKTOP, width: 1280 }],
	["380", { ...PHONE, width: 380 }],
] as const;
const button = (label: string) =>
	`[...document.querySelectorAll("button")].filter((one) => one.textContent.trim() === "${label}" && one.checkVisibility()).at(-1)`;
const shows = (text: string) => `document.body.innerText.includes(${JSON.stringify(text)})`;
const SWITCHES = '[...document.querySelectorAll("[role=switch], input[type=checkbox]")]';
const TO_THE_END = `(() => {
	document.activeElement?.blur();
	for (const one of document.querySelectorAll(":not(textarea)")) if (one.scrollHeight > one.clientHeight) one.scrollTop = 1e6;
})()`;
const COMMAND = "[data-guards-command]";

it("asks in the chat and the Inbox, and takes the settings", { skip, timeout: 400_000 }, async () => {
	let p!: OpenedPage;
	const w = await World.open([], async (plugins) => {
		p = await openPage({ plugins, as: owner, viewport: SIZES[0][1] }, context);
		return { server: p.server, close: () => p.close(context) };
	});
	const b = p.browser;
	const speak = (language: string) =>
		w.as(w.owner, async (ctx) => (await ctx.get(LocaleChoice, {})).choose(language as never, ctx));
	/** A picture at each width, light and dark, of what fits its width. */
	const shots = async (name: string, ready: string) => {
		for (const [size, viewport] of SIZES)
			for (const scheme of ["light", "dark"] as const) {
				await b.size(viewport);
				await b.colorScheme(scheme);
				await b.wait(ready);
				if (name.startsWith("settings-")) await b.evaluate(TO_THE_END);
				await b.evaluate("new Promise((done) => setTimeout(done, 400))");
				assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"), `${name} ${size}`);
				await b.screenshot(join(SHOTS, `${name}-${size}-${scheme}.png`));
			}
		await b.size(SIZES[0][1]);
	};
	const chat = `/w/${w.pi}/${w.app}/${w.session}?app=pi.coding.app`;
	const press = async (label: string) => {
		await b.wait(`${button(label)}?.disabled === false && ${button(label)}?.closest("[inert]") === null`);
		// Pi takes no press on a button that only just came.
		await b.evaluate("new Promise((done) => setTimeout(done, 900))");
		await b.evaluate(`${button(label)}.click()`);
	};
	try {
		const command = "git push --force-with-lease origin feat/cart";
		const first = w.run(script(command));
		const request = await w.asked();
		await b.open(p.origin + chat);
		await shots("card", `document.querySelector("${COMMAND}")?.checkVisibility() === true`);
		await b.wait(`document.querySelector("${COMMAND}")?.textContent === ${JSON.stringify(command)}`);
		assert.ok(await b.evaluate(shows("rewrites or deletes on a git remote")));
		await speak("vi");
		await shots("card-vi", shows("Chạy lần này"));
		await speak("en");
		await b.open(`${p.origin}/w/${w.pi}/${w.app}/${w.session}/-/~inbox/${request}?app=pi.coding.app`);
		await shots("inbox", `document.querySelector("${COMMAND}")?.checkVisibility() === true`);
		await b.open(p.origin + chat);
		assert.deepEqual(w.ran(), []);
		await press("Run once");
		assert.match(await first, /ran/);
		assert.deepEqual(w.ran(), [command]);

		// A long one is allowed only where all of it stands.
		w.forget();
		const long = `sudo sh -c '\n${Array.from({ length: 30 }, (_, at) => `echo line ${at}`).join("\n")}\n'`;
		const second = w.run(script(long));
		await w.asked();
		await b.wait(shows("This is only the start of it."));
		assert.equal(await b.evaluate(`${button("Run once")} === undefined`), true);
		await shots("card-long", shows("This is only the start of it."));
		await press("See all of it");
		await b.wait(shows("echo line 29"));
		await b.wait(`${button("Run once")} !== undefined`);
		await press("Refuse");
		assert.match(await second, /A person refused/);
		assert.deepEqual(w.ran(), []);

		// What the models did stands in the chat.
		await w.set({ chat: true });
		await b.open(p.origin + chat);
		w.judge = () => ({ text: "ALLOW: the person asked to delete this folder" });
		await w.run(script("rm -rf ../other"), "Delete ../other.");
		w.judge = () => ({ text: "BLOCK: the person said to keep the notes" });
		await w.run(script("rm -rf ../other/notes.txt"), "Keep the notes.");
		await shots("reviewed", `document.querySelectorAll("[data-guards-reviewed]").length === 2`);
		await w.set({ chat: false });

		const { thing } = await w.as(w.owner, (ctx) => w.guards(ctx));
		const settings = `${p.origin}/w/${w.pi}/t/${thing}/settings`;
		await b.open(settings);
		await shots("settings", `${shows("Ask the session's model")} && ${shows("None")}`);
		// By a person's hand: a list, and the switch.
		await b.type("textarea", "docker push");
		await press("Save");
		await b.wait(`${button("Save")} === undefined`);
		await b.evaluate(`${SWITCHES}.at(-1).click()`);
		for (let at = 0; at < 60; at++) {
			const now = await w.settings();
			if (now.chat && now.deny.length === 1) break;
			await new Promise((done) => setTimeout(done, 50));
		}
		const { chat: isOn, deny } = await w.settings();
		assert.deepEqual([isOn, deny], [true, ["docker push"]]);
		await w.set({ classifier: { provider: w.provider, model: "faux-classifier" } });
		await b.wait(shows("sent to Faux."));
		await shots("settings-on", shows("sent to Faux."));
		await speak("vi");
		await shots("settings-vi", shows("được gửi cho Faux."));
		const own = b.errors.filter((error) => !error.includes("kind: messages"));
		assert.deepEqual(own, []);
	} finally {
		await w.close();
	}
});
