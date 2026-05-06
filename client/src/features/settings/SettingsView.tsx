import type { ComponentProps } from "react";

import SettingsPage from "../../components/SettingsPage";

type SettingsViewProps = ComponentProps<typeof SettingsPage>;

export default function SettingsView(props: SettingsViewProps) {
  return <SettingsPage {...props} />;
}
