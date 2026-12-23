import {
  addVoice,
  duplicateVoice,
  extractDivisi,
  findVoice,
  removeVoice,
  renameVoice,
  setClef,
  setRole,
  MAX_VOCAL_LINES,
  type Clef,
  type Score,
} from "@utantill/core/score";
import { Plus } from "lucide-react";

export function Voices({
  score,
  voice: voiceId,
  edit,
}: {
  score: Score;
  voice: string;
  // Applies a change; `voice` selects another line afterwards.
  edit: (change: (score: Score) => Score, voice?: string) => void;
}) {
  const { part, voice } = findVoice(score, voiceId);
  const lines = score.parts.filter((p) => p.role === "voice").flatMap((p) => p.voices).length;
  const full = lines >= MAX_VOCAL_LINES && part.role === "voice";
  const chords = voice.notes.some((n) => n.pitches.length > 1);
  const divisi = part.voices[0] !== voice;
  function create(make: (score: Score) => { score: Score; id: string }) {
    const made = make(score);
    edit(() => made.score, made.id);
  }
  return (
    <section>
      <h2>
        Voice lines{" "}
        <small>
          {lines} / {MAX_VOCAL_LINES}
        </small>
      </h2>
      <div className="toolLine">
        <input
          aria-label="Voice name"
          maxLength={48}
          value={voice.name}
          onChange={(e) => edit((s) => renameVoice(s, voiceId, e.target.value))}
        />
        <select
          aria-label="Clef"
          value={part.clef}
          onChange={(e) => edit((s) => setClef(s, part.id, e.target.value as Clef))}
        >
          <option value="treble">Treble</option>
          <option value="treble8">Tenor 8vb</option>
          <option value="bass">Bass</option>
        </select>
      </div>
      <div className="toolLine">
        <select
          aria-label="Part role"
          value={part.role}
          title="Accompaniment parts play along but are not sung, practised or scored."
          onChange={(e) => edit((s) => setRole(s, part.id, e.target.value === "voice" ? "voice" : "accompaniment"))}
        >
          <option value="voice">Sung part</option>
          <option value="accompaniment">Accompaniment</option>
        </select>
        {divisi && <small>Divisi of {part.name}</small>}
      </div>
      <div className="toolLine">
        <button
          disabled={full}
          title="Copy this line to a new part"
          onClick={() => create((s) => duplicateVoice(s, voiceId))}
        >
          <Plus />
          Duplicate
        </button>
        <button
          disabled={full}
          title="Add an empty divisi line to this part"
          onClick={() => create((s) => addVoice(s, part.id))}
        >
          <Plus />
          Divisi
        </button>
        {chords && (
          <button
            disabled={full}
            title="Move the second note of each chord to its own divisi line"
            onClick={() => create((s) => extractDivisi(s, voiceId))}
          >
            Extract divisi
          </button>
        )}
        {(score.parts.length > 1 || part.voices.length > 1) && (
          <button
            onClick={() => {
              if (!window.confirm("Remove " + voice.name + " and its notes?")) return;
              const siblings = score.parts.flatMap((p) => p.voices);
              const next = siblings[siblings.indexOf(voice) - 1] ?? siblings[siblings.indexOf(voice) + 1];
              edit((s) => removeVoice(s, voiceId), next.id);
            }}
          >
            Remove
          </button>
        )}
      </div>
    </section>
  );
}
