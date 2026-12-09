/**
 * A synthetic fixture for SDK 1.5.0: `author.email`, `reference`, and a
 * `links.open` grant used by an `openLink` press on the widget and on the
 * detail sheet. The URL is built from the fragment's start, a stand-in for
 * an activity id. example.com only.
 */
import { defineExtension, type ExtensionDetailProps, type ExtensionManifest, type ExtensionWidgetProps } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";

const urlFor = (id: number) => `https://www.example.com/activities/${id}`;

function LinkWidget({ state, ui, t }: ExtensionWidgetProps<{ id: number }>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={state.status === "empty" ? state.reason : "loading"} />;
  return <ui.Button label={t("view")} onPress={{ action: "openLink", params: { url: urlFor(state.data.id) } }} />;
}
function LinkSheet({ state, ui, t }: ExtensionDetailProps<{ id: number }>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={state.status === "empty" ? state.reason : "loading"} />;
  return <ui.Button label={t("view")} onPress={{ action: "openLink", params: { url: urlFor(state.data.id) } }} />;
}

export default defineExtension({
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [
    {
      key: "link",
      request: () => [{ capability: "timeslice.context" }],
      select: (_r, ctx) => ({ status: "ready", data: { id: Math.floor(ctx.startMs / 1000) } }),
      fixtures: () => ({ status: "ready", data: { id: 1 } }),
      Component: LinkWidget,
    },
  ],
  detailSheet: {
    key: "link",
    request: () => [],
    select: (_r, ctx) => ({ status: "ready", data: { id: Math.floor(ctx.windowStartMs / 1000) } }),
    fixtures: () => ({ status: "ready", data: { id: 1 } }),
    Component: LinkSheet,
  },
});
