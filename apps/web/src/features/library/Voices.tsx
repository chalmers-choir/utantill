import { type Song, type VoiceNote, voiceNames } from "@utantill/core/music";
import { alignLyrics, clefFor } from "@utantill/core/edit";
import { Plus } from "lucide-react";

export function Voices({
  song,
  part,
  beat,
  edit,
}: {
  song: Song;
  part: number;
  beat: number;
  edit: (patch: Partial<Song>, beat?: number, part?: number) => void;
}) {
  const names = voiceNames(song);
  const track = song.tracks[part];
  const canSplit = track.some((n) => n.extra?.length) || song.backing?.some((b) => b.channel === part);
  function addVoice(notes: VoiceNote[], changes: Partial<Song> = {}) {
    const voices = [...names];
    let number = 2;
    const stem = names[part].slice(0, 38);
    while (voices.includes(stem + " " + number)) number++;
    voices.push(stem + " " + number);
    const clefs = voices.map((_, i) => clefFor(song, i === names.length ? part : i));
    edit(
      { ...changes, voices, clefs, tracks: [...(changes.tracks ?? song.tracks), notes] },
      notes[0]?.start ?? beat,
      names.length,
    );
  }
  function separate() {
    const line = song.backing?.find((b) => b.channel === part);
    if (line)
      return addVoice(alignLyrics(line.notes, track), { backing: song.backing?.filter((b) => b !== line) });
    const notes: VoiceNote[] = [];
    const original = track.map((n) => {
      if (!n.extra?.length) return n;
      const [pitch, ...extra] = n.extra;
      notes.push({ ...n, ...pitch, extra: undefined, cents: 0 });
      return { ...n, extra };
    });
    addVoice(notes, { tracks: song.tracks.map((t, i) => (i === part ? original : t)) });
  }
  return (
    <section>
      <h2>
        Voice lines <small>{names.length} / 16</small>
      </h2>
      <div className="toolLine">
        <input
          aria-label="Voice name"
          maxLength={48}
          value={names[part]}
          onChange={(e) => edit({ voices: names.map((n, i) => (part === i ? e.target.value : n)) })}
        />
        <select
          aria-label="Clef"
          value={clefFor(song, part)}
          onChange={(e) =>
            edit({ clefs: names.map((_, i) => (i === part ? +e.target.value : clefFor(song, i))) })
          }
        >
          <option value="0">Treble</option>
          <option value="1">Treble II</option>
          <option value="2">Tenor 8vb</option>
          <option value="3">Bass</option>
        </select>
      </div>
      <div className="toolLine">
        <button
          disabled={names.length >= 16}
          onClick={() => addVoice(track.map((n) => ({ ...n, extra: undefined })))}
        >
          <Plus />
          Duplicate
        </button>
        {canSplit && (
          <button disabled={names.length >= 16} onClick={separate}>
            Extract divisi
          </button>
        )}
        {names.length > 1 && (
          <button
            onClick={() => {
              if (!window.confirm("Remove " + names[part] + " and its notes?")) return;
              edit(
                {
                  voices: names.filter((_, i) => i !== part),
                  clefs: names.map((_, i) => clefFor(song, i)).filter((_, i) => i !== part),
                  tracks: song.tracks.filter((_, i) => i !== part),
                  backing: song.backing
                    ?.filter((b) => b.channel !== part)
                    .map((b) => ({ ...b, channel: b.channel > part ? b.channel - 1 : b.channel })),
                },
                beat,
                Math.max(0, part - 1),
              );
            }}
          >
            Remove
          </button>
        )}
      </div>
    </section>
  );
}
