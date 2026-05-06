import type { ComponentProps } from "react";

import HelpPage from "../../components/HelpPage";

type HelpViewProps = ComponentProps<typeof HelpPage>;

export default function HelpView(props: HelpViewProps) {
  return <HelpPage {...props} />;
}
