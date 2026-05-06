import type { ComponentProps } from "react";

import type { DashboardView } from "../../components/DashboardNav";
import CalendarNative from "../../components/CalendarNative";
import EquipmentCalendar from "../../components/EquipmentCalendar";
import SkillsPage from "../../components/SkillsPage";
import Universe from "../../components/Universe";
import ChatView from "../chat/ChatView";
import CryoTrackerView from "../cryo/CryoTrackerView";
import HelpView from "../help/HelpView";
import HomeView from "../home/HomeView";
import NotebookView from "../notebook/NotebookView";
import RegistryView from "../registry/RegistryView";
import SettingsView from "../settings/SettingsView";
import SequenceView from "../sequence/SequenceView";
import StorageView from "../storage/StorageView";
import TemplateWorkspaceView from "../template/TemplateWorkspaceView";
import ToolsPage from "../tools/ToolsPage";

type AppContentRouterProps = {
  view: DashboardView;
  homeViewProps: ComponentProps<typeof HomeView>;
  registryViewProps: ComponentProps<typeof RegistryView>;
  sequenceViewProps: ComponentProps<typeof SequenceView>;
  storageViewProps: ComponentProps<typeof StorageView>;
  cryoTrackerViewProps: ComponentProps<typeof CryoTrackerView>;
  templateWorkspaceViewProps: ComponentProps<typeof TemplateWorkspaceView>;
  universeViewProps: ComponentProps<typeof Universe>;
  toolsViewProps: ComponentProps<typeof ToolsPage>;
  chatViewProps: ComponentProps<typeof ChatView>;
  skillsViewProps: ComponentProps<typeof SkillsPage>;
  helpViewProps: ComponentProps<typeof HelpView>;
  settingsViewProps: ComponentProps<typeof SettingsView>;
  notebookViewProps: ComponentProps<typeof NotebookView>;
  calendarViewProps: ComponentProps<typeof CalendarNative>;
};

export default function AppContentRouter({
  view,
  homeViewProps,
  registryViewProps,
  sequenceViewProps,
  storageViewProps,
  cryoTrackerViewProps,
  templateWorkspaceViewProps,
  universeViewProps,
  toolsViewProps,
  chatViewProps,
  skillsViewProps,
  helpViewProps,
  settingsViewProps,
  notebookViewProps,
  calendarViewProps
}: AppContentRouterProps) {
  switch (view) {
    case "home":
      return <HomeView {...homeViewProps} />;
    case "registry":
      return <RegistryView {...registryViewProps} />;
    case "sequence":
      return <SequenceView {...sequenceViewProps} />;
    case "storage":
      return <StorageView {...storageViewProps} />;
    case "cryo":
      return <CryoTrackerView {...cryoTrackerViewProps} />;
    case "templates":
      return <TemplateWorkspaceView {...templateWorkspaceViewProps} />;
    case "calendar":
      return (
        <section className="calendar-view full content-page">
          <CalendarNative {...calendarViewProps} />
        </section>
      );
    case "equipment-calendar":
      return (
        <section className="calendar-view full content-page">
          <EquipmentCalendar />
        </section>
      );
    case "universe":
      return (
        <section className="registry-view content-page">
          <Universe {...universeViewProps} />
        </section>
      );
    case "tools":
      return <ToolsPage {...toolsViewProps} />;
    case "chat":
      return <ChatView {...chatViewProps} />;
    case "skills":
      return <SkillsPage {...skillsViewProps} />;
    case "help":
      return <HelpView {...helpViewProps} />;
    case "settings":
      return <SettingsView {...settingsViewProps} />;
    case "notebook":
      return <NotebookView {...notebookViewProps} />;
    default:
      return null;
  }
}
