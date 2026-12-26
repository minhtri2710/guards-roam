import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { LockIcon, requestForm, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CommandRequest, RulesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { RulesSettings, SETTINGS_READ } from "./settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, RulesKind, {
		title: messages.message("kindTitle"),
		icon: LockIcon,
		views: [],
		configuration: true,
		settings: { component: RulesSettings, read: SETTINGS_READ },
	});
	requestForm(self, CommandRequest);
});
