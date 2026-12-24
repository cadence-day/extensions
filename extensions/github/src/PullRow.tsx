/**
 * One pull request, on the card and in the sheet. A tap opens it on GitHub
 * (`openLink`): the row's own `Card` is the innermost press, so the tap does
 * not also open the sheet. Two lines, so that it is easy to hit.
 */
import type { SdkTranslate, SdkUi } from "@cadence-day/extensions-sdk";
import { pullLabel, pullTitle } from "./i18n.js";
import type { Pull } from "./work.js";

export function PullRow({ pull, hidden, line, ui, t }: { pull: Pull; hidden: boolean; line: string; ui: SdkUi; t: SdkTranslate }) {
  return (
    <ui.Card
      accessibilityLabel={pullLabel(pull, hidden, t)}
      onPress={pull.url ? { action: "openLink", params: { url: pull.url } } : undefined}
    >
      <ui.Stack direction="column" gap={4}>
        <ui.Row title={pullTitle(pull, hidden, t)} detail={hidden ? undefined : t("pull.number", { number: pull.number })} />
        <ui.Text role="caption" color="muted">{line}</ui.Text>
      </ui.Stack>
    </ui.Card>
  );
}
