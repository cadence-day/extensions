import { defineExtension, type ExtensionManifest, type ExtensionWidgetProps } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";

interface Activity {
  name: string;
  sport: string;
  movingMs: number;
}
const CAP = 3;

function ActivitiesWidget({ state, ui, format, t }: ExtensionWidgetProps<Activity[]>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={state.status === "empty" ? state.reason : "loading"} />;
  const shown = state.data.slice(0, CAP);
  return (
    <ui.Card accessibilityLabel="Strava activities">
      <ui.List>
        {shown.map((a, i) => <ui.Row key={i} title={a.name} detail={`${a.sport} · ${format.duration(a.movingMs)}`} />)}
      </ui.List>
      {state.data.length > CAP ? <ui.Text role="caption" color="muted">{t("more", { count: state.data.length - CAP })}</ui.Text> : null}
    </ui.Card>
  );
}

const isActivity = (v: unknown): v is { name: string; sport_type: string; moving_time: number } =>
  !!v && typeof v === "object" && typeof (v as { name?: unknown }).name === "string" &&
  typeof (v as { sport_type?: unknown }).sport_type === "string" && typeof (v as { moving_time?: unknown }).moving_time === "number";

export default defineExtension({
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [
    {
      key: "activities",
      // Declares the request; the engine checks it, attaches the token and makes it.
      request: (ctx) => [
        {
          capability: "network.fetch",
          key: "activities",
          params: {
            host: "www.strava.com",
            path: "/api/v3/athlete/activities",
            method: "GET",
            query: { after: Math.floor(ctx.startMs / 1000), before: Math.floor(ctx.endMs / 1000), per_page: 30 },
          },
        },
      ],
      select: (results) => {
        const res = results["network.fetch"]?.activities;
        if (!res || res.status !== 200 || !Array.isArray(res.json)) return { status: "empty", reason: "none" };
        const rows = res.json.filter(isActivity).map((a) => ({ name: a.name, sport: a.sport_type, movingMs: a.moving_time * 1000 }));
        return rows.length ? { status: "ready", data: rows } : { status: "empty", reason: "none" };
      },
      fixtures: (seed) => ({ status: "ready", data: [{ name: `Ride ${seed}`, sport: "Ride", movingMs: 1_800_000 }] }),
      Component: ActivitiesWidget,
    },
  ],
});
