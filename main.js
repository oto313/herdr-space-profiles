import { View } from "gpui-kit";
import { props, nextCommand, openOverlay, checking, spaces } from "herdr";
import { SpaceTemplates } from "./new-space.js";
import { Spaces } from "./spaces.js";
import { SpaceTicket } from "./ticket-key.js";
import { SpaceFolder } from "./custom-folder.js";
import { TicketPanel } from "./panel.js";
import { TicketRepos } from "./repos.js";
import { TicketTeardown } from "./teardown.js";
import { OpenRigSpace, toggleOpenrig } from "./openrig.js";
import { SpaceMenu } from "./space-menu.js";
import { BinDelete } from "./bin-delete.js";
import { FolderName } from "./folder-name.js";
import { TabBar } from "./tabs.js";
import { LaunchAgent } from "./launch.js";
import { showHome } from "./home.js";

// One mod, several roles (props.role): the sidebar's spaces list, the new-space menu, the Jira key dialog,
// the ticket panel and its status-bar chip (props.bar), the Repo: picker, the teardown dialog and the tab bar.
// No role is the new-space menu: `mod.open` (cmd+N) passes no props.
const ROLES = { spaces: Spaces, "space-menu": SpaceMenu, "bin-delete": BinDelete, "folder-name": FolderName, "ticket-key": SpaceTicket, "custom-folder": SpaceFolder, panel: TicketPanel, repos: TicketRepos, teardown: TicketTeardown, tabs: TabBar, launch: LaunchAgent };

export default class SpaceProfiles extends View {
  init(p, cx) {
    const role = props()?.role;
    this.part = new (ROLES[role] ?? SpaceTemplates)();
    this.part.init(p, cx);
    // The palette's "Remove ticket workspace" arrives as a mod command; the sidebar copy is the one always shown.
    // The sidebar is in every layout, so it also keeps OpenRig's Rig layout to the OpenRig space.
    if (role === "spaces") { this.openrig = new OpenRigSpace(); this.openrig.init(cx); }
    if (role === "spaces" && !checking()) cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "teardown")
          openOverlay({ mod: "space-profiles", kind: "dialog", width: 460, height: 260, props: { role: "teardown" } });
        // cmd+shift+T (keys.json) and the palette: a new agent tab with options.
        else if (command === "launch")
          openOverlay({ mod: "space-profiles", kind: "dialog", width: 560, height: 820, props: { role: "launch" } });
        // The palette's "Herdr chat": the home space (home.js).
        else if (command === "home") showHome(cx).catch(() => null);
        else if (command === "openrig") toggleOpenrig(spaces().find((s) => s.active)?.id);
        // cmd+W and cmd+shift+W (keys.json), and the tab bar's ×: a space outlives its last tab.
        else if (command === "close-tab") this.part.closeTab();
        else if (command === "close-pane") this.part.closePane();
      }
    });
  }

  render(cx) { return this.part.render(cx); }
}
