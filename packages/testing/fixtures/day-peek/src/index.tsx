import { defineExtension, type ExtensionManifest, type ExtensionWidgetProps } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";

interface NextEvent {
  startMs: number;
  color: string;
}

function NextEventWidget({ state, ui, format }: ExtensionWidgetProps<NextEvent>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={state.status === "empty" ? state.reason : "ext.day-peek.loading"} />;
  return (
    <ui.Card accessibilityLabel="Next event">
      <ui.Stat label="Starts at" value={format.time(state.data.startMs)} color="activity" />
    </ui.Card>
  );
}

export default defineExtension({
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [
    {
      key: "next-event",
      request: () => [{ capability: "calendar.events" }],
      select: (results, ctx) => {
        const events = (results["calendar.events"] as { startMs: number; color: string }[] | undefined) ?? [];
        const next = events.find((e) => e.startMs >= ctx.startMs);
        return next ? { status: "ready", data: next } : { status: "empty", reason: "ext.day-peek.none" };
      },
      fixtures: (seed) => ({ status: "ready", data: { startMs: seed * 3_600_000, color: "accent" } }),
      Component: NextEventWidget,
    },
  ],
});
