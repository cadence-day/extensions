/**
 * The `journey` detail sheet (PRD §8): the journey for one day, segment by
 * segment. The focused segment is on the `Map` (a stay's centroid, a
 * journey's path) above the day's list, where the fragment's own segments are
 * marked "This hour". "Previous segment" and "Next segment" move the focus,
 * across days at either end of a day; "Previous day" and "Next day" step
 * within the seven days ending on the fragment's day. Every step is a
 * `setParams` press, disabled at the clamp; the engine re-resolves on each.
 * The fullscreen map stays the engine's route: no SDK action reaches it yet,
 * so the sheet has no link to it.
 */
import type { ExtensionDetailProps, ExtensionDetailSheet, SdkFormat, SdkTranslate } from "@cadence-day/extensions-sdk";
import { journeyFixtures } from "./fixtures.js";
import { reasonKey, segmentTitle } from "./i18n.js";
import { daysFor, journeyForDay, stepDay, type JourneyData, type JourneyParams, type JourneySegment } from "./segments.js";

/** "09:10 – 09:40 · 30 min", plus "This hour" for the fragment's own segments. */
export function segmentDetail(s: JourneySegment, format: SdkFormat, t: SdkTranslate): string {
  const time = t("segment.time", { start: format.time(s.startMs), end: format.time(s.endMs) });
  const line = t("segment.detail", { time, duration: format.duration(s.endMs - s.startMs) });
  return s.inFragment ? `${line} · ${t("detail.journey.thisHour")}` : line;
}

function JourneySheet({ state, ui, format, t }: ExtensionDetailProps<JourneyData, JourneyParams | undefined>) {
  if (state.status !== "ready") {
    return <ui.Empty reasonKey={state.status === "empty" ? state.reason : reasonKey("detail.journey.none")} />;
  }
  const d = state.data;
  const date = format.date(d.dayStartMs);
  const focused = d.focus === null ? null : d.segments[d.focus]!;
  return (
    <ui.Card accessibilityLabel={t("detail.journey.label", { date })}>
      <ui.Stack direction="row" gap={8}>
        <ui.Button label={t("detail.journey.previousDay")} onPress={{ action: "setParams", params: stepDay(d, -1) }} disabled={!d.canStepBack} />
        <ui.Text role="title">{date}</ui.Text>
        <ui.Button label={t("detail.journey.nextDay")} onPress={{ action: "setParams", params: stepDay(d, 1) }} disabled={!d.canStepForward} />
      </ui.Stack>
      {focused === null ? null : <ui.Map points={focused.points} />}
      <ui.Stack direction="row" gap={8}>
        <ui.Button
          label={t("detail.journey.previousSegment")}
          onPress={{ action: "setParams", params: d.previousSegment ?? { dayOffset: d.dayOffset, segment: d.focus ?? 0 } }}
          disabled={d.previousSegment === null}
        />
        <ui.Text role="body">{focused === null ? t("detail.journey.none") : segmentTitle(focused.kind, t)}</ui.Text>
        <ui.Button
          label={t("detail.journey.nextSegment")}
          onPress={{ action: "setParams", params: d.nextSegment ?? { dayOffset: d.dayOffset, segment: d.focus ?? 0 } }}
          disabled={d.nextSegment === null}
        />
      </ui.Stack>
      {d.segments.length === 0 ? null : (
        <ui.Section title={t("detail.journey.title")}>
          <ui.List limit={d.segments.length}>
            {d.segments.map((s, i) => (
              <ui.Row key={i} title={segmentTitle(s.kind, t)} detail={segmentDetail(s, format, t)} color={i === d.focus ? "accent" : undefined} />
            ))}
          </ui.List>
        </ui.Section>
      )}
    </ui.Card>
  );
}

export const journeySheet: ExtensionDetailSheet<JourneyData, JourneyParams | undefined> = {
  key: "journey",
  /**
   * The `lastDays` 7 detail window, narrowed with `days` to start on the
   * chosen day (`daysFor`). The engine clamps it to the grant and to now.
   */
  request: (params) => [{ capability: "location.segments", params: { days: daysFor(params) } }],
  select: (results, ctx, params) => {
    // Absent means not granted or unavailable: say nothing rather than "no location".
    const rows = results["location.segments"];
    if (rows === undefined) return { status: "empty", reason: reasonKey("detail.journey.none") };
    return { status: "ready", data: journeyForDay(rows, { startMs: ctx.windowStartMs, endMs: ctx.windowEndMs }, params) };
  },
  fixtures: journeyFixtures,
  Component: JourneySheet,
};
