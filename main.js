import { View } from "gpui-kit";
import { props, nextCommand, openOverlay, checking, spaces } from "herdr";
import { SpaceTemplates } from "./new-space.js";
import { Spaces } from "./spaces.js";
import { SpaceTicket } from "./ticket-key.js";
import { TicketPanel } from "./panel.js";
import { TicketRepos } from "./repos.js";
import { TicketTeardown } from "./teardown.js";
import { OpenRigSpace, toggleOpenrig } from "./openrig.js";

// One mod, several roles (props.role): the sidebar's spaces list, the new-space menu, the Jira key dialog,
// the ticket panel and its status-bar chip (props.bar), the Repo: picker and the teardown dialog.
// No role is the new-space menu: `mod.open` (cmd+N) passes no props.
const ROLES = { spaces: Spaces, "ticket-key": SpaceTicket, panel: TicketPanel, repos: TicketRepos, teardown: TicketTeardown };

export default class SpaceProfiles extends View {
  init(p, cx) {
    const role = props()?.role;
    this.part = new (ROLES[role] ?? SpaceTemplates)();
    this.part.init(p, cx);
    // The palette's "Remove ticket workspace" arrives as a mod command; the sidebar copy is the one always shown.
    // The sidebar is in every layout, so it also keeps OpenRig's Rig layout to the OpenRig space.
    if (role === "spaces") { this.openrig = new OpenRigSpace(); this.openrig.init(cx); }
    if (role === "spaces" && !checking()) cx.spawn(async () => {
      for (;;) {
        const command = await nextCommand();
        if (command === "teardown")
          openOverlay({ mod: "space-profiles", kind: "dialog", width: 460, height: 260, props: { role: "teardown" } });
        else if (command === "openrig") toggleOpenrig(spaces().find((s) => s.active)?.id);
      }
    });
  }

  render(cx) { return this.part.render(cx); }
}
