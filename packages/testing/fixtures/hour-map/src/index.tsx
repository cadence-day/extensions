/**
 * A synthetic fixture for SDK 1.4.0: a fragment widget filtered to the
 * fragment's activity and drawn with `Map` markers and routes (a still
 * thumbnail; a tap opens the fullscreen map), and a `day` detail sheet with
 * the declared location fields, `format.distance` and an "Open map" press.
 */
import {
  defineExtension, type ExtensionDetailProps, type ExtensionManifest, type ExtensionWidgetProps, type LocationSegment,
  type MapMarker, type MapRoute,
} from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";

interface Drawn {
  markers: MapMarker[];
  routes: MapRoute[];
}
interface Day {
  rows: LocationSegment[];
}
interface Params {
  dayOffset?: number;
}

const rowsOf = (raw: unknown): LocationSegment[] => (Array.isArray(raw) ? (raw as LocationSegment[]) : []);
const at = (p: { latitude: number; longitude: number }) => ({ lat: p.latitude, lng: p.longitude });

export function draw(rows: LocationSegment[], color?: string | null): Drawn {
  const markers: MapMarker[] = [];
  const routes: MapRoute[] = [];
  for (const s of rows) {
    const c = color ?? s.activityColor ?? undefined;
    if (s.kind === "stay" && s.centroid) markers.push({ ...at(s.centroid), ...(s.radiusM ? { radiusM: s.radiusM } : {}), color: c });
    if (s.kind === "journey" && s.path && s.path.length > 1) {
      routes.push({ points: s.path.map(at), color: c });
      markers.push({ ...at(s.path[s.path.length - 1]!), color: c });
    }
  }
  return { markers, routes };
}

function MapWidget({ state, ui }: ExtensionWidgetProps<Drawn>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={state.status === "empty" ? state.reason : "loading"} />;
  return (
    <ui.Card onPress={{ action: "openFullscreenMap" }}>
      <ui.Map markers={state.data.markers} routes={state.data.routes} interactive={false} fit="all" />
    </ui.Card>
  );
}

function DaySheet({ state, ui, format, t, params }: ExtensionDetailProps<Day, Params | undefined>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={state.status === "empty" ? state.reason : "loading"} />;
  const { markers, routes } = draw(state.data.rows);
  return (
    <ui.Stack>
      <ui.Map markers={markers} routes={routes} />
      <ui.Button label={t("detail.openMap")} onPress={{ action: "openFullscreenMap", params: { dayOffset: params?.dayOffset ?? 0 } }} />
      <ui.List>
        {state.data.rows.map((s, i) => (
          <ui.Row
            key={i}
            title={t(`segment.${s.kind}`)}
            detail={[format.time(s.startedAt ?? s.startMs), s.distanceM != null ? format.distance?.(s.distanceM) : null].filter(Boolean).join(" · ")}
            swatch={s.activityColor}
          />
        ))}
      </ui.List>
    </ui.Stack>
  );
}

export default defineExtension({
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [
    {
      key: "map",
      request: (ctx) => [{ capability: "location.segments", params: ctx.activityId ? { activityId: ctx.activityId } : {} }],
      select: (results, ctx) => {
        const d = draw(rowsOf(results["location.segments"]), ctx.activityColor);
        return d.markers.length || d.routes.length ? { status: "ready", data: d } : { status: "empty", reason: "no-data" };
      },
      fixtures: () => ({ status: "ready", data: draw([{ kind: "stay", startMs: 0, endMs: 1, centroid: { latitude: 0.01, longitude: 0.01 }, radiusM: 80 }]) }),
      Component: MapWidget,
    },
  ],
  detailSheet: {
    key: "day",
    request: (params: Params | undefined) => [{ capability: "location.segments", params: { dayOffset: params?.dayOffset ?? 0 } }],
    select: (results) => ({ status: "ready", data: { rows: rowsOf(results["location.segments"]) } }),
    fixtures: () => ({ status: "ready", data: { rows: [] } }),
    Component: DaySheet,
  },
});
