import { type ClipboardEventHandler, useLayoutEffect, useMemo, useRef, useState } from "react";
import { keyAt, keyName, writtenStaff } from "@utantill/core/keySignature";
import { clefFor } from "@utantill/core/edit";
import { voiceNames, type Song } from "@utantill/core/music";
import { signed } from "@utantill/core/take";
import { tempoLabel } from "@utantill/core/tempo";
import { bottom, clefs, lineY, Note, Rest, Signature, TimeSignature } from "../practice/Symbols";
import { layoutScore, visible } from "../practice/engraving";

type Props = {
  song: Song;
  part: number;
  beat: number;
  playing?: number;
  parts: number[];
  numbers: boolean;
  tuning: boolean;
  select: (beat: number, part: number) => void;
  editing: boolean;
  close: () => void;
  paste: ClipboardEventHandler<HTMLInputElement>;
  write: (word: string) => void;
  advance: (direction: number, hyphen: boolean) => void;
};

export function Staff({
  song,
  part,
  beat,
  playing,
  parts,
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
  const names = voiceNames(song);
  const written = useMemo(() => song.tracks.map((track) => writtenStaff(song, track)), [song]);
  const { at, rests, notes, inset, signatures, meterChanges } = useMemo(
    () => layoutScore(song, 63),
    [song],
  );
  const x = (t: number) => 40 + (inset.get(0) ?? 0) + at(t);
  const width = x(song.boundaries.at(-1)!) + 20;
  const cursor = x(playing ?? beat);
  const showOffsets = tuning && parts.some((p) => song.tracks[p].some((n) => n.cents));
  const row = showOffsets ? 146 : 126;
  const top = song.tempos?.length ? 28 : 10;
  const height = top + row * parts.length + 6;
  const center = (i: number) => top + row * i + 55;
  const left = (t: number) =>
    x(t) - 26 - (inset.get(t) ?? 0) - (signatures.get(t)?.width ?? 0) - (meterChanges.has(t) ? 34 : 0);
  const bars = useMemo(
    () =>
      song.boundaries
        .slice(0, -1)
        .map((start, bar) => ({ bar, start, duration: song.boundaries[bar + 1] - start })),
    [song.boundaries],
  );
  const shown = visible(bars, x, view.left - 250, view.left + view.width + 250);
  const first = shown.find((b) => left(b.start + b.duration) > view.left)?.bar ?? 0;
  const firstRow = Math.max(0, Math.ceil((view.top - top - 18) / row));
  const key = keyAt(song, first);
  const sig = 76 + Math.abs(key.fifths) * 11;
  const activeRow = parts.indexOf(part);
  const selected = song.tracks[part].find((n) => n.start === beat);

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
  }, [cursor, activeRow, editing, row]);
  useLayoutEffect(() => {
    if (editing) {
      input.current?.focus({ preventScroll: true });
      input.current?.select();
    }
  }, [editing, beat, part]);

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
                {numbers && b.bar + 1}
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
            aria-valuetext={"Bar " + (first + 1)}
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
        <svg
          width={sig}
          height={height}
          aria-hidden="true"
          style={{ transform: "translateY(" + -view.top + "px)" }}
        >
          {parts.map((p, i) => {
            const clef = clefFor(song, p);
            return (
              <g
                key={p}
                transform={`translate(0 ${center(i)})`}
                fill={part === p ? "#b84014" : "#292825"}
                onClick={() => select(beat, p)}
              >
                <text x="10" y="-36" fontSize="12" fontWeight="650">
                  {names[p].slice(0, Math.floor(sig / 8))}
                </text>
                {[0, 2, 4, 6, 8].map((step) => (
                  <path key={step} d={`M8 ${lineY(step)}H${sig}`} stroke="#97968f" />
                ))}
                <text fontFamily="Bravura" fontSize="36" x="12" y={clef === 3 ? -9 : 9}>
                  {clefs[clef]}
                </text>
                <Signature fifths={key.fifths} bass={clef === 3} x={43} />
                <TimeSignature meter={song.meters?.[first] ?? song.meter} x={sig - 16} />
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
            {song.tempos?.map((m, i) => (
              <g
                key={m.start}
                transform={`translate(${x(m.start)} 16)`}
                fill="#ac441d"
                onClick={() => select(m.start, part)}
              >
                <text fontStyle="italic" fontSize="13">
                  {tempoLabel(song, i)}
                </text>
                <path d={`M0 5H${x(m.end) - x(m.start)}`} stroke="#ac441d" strokeDasharray="4 3" />
              </g>
            ))}
            {parts.map((p, i) => {
              const clef = clefFor(song, p);
              const track = song.tracks[p];
              return (
                <g key={p} transform={`translate(0 ${center(i)})`}>
                  {[0, 2, 4, 6, 8].map((step) => (
                    <path key={step} d={`M0 ${lineY(step)}H${width - 12}`} stroke="#97968f" />
                  ))}
                  <path d={`M${width - 12} -18v36`} stroke="#716f6a" />
                  {shown.map(({ start: t, bar }) => {
                    const signature = signatures.get(t);
                    return (
                      <g key={bar} transform={`translate(${left(t)} 0)`} onClick={() => select(t, p)}>
                        <rect
                          y="-51"
                          width={left(song.boundaries[bar + 1]) - left(t)}
                          height="113"
                          fill="transparent"
                        />
                        <path d="M0 -18v36" stroke="#716f6a" />
                        {numbers && i === firstRow && (
                          <text y="-23" textAnchor="middle" fontSize="11" fill="#686763">
                            {bar + 1}
                          </text>
                        )}
                        {signature && <Signature {...signature} x={7} bass={clef === 3} />}
                        {signature && i === firstRow && (
                          <text x="4" y="-42" fontSize="12" fill="#a33a13">
                            {keyName(keyAt(song, bar))}
                          </text>
                        )}
                        {meterChanges.has(t) && (
                          <TimeSignature meter={song.meters![bar]} x={17 + (signature?.width ?? 0)} />
                        )}
                      </g>
                    );
                  })}
                  {visible(rests[p], x, view.left - 200, view.left + view.width + 200).map((r) => (
                    <g
                      key={r.start}
                      transform={`translate(${x(r.start)} 0)`}
                      onClick={() => select(r.start, p)}
                      fill={p === part && beat === r.start ? "#b84014" : "#666"}
                    >
                      <rect x="-16" y="-34" width="32" height="85" fill="transparent" />
                      <Rest whole={r.whole} duration={r.duration} />
                    </g>
                  ))}
                  {visible(notes[p], x, view.left - 200, view.left + view.width + 200).map((n) => {
                    const s = written[p][n.index],
                      attack = track[n.index];
                    const active = p === part && attack.start === beat;
                    const dx = x(n.start);
                    return (
                      <g key={n.start} className="attack" onClick={() => select(attack.start, p)}>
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
                          tie={n.tie}
                          continuation={n.continuation}
                          selected={active}
                          step={s.line - bottom[clef]}
                          accidental={s.accidental}
                          extra={s.extra.map((v) => ({
                            step: v.line - bottom[clef],
                            accidental: v.accidental,
                          }))}
                          x={dx}
                          duration={n.duration}
                          word={active && editing ? "" : n.word}
                          ink={active ? "#c24212" : "#212323"}
                          onSeek={() => {}}
                          spacing={(x(n.start + n.duration) - dx) / n.duration}
                        />
                        {tuning && !!attack.cents && !n.continuation && (
                          <text x={dx} y="79" fontSize="12" textAnchor="middle" fill="#a33a13">
                            {signed(attack.cents)}¢
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })}
            {playing !== undefined && (
              <path
                d={`M${cursor} 25V${height - 10}`}
                stroke="#d45124"
                strokeWidth="2"
                pointerEvents="none"
              />
            )}
          </svg>
          {editing && selected && (
            <input
              ref={input}
              className="inlineLyric"
              aria-label="Inline lyric"
              style={{ left: Math.max(3, x(beat) - 51), top: center(activeRow) + 30 }}
              value={selected.word}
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
