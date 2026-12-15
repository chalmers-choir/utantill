import { useState, type RefObject } from "react";
import { type Song, type VoiceNote, voiceNames } from "@utantill/core/music";
import { alignLyrics, underlay } from "@utantill/core/edit";

export function Lyrics({
  song,
  part,
  beat,
  index,
  lyric,
  replace,
  patch,
  fail,
  go,
}: {
  song: Song;
  part: number;
  beat: number;
  index: number;
  lyric: RefObject<HTMLInputElement | null>;
  replace: (notes: VoiceNote[], beat?: number) => void;
  patch: (changes: Partial<VoiceNote>, beat?: number) => void;
  fail: (message: string) => void;
  go: (beat: number) => void;
}) {
  const names = voiceNames(song);
  const track = song.tracks[part];
  const note = track[index]?.start === beat ? track[index] : undefined;
  const [source, copyFrom] = useState(0);
  const other =
    source !== part && track !== song.tracks[source] && song.tracks[source] ? source : part === 0 ? 1 : 0;
  function shiftWords(direction: number) {
    const edge = direction === 1 ? track.at(-1) : track[index];
    if (edge?.word && !window.confirm("This drops “" + edge.word + "” from the phrase. Continue?")) return;
    replace(
      track.map((n, i) =>
        i < index ? n : { ...n, word: i - direction < index ? "" : (track[i - direction]?.word ?? "") },
      ),
    );
  }
  return (
    <section>
      <h2>
        Lyrics <small>{track.filter((n) => !n.word).length} blank</small>
      </h2>
      <div className="toolLine">
        <input
          aria-label="Syllable"
          ref={lyric}
          placeholder="Syllable"
          disabled={!note}
          value={note?.word ?? ""}
          onChange={(e) => patch({ word: e.target.value })}
          onPaste={(e) => {
            const words = underlay(e.clipboardData.getData("text"));
            if (words.length < 2) return;
            e.preventDefault();
            if (words.length > track.length - index) {
              fail("The pasted lyrics run past the end of this voice.");
              return;
            }
            replace(
              track.map((n, i) => (words[i - index] ? { ...n, word: words[i - index] } : n)),
              track[index + words.length - 1].start,
            );
          }}
          onKeyDown={(e) => {
            if (![" ", "Enter", "-"].includes(e.key)) return;
            e.preventDefault();
            const next = track[index + (e.shiftKey ? -1 : 1)];
            if (e.key === "-" && note) patch({ word: note.word.replace(/-$/, "") + "-" }, next?.start);
            else if (next) go(next.start);
            requestAnimationFrame(() => lyric.current?.select());
          }}
        />
        <button
          disabled={!track.some((n) => !n.word)}
          onClick={() =>
            go((track.find((n) => !n.word && n.start > beat) ?? track.find((n) => !n.word))!.start)
          }
        >
          Next blank
        </button>
      </div>
      <p>Space advances. Paste hy-phen-at-ed text or use _ to hold.</p>
      <div className="toolLine">
        <button disabled={!note} onClick={() => shiftWords(-1)}>
          ← Earlier
        </button>
        <button disabled={!note} onClick={() => shiftWords(1)}>
          Later →
        </button>
        <small>From here</small>
      </div>
      {names.length > 1 && (
        <div className="toolLine">
          <select aria-label="Lyrics source" value={other} onChange={(e) => copyFrom(+e.target.value)}>
            {names.map(
              (n, i) =>
                i !== part && (
                  <option key={i} value={i}>
                    {n}
                  </option>
                ),
            )}
          </select>
          <button
            title="Copy syllables at identical note starts"
            onClick={() => replace(alignLyrics(track, song.tracks[other]))}
          >
            Fill blanks
          </button>
        </div>
      )}
    </section>
  );
}
