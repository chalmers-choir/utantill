import { Markings, clefAt } from "../practice/notation/Markings";
import { type ClipboardEventHandler, useLayoutEffect, useMemo, useRef, useState } from "react";
import { keyAt, keyName, writtenStaff } from "@utantill/core/keySignature";
import {
  writtenAttack,
  clefNumber,
  staffNotation,
  activeKeys,
  activeTimes,
  legacyPitch,
  quarters,
  syllableText,
  ticks,
  writtenStarts,
  type At,
  type Measure,
  type Part,
  type Score,
  type Voice,
} from "@utantill/core/score";
import { signed } from "@utantill/core/take";
import { tempoLabel } from "@utantill/core/tempo";
import { RhythmSpan, bottom, clefs, lineY, Note, Rest, Signature, TimeSignature } from "../practice/notation/Symbols";
import { layoutScore, visible, type LayoutNote } from "../practice/notation/engraving";
import type { Selection } from "./draftStore";

export type Row = { part: Part; voice: Voice; divisi: boolean };
// One staff line per voice; divisi voices follow the main voice of their part.
export const rowsOf = (score: Score): Row[] =>
  score.parts.flatMap((part) => part.voices.map((voice, i) => ({ part, voice, divisi: i > 0 })));

// The written score in the shape engraving reads: every written measure once,
// in order, positions in quarter notes. Ties stay separate written notes.
export function writtenView(score: Score, verses: number[]) {
  const starts = writtenStarts(score).map(quarters);
  const times = activeTimes(score);
  const keys = activeKeys(score);
  const voices = rowsOf(score).map((r) => r.voice);
  const order = score.measures.map((_, m) => ({ m }));
  const tracks: LayoutNote[][] = voices.map((voice) =>
    voice.notes.map((n) => {
      const [main, ...extra] = n.pitches;
      const word = verses.map((v) => syllableText(n.lyrics?.[v])).reduce((a, b) => (b.length > a.length ? b : a), "");
      return {
        ...legacyPitch(main),
        written: n.written,
        ties: n.ties,
        start: starts[n.m] + quarters(n.offset),
        duration: quarters(n.duration),
        bar: n.m,
        word,
        cents: n.cents ?? 0,
        // Written spelling is kept as stored.
        explicit: true,
        ...(extra.length ? { extra: extra.map(legacyPitch) } : {}),
        ...(n.tie ? { tie: true } : {}),
      };
    }),
  );
  const keyChanges = keys.flatMap((key, m) =>
    m && (key.fifths !== keys[m - 1].fifths || key.mode !== keys[m - 1].mode) ? [{ bar: m, key }] : [],
  );
  const tempos = score.tempos.map((t) => {
    const start = starts[t.m] + quarters(t.offset);
    return { start, end: Math.min(start + quarters(t.ramp ?? 0), starts.at(-1)!), bpm: t.bpm };
  });
  const meters = times.map((t) => [t.beats, t.unit] as [number, number]);
  return {
    starts,
    song: {
      ...staffNotation(score.parts, order, starts),
      groups: times.map((t) => t.groups),

      boundaries: starts,
      key: keys[0],
      keyChanges,
      meters,
      tempos,
      tracks,
      bpm: score.bpm,
    },
  };
}

const jumpText = (j: NonNullable<Measure["jump"]>) =>
  (j.to === "start" ? "D.C." : "D.S.") + (j.until === "fine" ? " al Fine" : j.until === "coda" ? " al Coda" : "");

type Props = {
  score: Score;
  // Visible rows, by voice id.
  shown: string[];
  selection: Selection;
  verses: number[];
  verse: number;
  // Playback position in written quarter notes.
  playing?: number;
  numbers: boolean;
  tuning: boolean;
  select: (voice: string, at: At) => void;
  editing: boolean;
  close: () => void;
  paste: ClipboardEventHandler<HTMLInputElement>;
  write: (text: string) => void;
  advance: (direction: number, hyphen: boolean) => void;
};

export function Staff({
  score,
  shown: shownIds,
  selection,
  verses,
  verse,
  playing,
  numbers,
  tuning,
  select,
  editing,
  close,
  paste,
  write,
  advance,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [view, setView] = useState({ left: 0, top: 0, width: 1200 });
  const allRows = useMemo(() => rowsOf(score), [score]);
  const { starts, song } = useMemo(() => writtenView(score, verses), [score, verses]);
  const written = useMemo(() => song.tracks.map((track) => writtenStaff(song, track)), [song]);
  const { spans, at, rests, notes, inset, signatures, meterChanges } = useMemo(() => layoutScore(song, 63), [song]);
  const rows = allRows.map((r, p) => ({ ...r, p })).filter((r) => shownIds.includes(r.voice.id));
  const x = (t: number) => 40 + (inset.get(0) ?? 0) + at(t);
  const width = x(starts.at(-1)!) + 20;
  const beat = starts[selection.m] + quarters(selection.offset);
  const cursor = x(playing ?? beat);
  const showOffsets = tuning && rows.some((r) => r.voice.notes.some((n) => n.cents));
  const lyricLines = Math.max(1, verses.length);
  const extraRoom = song.marks.some((row) => row.length) ? 54 : spans.some((row) => row.length) ? 20 : 0;
  const row = extraRoom + (showOffsets ? 146 : 126) + 15 * (lyricLines - 1);
  const form = score.measures.some((m) => m.ending || m.segno || m.coda || m.toCoda || m.fine || m.jump);
  const top = (song.tempos.length ? 28 : 10) + (form ? 18 : 0);
  const height = top + row * rows.length + 6;
  const center = (i: number) => top + row * i + 55 + extraRoom * 0.66;
  const left = (t: number) =>
    x(t) - 26 - (inset.get(t) ?? 0) - (signatures.get(t)?.width ?? 0) - (meterChanges.has(t) ? 34 : 0);
  const bars = useMemo(
    () => starts.slice(0, -1).map((start, bar) => ({ bar, start, duration: starts[bar + 1] - start })),
    [starts],
  );
  const visibleBars = visible(bars, x, view.left - 250, view.left + view.width + 250);
  const first = visibleBars.find((b) => left(b.start + b.duration) > view.left)?.bar ?? 0;
  const firstRow = Math.max(0, Math.ceil((view.top - top - 18) / row));
  const key = keyAt(song, first);
  const sig = 76 + Math.abs(key.fifths) * 11;
  const activeRow = rows.findIndex((r) => r.voice.id === selection.voice);
  const selected = allRows
    .find((r) => r.voice.id === selection.voice)
    ?.voice.notes.find((n) => n.m === selection.m && n.offset === selection.offset);
  const position = (t: number): At => {
    let m = 0;
    while (m < starts.length - 2 && starts[m + 1] <= t + 1e-9) m++;
    return { m, offset: ticks(t - starts[m]) };
  };

  useLayoutEffect(() => {
    const el = host.current!;
    const measure = () => setView({ left: el.scrollLeft, top: el.scrollTop, width: el.clientWidth });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = host.current!;
    const margin = editing ? 62 : 32;
    if (cursor < el.scrollLeft + margin || cursor > el.scrollLeft + el.clientWidth - margin)
      el.scrollLeft = Math.max(0, cursor - el.clientWidth * 0.35);
    const y = center(activeRow);
    if (y - 50 < el.scrollTop || y + 77 > el.scrollTop + el.clientHeight)
      el.scrollTop = Math.max(0, y - el.clientHeight / 2);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- predates the linter
  }, [cursor, activeRow, editing, row]);
  useLayoutEffect(() => {
    if (editing) {
      input.current?.focus({ preventScroll: true });
      input.current?.select();
    }
  }, [editing, selection]);

  const stride = Math.max(1, Math.ceil((bars.length * 36) / view.width));
  return (
    <>
      {view.width < width && (
        <div className="songStrip">
          <div
            className="stripWindow"
            style={{ left: (view.left / width) * 100 + "%", width: (view.width / width) * 100 + "%" }}
          />
          {bars
            .filter((b) => b.bar % stride === 0)
            .map((b) => (
              <span key={b.bar} style={{ left: (left(b.start) / width) * 100 + "%" }}>
                {numbers && score.measures[b.bar].label}
              </span>
            ))}
          <i style={{ left: (cursor / width) * 100 + "%" }} />
          <input
            aria-label="Scroll score"
            type="range"
            min={0}
            max={width}
            step="any"
            value={view.left + view.width / 2}
            aria-valuetext={"Bar " + score.measures[first].label}
            onChange={(e) => {
              host.current!.scrollLeft = +e.target.value - view.width / 2;
            }}
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              host.current!.scrollLeft += e.key === "ArrowLeft" ? -100 : 100;
            }}
          />
        </div>
      )}
      <div className="staffView">
        <svg width={sig} height={height} aria-hidden="true" style={{ transform: "translateY(" + -view.top + "px)" }}>
          {rows.map(({ part, voice, divisi, p }, i) => {
            const clef = clefAt(clefNumber[part.clef], song.marks[p], starts[first]);
            return (
              <g
                key={voice.id}
                transform={`translate(0 ${center(i)})`}
                fill={selection.voice === voice.id ? "#b84014" : part.role === "voice" ? "#292825" : "#76746e"}
                onClick={() => select(voice.id, { m: selection.m, offset: 0 })}
              >
                <text x="10" y="-36" fontSize="12" fontWeight="650" fontStyle={divisi ? "italic" : undefined}>
                  {voice.name.slice(0, Math.floor(sig / 8))}
                </text>
                {[0, 2, 4, 6, 8].map((step) => (
                  <path key={step} d={`M8 ${lineY(step)}H${sig}`} stroke="#97968f" />
                ))}
                <text fontFamily="Music" fontSize="36" x="12" y={clef === 3 ? -9 : 9}>
                  {clefs[clef]}
                </text>
                <Signature fifths={key.fifths} bass={clef === 3} x={43} />
                <TimeSignature groups={song.groups[first]} meter={song.meters[first]} x={sig - 16} />
              </g>
            );
          })}
        </svg>
        <div
          ref={host}
          onScroll={(e) =>
            setView({
              left: e.currentTarget.scrollLeft,
              top: e.currentTarget.scrollTop,
              width: e.currentTarget.clientWidth,
            })
          }
        >
          <svg width={width} height={height} aria-label="Editable staff">
            {song.tempos.map((m, i) => (
              <g
                key={m.start}
                transform={`translate(${x(m.start)} 16)`}
                fill="#ac441d"
                onClick={() => select(selection.voice, position(m.start))}
              >
                <text fontStyle="italic" fontSize="13">
                  {tempoLabel(song, i)}
                </text>
                <path d={`M0 5H${x(m.end) - x(m.start)}`} stroke="#ac441d" strokeDasharray="4 3" />
              </g>
            ))}
            {rows.map(({ part, voice, p }, i) => {
              const clef = clefNumber[part.clef];
              return (
                <g key={voice.id} transform={`translate(0 ${center(i)})`}>
                  {[0, 2, 4, 6, 8].map((step) => (
                    <path key={step} d={`M0 ${lineY(step)}H${width - 12}`} stroke="#97968f" />
                  ))}
                  <path d={`M${width - 12} -18v36`} stroke="#716f6a" />
                  {visibleBars.map(({ start: t, bar }) => {
                    const signature = signatures.get(t);
                    const measure = score.measures[bar];
                    const w = left(starts[bar + 1]) - left(t);
                    const marks = i === firstRow;
                    return (
                      <g
                        key={bar}
                        transform={`translate(${left(t)} 0)`}
                        onClick={() => select(voice.id, { m: bar, offset: 0 })}
                      >
                        <rect y="-51" width={w} height="113" fill="transparent" />
                        <path d="M0 -18v36" stroke="#716f6a" />
                        {measure.repeatStart && (
                          <g fill="#3d3c38">
                            <rect x="1" y="-18" width="3" height="36" />
                            <path d="M7 -18v36" stroke="#3d3c38" />
                            <circle cx="11" cy={lineY(5)} r="1.8" />
                            <circle cx="11" cy={lineY(3)} r="1.8" />
                          </g>
                        )}
                        {measure.repeatEnd && (
                          <g fill="#3d3c38">
                            <rect x={w - 3} y="-18" width="3" height="36" />
                            <path d={`M${w - 6} -18v36`} stroke="#3d3c38" />
                            <circle cx={w - 10} cy={lineY(5)} r="1.8" />
                            <circle cx={w - 10} cy={lineY(3)} r="1.8" />
                            {marks && measure.repeatEnd > 2 && (
                              <text x={w - 4} y="-23" fontSize="11" textAnchor="end" fill="#686763">
                                ×{measure.repeatEnd}
                              </text>
                            )}
                          </g>
                        )}
                        {numbers && marks && (
                          <text y="-23" textAnchor="middle" fontSize="11" fill="#686763">
                            {measure.label}
                          </text>
                        )}
                        {marks && measure.ending && (
                          <g stroke="#3d3c38" fill="#3d3c38">
                            <path d={`M2 -30V-46H${w - 4}`} fill="none" />
                            {score.measures[bar - 1]?.ending?.join() !== measure.ending.join() && (
                              <text x="6" y="-35" fontSize="11" stroke="none">
                                {measure.ending.join(", ")}.
                              </text>
                            )}
                          </g>
                        )}
                        {marks && (measure.segno || measure.coda) && (
                          <text x="8" y="-28" fontFamily="Music" fontSize="26" fill="#3d3c38">
                            {measure.segno ? "" : ""}
                          </text>
                        )}
                        {marks && (measure.toCoda || measure.fine || measure.jump) && (
                          <text x={w - 6} y="-27" fontSize="12" fontStyle="italic" textAnchor="end" fill="#3d3c38">
                            {[
                              measure.fine && "Fine",
                              measure.toCoda && "To Coda",
                              measure.jump && jumpText(measure.jump),
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </text>
                        )}
                        {signature && <Signature {...signature} x={7} bass={clef === 3} />}
                        {signature && marks && (
                          <text x="4" y="-42" fontSize="12" fill="#a33a13">
                            {keyName(keyAt(song, bar))}
                          </text>
                        )}
                        {meterChanges.has(t) && (
                          <TimeSignature
                            groups={song.groups[bar]}
                            meter={song.meters[bar]}
                            x={17 + (signature?.width ?? 0)}
                          />
                        )}
                      </g>
                    );
                  })}
                  <Markings
                    marks={song.marks[p]}
                    initial={clef}
                    x={x}
                    left={view.left}
                    right={view.left + view.width}
                  />
                  {spans[p].map(
                    (span, k) =>
                      x(span.start + span.duration) > view.left - 200 &&
                      x(span.start) < view.left + view.width + 200 && <RhythmSpan key={"span" + k} span={span} x={x} />,
                  )}
                  {visible(rests[p], x, view.left - 200, view.left + view.width + 200).map((r) => {
                    const pos = position(r.start);
                    const active =
                      voice.id === selection.voice && pos.m === selection.m && pos.offset === selection.offset;
                    return (
                      <g
                        key={r.start}
                        transform={`translate(${x(r.start)} 0)`}
                        onClick={() => select(voice.id, pos)}
                        fill={active ? "#b84014" : "#666"}
                      >
                        <rect x="-16" y="-34" width="32" height="85" fill="transparent" />
                        <Rest written={r.written} whole={r.whole} duration={r.duration} />
                      </g>
                    );
                  })}
                  {visible(notes[p], x, view.left - 200, view.left + view.width + 200).map((n) => {
                    const clef = clefAt(clefNumber[part.clef], song.marks[p], n.start);
                    const s = written[p][n.index],
                      note = voice.notes[n.index];
                    const active =
                      voice.id === selection.voice && note.m === selection.m && note.offset === selection.offset;
                    const dx = x(n.start);
                    const low = Math.min(s.line, ...s.extra.map((e) => e.line)) - bottom[clef];
                    const spacing = (x(n.start + n.duration) - dx) / n.duration;
                    const attack = writtenAttack(voice.notes, n.index, verse);
                    const held = attack !== note;
                    return (
                      <g key={n.start} className="attack" onClick={() => select(voice.id, attack)}>
                        <rect
                          className="hoverNote"
                          x={dx - 18}
                          y="-41"
                          width="36"
                          height="105"
                          rx="5"
                          fill="transparent"
                        />
                        <Note
                          ties={n.ties}
                          written={n.written}
                          beamed={n.beamed}
                          tie={n.tie}
                          continuation={n.continuation}
                          selected={active}
                          step={s.line - bottom[clef]}
                          accidental={held ? "" : s.accidental}
                          extra={s.extra.map((v) => ({ step: v.line - bottom[clef], accidental: v.accidental }))}
                          x={dx}
                          duration={n.duration}
                          word=""
                          ink={active ? "#c24212" : part.role === "voice" ? "#212323" : "#6f6d68"}
                          onSeek={(head) => select(voice.id, writtenAttack(voice.notes, n.index, verse, head))}
                          spacing={spacing}
                        />
                        {!n.continuation &&
                          verses.map((v, k) => {
                            const syllable = note.lyrics?.[v];
                            if (!syllable || (active && editing && v === verse)) return null;
                            const y = (low <= -4 || song.marks[p].length ? 64 : 50) + 15 * k;
                            const end = x(n.start + quarters(note.duration)) - dx;
                            return (
                              <g
                                key={v}
                                className="lyrics"
                                fontWeight={active && v === verse ? 600 : 400}
                                fill={v === verse ? undefined : "#77756f"}
                              >
                                <text x={dx} y={y} textAnchor="middle">
                                  {syllable.text}
                                </text>
                                {(syllable.syllabic === "begin" || syllable.syllabic === "middle") && (
                                  <text x={dx + end / 2} y={y} textAnchor="middle">
                                    -
                                  </text>
                                )}
                                {syllable.extend && (
                                  <path
                                    d={`M${dx + 4 + syllable.text.length * 3.5} ${y + 1}H${dx + end - 4}`}
                                    stroke="currentColor"
                                  />
                                )}
                              </g>
                            );
                          })}
                        {tuning && !!note.cents && !n.continuation && (
                          <text x={dx} y={79 + 15 * (lyricLines - 1)} fontSize="12" textAnchor="middle" fill="#a33a13">
                            {signed(note.cents)}¢
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })}
            {playing !== undefined && (
              <path d={`M${cursor} 25V${height - 10}`} stroke="#d45124" strokeWidth="2" pointerEvents="none" />
            )}
          </svg>
          {editing && selected && (
            <input
              ref={input}
              className="inlineLyric"
              aria-label={"Inline lyric, verse " + verse}
              style={{
                left: Math.max(3, x(beat) - 51),
                top: center(activeRow) + 30 + 15 * Math.max(0, verses.indexOf(verse)),
              }}
              value={syllableText(selected.lyrics?.[verse])}
              onPaste={paste}
              onChange={(e) => write(e.target.value)}
              onBlur={close}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Escape" || e.key === "Enter") close();
                else if (["ArrowLeft", "ArrowRight", " ", "-"].includes(e.key))
                  advance(e.key === "ArrowLeft" || (e.key === " " && e.shiftKey) ? -1 : 1, e.key === "-");
                else return;
                e.preventDefault();
                e.stopPropagation();
              }}
            />
          )}
        </div>
      </div>
    </>
  );
}
