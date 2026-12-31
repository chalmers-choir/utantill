import { scoringTrack } from "@utantill/core/take";
import { expect, test } from "bun:test";
import { importScore } from "../../apps/api/src/features/library/import";
import { scoreSchema, setDuration, setLyric, unroll, TPQ } from "@utantill/core/score";
import { layoutScore } from "../../apps/web/src/features/practice/notation/engraving";
import { writtenView } from "../../apps/web/src/features/library/Staff";

function fixture(body: string) {
  const xml =
    '<score-partwise><part-list><score-part id="P"><part-name>Alto</part-name></score-part></part-list><part id="P">' +
    body +
    "</part></score-partwise>";
  const { score, decisions } = importScore("notation.xml", new TextEncoder().encode(xml), {});
  const voice = score.parts[0].voices[0];
  const edited = setLyric(score, voice.id, voice.notes[0].id, 1, "La");
  const saved = scoreSchema.parse(JSON.parse(JSON.stringify(edited)));
  const performance = unroll(saved, { id: "test", revision: 2 });
  return {
    saved,
    decisions,
    performance,
    layouts: [layoutScore(writtenView(saved, [1, 2]).song, 63), layoutScore(performance, 76)],
  };
}
const pitch = (step = "D", alter = 0) => `<pitch><step>${step}</step><alter>${alter}</alter><octave>4</octave></pitch>`;
test("a beamed eighth triplet keeps its middle rest and bracket after editing", () => {
  const body = ["begin", "", "end"]
    .map(
      (beam, i) => `<note>${beam ? pitch() : "<rest/>"}<duration>1</duration><type>eighth</type>
 <time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>
 ${beam ? `<beam>${beam}</beam><notations><tuplet type="${i ? "stop" : "start"}" bracket="yes"/></notations>` : ""}</note>`,
    )
    .join("");
  const { layouts, performance } = fixture(
    `<measure><attributes><divisions>3</divisions></attributes>${body}</measure>`,
  );
  expect(performance.tracks[0].map((n) => n.start)).toEqual([0, 2 / 3]);
  for (const layout of layouts) {
    expect(layout.notes[0][0].written).toMatchObject({
      value: 0.5,
      actual: 3,
      normal: 2,
      bracket: true,
      beams: ["begin"],
    });
    expect(layout.spans[0]).toMatchObject([
      { kind: "beam", start: 0, duration: 2 / 3 },
      { kind: "tuplet", number: 3, bracket: true },
    ]);
    expect(layout.rests[0][0].written?.value).toBe(0.5);
    expect(layout.notes[0][1].written?.beams).toEqual(["end"]);
  }
});
test("compound and additive beat groups split rests and syncopations without new attacks", () => {
  const body = ["6", "2+3", "3+2"]
    .map(
      (beats, i) =>
        `<measure><attributes><divisions>2</divisions><time><beats>${beats}</beats><beat-type>8</beat-type></time></attributes><forward><duration>1</duration></forward><note>${pitch()}<duration>${i ? 4 : 5}</duration></note></measure>`,
    )
    .join("");
  const { layouts, performance } = fixture(body);
  expect(performance.tracks[0]).toHaveLength(3);
  for (const layout of layouts) expect(layout.notes[0].map((n) => n.duration)).toEqual([1, 1.5, 0.5, 1.5, 1, 1]);
});
test("editing an eighth triplet changes elapsed ticks and resets the written value on resize", () => {
  const { saved } = fixture(`<measure><note>${pitch()}<duration>1</duration><type>quarter</type></note></measure>`);
  const voice = saved.parts[0].voices[0];
  const changed = setDuration(saved, voice.id, voice.notes[0].id, TPQ / 3);
  expect(changed.parts[0].voices[0].notes[0].written).toEqual({ value: 0.5, actual: 3, normal: 2 });
  expect(setDuration(changed, voice.id, voice.notes[0].id, TPQ).parts[0].voices[0].notes[0].written).toBeUndefined();
});
test("only the tied sharp sustains when its chord changes", () => {
  const chord = (step: string, tie: string) =>
    `<note>${pitch(step, -1)}<duration>1</duration></note><note><chord/>${pitch("E", 1)}<duration>1</duration><tie type="${tie}"/></note>`;
  const { performance, layouts } = fixture(`<measure>${chord("D", "start")}${chord("F", "stop")}</measure>`);
  for (const layout of layouts) expect(layout.notes[0][0].ties).toEqual([1]);
  expect(performance.tracks[0].map((n) => n.tones)).toEqual([
    [
      { midi: 61, duration: 1 },
      { midi: 65, duration: 2 },
    ],
    [
      { midi: 64, duration: 1 },
      { midi: 65, duration: 1, held: true },
    ],
  ]);
});
test("choosing verse two keeps its elision and melisma without changing verse one", () => {
  const { saved } = fixture(
    `<measure><note>${pitch()}<duration>1</duration><lyric number="1"><text>Oh</text></lyric><lyric number="2"><text>Du</text><elision>‿</elision><text>är</text><extend type="start"/></lyric></note><note>${pitch("E")}<duration>1</duration><lyric number="2"><extend type="stop"/></lyric></note></measure>`,
  );
  const played = unroll(saved, { id: "test", revision: 1, verse: 2 });
  expect(played.tracks[0][1]).toMatchObject({ word: "", extend: true });
  expect(played.tracks[0][0]).toMatchObject({ word: "Du‿är", extend: true });
  expect(saved.parts[0].voices[0].notes[0].lyrics?.[1].text).toBe("La");
});
test("printed directions, grace and phrasing follow the printed bar without changing playback", () => {
  const { saved, performance, decisions } =
    fixture(`<measure number="7a"><attributes><clef><sign>G</sign><line>2</line></clef></attributes>
 <direction><direction-type><words>Dolce</words><rehearsal>B</rehearsal><wedge type="crescendo"/><dynamics><pp/></dynamics></direction-type></direction>
 <note><grace/>${pitch("E")}</note><note>${pitch()}<duration>1</duration><notations><slur type="start"/><articulations><accent/></articulations></notations></note>
 <attributes><clef><sign>F</sign><line>4</line></clef></attributes>
 <direction><direction-type><wedge type="stop"/></direction-type></direction>
 <note>${pitch("F")}<duration>1</duration><notations><slur type="stop"/><fermata/><articulations><breath-mark/></articulations><ornaments><trill-mark/></ornaments></notations></note></measure>`);
  expect(performance.tracks[0]).toHaveLength(2);
  expect(saved.tempos).toEqual([]);
  expect(performance.marks?.[0].map((m) => m.value)).toEqual(
    expect.arrayContaining([
      "B",
      "Dolce",
      "crescendo",
      "pp",
      "accent",
      "fermata",
      "breath-mark",
      "bass",
      "start",
      "stop",
    ]),
  );
  expect(performance.marks?.[0].find((m) => m.kind === "grace")?.pitch?.step).toBe("E");
  expect(
    decisions.some((d) => d.severity === "warning" && d.summary.includes("7a") && d.summary.includes("Alto")),
  ).toBe(true);
});

test("a divisi entrance under a held note keeps its rest, stem and separate scoring line", () => {
  const { performance, layouts } =
    fixture(`<measure><note>${pitch()}<duration>4</duration></note><backup><duration>4</duration></backup>
 <note><rest/><duration>1</duration><voice>2</voice><type>quarter</type></note>
 <note>${pitch("E")}<duration>3</duration><voice>2</voice><type>half</type><dot/></note></measure>`);
  for (const layout of layouts) {
    expect(layout.notes[0]).toHaveLength(1);
    expect(layout.rests[1][0].duration).toBe(1);
    expect(layout.notes[1][0]).toMatchObject({ start: 1, duration: 3 });
  }
  expect(scoringTrack(performance, 1).map((n) => n.start)).toEqual([1]);
});

test("nested repeats and ambiguous endings are located in the preview", () => {
  const bar = (m: number, extra: string) =>
    `<measure number="${m}"><barline location="left"><repeat direction="forward"/>${extra}</barline><note>${pitch()}<duration>4</duration></note></measure>`;
  const { decisions } = fixture(bar(5, "") + bar(6, '<ending number="?" type="start"/>'));
  expect(decisions.filter((d) => d.severity === "warning" && d.summary.includes("Alto, measure 6"))).toHaveLength(2);
});

test("a full chord tie carries the last segment's partial sustain across a change", () => {
  const chord = (step: string, main: string, extra: string) =>
    `<note>${pitch(step)}<duration>1</duration>${main}</note><note><chord/>${pitch("E")}<duration>1</duration>${extra}</note>`;
  const start = '<tie type="start"/>',
    stop = '<tie type="stop"/>';
  const { performance } = fixture(
    `<measure>${chord("C", start, start)}${chord("C", stop, stop + start)}${chord("D", "", stop)}</measure>`,
  );
  expect(performance.tracks[0]).toHaveLength(2);
  expect(performance.tracks[0][0].tones?.[1].duration).toBe(3);
});
test("a repeat restores its first clef before the next change", () => {
  const { performance } = fixture(`<measure><attributes><clef><sign>G</sign><line>2</line></clef></attributes>
 <note>${pitch()}<duration>1</duration></note>
 <attributes><clef><sign>F</sign><line>4</line></clef></attributes>
 <note>${pitch()}<duration>1</duration></note><barline><repeat direction="backward"/></barline></measure>`);
  expect(performance.marks?.[0].map((m) => [m.start, m.value])).toEqual([
    [1, "bass"],
    [2, "treble"],
    [3, "bass"],
  ]);
});
test("a mixed triplet follows the written bracket and retains secondary beam hooks", () => {
  const body = [1, 2, 2, 1]
    .map(
      (
        duration,
        i,
      ) => `<note>${pitch()}<duration>${duration}</duration><type>${duration === 1 ? "16th" : "eighth"}</type>
 <time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>
 <beam number="1">${["begin", "continue", "continue", "end"][i]}</beam>
 ${duration === 1 ? `<beam number="2">${i ? "backward" : "forward"} hook</beam><notations><tuplet type="${i ? "stop" : "start"}"/></notations>` : ""}</note>`,
    )
    .join("");
  const { layouts } = fixture(`<measure><attributes><divisions>6</divisions></attributes>${body}</measure>`);
  for (const { spans } of layouts) {
    expect(spans[0].filter((s) => s.kind === "tuplet").map((s) => s.duration)).toEqual([5 / 6]);
    expect(spans[0].filter((s) => s.kind === "beam")).toHaveLength(3);
  }
});
