/**
 * The `journey` detail sheet (PRD §8): the journey for one day, segment by
 * segment, over a `day` window (SDK 1.4.0), so a busy week never cuts a day
 * short. The focused segment is on the `Map` (a stay's marker and circle, a
 * journey's route and end marker, in its activity's colour), above the day's
 * list, where each row has its own start and end (a night at home reads
 * 18:40 – 08:10 on both days), its duration, a journey's distance
 * (`format.distance`, in the user's units), the activity's swatch, and
 * "This fragment" on the fragment's own segments. "Previous segment" and
 * "Next segment" move the focus, across days at either end of a day;
 * "Previous day" and "Next day" step within the seven days ending on the
 * fragment's day. Every step is a `setParams` press, disabled at the clamp;
 * the engine re-resolves on each. "Open map" opens the engine's fullscreen
 * map on that day and segment (`openFullscreenMap`). A day with no location
 * comes back as the engine's empty state; the buttons still step off it,
 * from the params (`emptyDayNav`).
 */
import type { ExtensionDetailProps, ExtensionDetailSheet, SdkFormat, SdkTranslate } from "@cadence-day/extensions-sdk";
import { journeyFixtures } from "./fixtures.js";
import { reasonKey, segmentTitle } from "./i18n.js";
import {
  emptyDayNav, fullscreenParams, journeyForDay, normalizeParams, stepDay, type JourneyData, type JourneyNav, type JourneyParams, type JourneySegment,
} from "./segments.js";

/** "18:40 – 08:10 · 810 min · 3.2 km", plus "This fragment" for the fragment's own segments. */
export function segmentDetail(s: JourneySegment, format: SdkFormat, t: SdkTranslate): string {
  const end = s.endedAt ?? s.endMs;
  const time = t("segment.time", { start: format.time(s.startedAt), end: format.time(end) });
  const parts = [t("segment.detail", { time, duration: format.duration(end - s.startedAt) })];
  const distance = s.distanceM === null ? "" : (format.distance?.(s.distanceM) ?? "");
  if (distance) parts.push(distance);
  if (s.inFragment) parts.push(t("detail.journey.thisFragment"));
  return parts.join(" · ");
}

function JourneySheet({ state, params, ui, format, t }: ExtensionDetailProps<JourneyData, JourneyParams | undefined>) {
  // An empty day never reaches `select` (the engine shows its own empty state), so the buttons come from the params.
  const d = state.status === "ready" ? state.data : null;
  const nav: JourneyNav = d ?? emptyDayNav(params);
  const date = d ? format.date(d.dayStartMs) : null;
  const focused = d && d.focus !== null ? d.segments[d.focus]! : null;
  const stay = { dayOffset: nav.dayOffset, segment: nav.focus ?? 0 };
  return (
    <ui.Card accessibilityLabel={date === null ? t("detail.journey.title") : t("detail.journey.label", { date })}>
      <ui.Stack direction="row" gap={8}>
        <ui.Button label={t("detail.journey.previousDay")} onPress={{ action: "setParams", params: stepDay(nav, -1) }} disabled={!nav.canStepBack} />
        <ui.Text role="title">{date ?? t("detail.journey.title")}</ui.Text>
        <ui.Button label={t("detail.journey.nextDay")} onPress={{ action: "setParams", params: stepDay(nav, 1) }} disabled={!nav.canStepForward} />
      </ui.Stack>
      {focused === null ? null : <ui.Map markers={focused.shapes.markers} routes={focused.shapes.routes} fit="all" />}
      <ui.Stack direction="row" gap={8}>
        <ui.Button label={t("detail.journey.previousSegment")} onPress={{ action: "setParams", params: nav.previousSegment ?? stay }} disabled={nav.previousSegment === null} />
        <ui.Text role="body">{focused === null ? t("detail.journey.none") : segmentTitle(focused.kind, t)}</ui.Text>
        <ui.Button label={t("detail.journey.nextSegment")} onPress={{ action: "setParams", params: nav.nextSegment ?? stay }} disabled={nav.nextSegment === null} />
      </ui.Stack>
      <ui.Button label={t("detail.journey.openMap")} onPress={{ action: "openFullscreenMap", params: fullscreenParams(nav) }} />
      {d === null ? (
        <ui.Empty reasonKey={state.status === "empty" ? state.reason : reasonKey("detail.journey.none")} />
      ) : d.segments.length === 0 ? null : (
        <ui.Section title={t("detail.journey.title")}>
          <ui.List limit={d.segments.length}>
            {d.segments.map((s, i) => (
              <ui.Row
                key={i}
                title={segmentTitle(s.kind, t)}
                detail={segmentDetail(s, format, t)}
                swatch={s.color}
                color={i === d.focus ? "accent" : undefined}
              />
            ))}
          </ui.List>
        </ui.Section>
      )}
    </ui.Card>
  );
}

export const journeySheet: ExtensionDetailSheet<JourneyData, JourneyParams | undefined> = {
  key: "journey",
  /** The `day` detail window on the chosen day; the engine clamps `dayOffset` to the seven days and cuts at now. */
  request: (params) => [{ capability: "location.segments", params: { dayOffset: normalizeParams(params).dayOffset } }],
  select: (results, ctx, params) => {
    // Absent means not granted or unavailable: say nothing rather than "no location".
    const rows = results["location.segments"];
    if (rows === undefined) return { status: "empty", reason: reasonKey("detail.journey.none") };
    return { status: "ready", data: journeyForDay(rows, { startMs: ctx.windowStartMs, endMs: ctx.windowEndMs }, params) };
  },
  fixtures: journeyFixtures,
  Component: JourneySheet,
};
