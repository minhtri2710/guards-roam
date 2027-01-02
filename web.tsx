import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { BuildIcon, requestForm, thingPage } from "@earendil-works/pi-roam/v1/web";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { CommandRequest, GuardsKind, messages, ReviewedEntry } from "./contract.ts";
import { CommandDescription, CommandForm, ReviewedView } from "./src/card.tsx";
import { GuardsSettings, SETTINGS_READ } from "./src/settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, GuardsKind, {
		title: messages.message("kindTitle"),
		icon: BuildIcon,
		views: [],
		configuration: true,
		hiddenLine: messages.message("hidden"),
		settings: { component: GuardsSettings, read: SETTINGS_READ },
	});
	requestForm(self, CommandRequest, CommandForm, { icon: BuildIcon, description: CommandDescription });
	entryRenderer(self, ReviewedEntry, ReviewedView);
});
