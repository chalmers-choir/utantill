import { useState, type ClipboardEventHandler, type RefObject } from "react";
import {
  allVoices,
  attacks,
  fillLyrics,
  findVoice,
  setLyric,
  shiftLyrics,
  syllableText,
  type At,
  type Note,
  type Score,
} from "@utantill/core/score";

export function Lyrics({
  score,
  voice: voiceId,
  note,
  verse,
  verses,
  setVerse,
  lyric,
  edit,
  paste,
  go,
}: {
  score: Score;
  voice: string;
  // The selected attack, if any.
  note?: Note;
  verse: number;
  verses: number[];
  setVerse: (verse: number) => void;
  lyric: RefObject<HTMLInputElement | null>;
  edit: (change: (score: Score) => Score, at?: At) => void;
  paste: ClipboardEventHandler<HTMLInputElement>;
  go: (at: At) => void;
}) {
  const line = attacks(findVoice(score, voiceId).voice, verse);
  const index = note ? line.indexOf(note) : -1;
  const others = allVoices(score).filter((v) => v.voice.id !== voiceId);
  const [source, copyFrom] = useState<string>();
  const from = others.find((v) => v.voice.id === source)?.voice.id ?? others[0]?.voice.id;
  const blank = line.filter((n) => !n.lyrics?.[verse]);
  function shift(direction: -1 | 1) {
    if (!note) return;
    const dropped = (direction > 0 ? line.at(-1) : note)?.lyrics?.[verse];
    if (dropped && !window.confirm("This drops “" + dropped.text + "” from verse " + verse + ". Continue?")) return;
    edit((s) => shiftLyrics(s, voiceId, note.id, verse, direction));
  }
  return (
    <section>
      <h2>
        Lyrics <small>{blank.length} blank</small>
      </h2>
      <div className="toolLine verses" role="group" aria-label="Verse">
        {verses.map((v) => (
          <button key={v} aria-pressed={v === verse} onClick={() => setVerse(v)}>
            Verse {v}
          </button>
        ))}
        {verses.length < 9 && (
          <button title="Write another verse" onClick={() => setVerse(verses.at(-1)! + 1)}>
            + Verse
          </button>
        )}
      </div>
      <div className="toolLine">
        <input
          aria-label={"Syllable, verse " + verse}
          ref={lyric}
          placeholder="Syllable"
          disabled={index < 0}
          value={syllableText(note?.lyrics?.[verse])}
          onChange={(e) => note && edit((s) => setLyric(s, voiceId, note.id, verse, e.target.value))}
          onPaste={paste}
          onKeyDown={(e) => {
            if (![" ", "Enter", "-"].includes(e.key) || !note) return;
            e.preventDefault();
            const next = line[index + (e.shiftKey ? -1 : 1)];
            if (e.key === "-")
              edit(
                (s) =>
                  setLyric(s, voiceId, note.id, verse, syllableText(note.lyrics?.[verse]).replace(/[-_]+$/, "") + "-"),
                next,
              );
            else if (next) go(next);
            requestAnimationFrame(() => lyric.current?.select());
          }}
        />
        <button disabled={!blank.length} onClick={() => go(blank.find((n) => line.indexOf(n) > index) ?? blank[0])}>
          Next blank
        </button>
      </div>
      <p>Space advances. Paste hy-phen-at-ed text, end a syllable with _ to hold it, or type _ alone on a held note.</p>
      <div className="toolLine">
        <button disabled={index < 0} onClick={() => shift(-1)}>
          ← Earlier
        </button>
        <button disabled={index < 0} onClick={() => shift(1)}>
          Later →
        </button>
        <small>From here</small>
      </div>
      {from && (
        <div className="toolLine">
          <select aria-label="Lyrics source" value={from} onChange={(e) => copyFrom(e.target.value)}>
            {others.map(({ voice }) => (
              <option key={voice.id} value={voice.id}>
                {voice.name}
              </option>
            ))}
          </select>
          <button
            title={"Copy syllables of verse " + verse + " at identical note starts"}
            onClick={() => edit((s) => fillLyrics(s, voiceId, from, verse))}
          >
            Fill blanks
          </button>
        </div>
      )}
    </section>
  );
}
