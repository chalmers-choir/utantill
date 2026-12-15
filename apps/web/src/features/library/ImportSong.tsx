import { blankScore } from "@utantill/core/edit";
import { Checks } from "./Checks";
import { useState } from "react";
import { Editor } from "./EditSong";
import { Download, FileArchive, Upload } from "lucide-react";
import { Button } from "../../shared/ui/button";
import { type Song } from "@utantill/core/music";
import { Back, SongInfo } from "./SongInfo";
import { request } from "./client";

export function ImportSong() {
  const [file, pick] = useState<File>();
  const [song, setSong] = useState<Song>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [ack, confirm] = useState(false);
  const [bars, setBars] = useState(16);
  const [meter, setMeter] = useState("4/4");
  const [voicing, setVoicing] = useState<"SATB" | "TTBB">("SATB");
  const [editing, edit] = useState(false);
  async function upload(f: File) {
    if (busy) return;

    pick(f);
    setSong(undefined);
    confirm(false);
    fail("");
    if (!/\.(zip|musicxml|mxl|xml)$/i.test(f.name) || f.size > 64 * 1024 * 1024) {
      fail("Choose MusicXML, MXL or ZIP up to 64 MB.");
      return;
    }
    const body = new FormData();
    body.append("file", f);
    body.append("mode", "preview");
    wait(true);
    try {
      const data = await request<Song>("/import", { method: "POST", body });
      setSong(data);
    } catch (err) {
      fail((err as Error).message);
    } finally {
      wait(false);
    }
  }
  const blocked = song?.assets.some((a) => a.status === "mismatch");
  const uncertain = song?.assets.some((a) => ["partial", "unchecked"].includes(a.status));
  if (editing && song) return <Editor initial={song} file={file} />;
  return (
    <main className="wrap catalog importing">
      <Back />
      <h1>Add a score</h1>
      <section className="paper blankScore">
        <h2>Blank score</h2>
        <label>
          Voicing
          <select value={voicing} onChange={(e) => setVoicing(e.target.value === "TTBB" ? "TTBB" : "SATB")}>
            <option>SATB</option>
            <option>TTBB</option>
          </select>
        </label>
        <label>
          Meter
          <select value={meter} onChange={(e) => setMeter(e.target.value)}>
            {["2/2", "3/2", "2/4", "3/4", "4/4", "5/4", "6/4", "3/8", "5/8", "6/8", "7/8", "9/8", "12/8"].map(
              (m) => (
                <option key={m}>{m}</option>
              ),
            )}
          </select>
        </label>
        <label>
          Bars
          <input
            type="number"
            min={1}
            max={1000}
            value={bars || ""}
            onChange={(e) => setBars(+e.target.value)}
          />
        </label>
        <Button
          variant="outline"
          disabled={busy || !Number.isInteger(bars) || bars < 1 || bars > 1000}
          onClick={() => {
            const [beats, unit] = meter.split("/").map(Number);
            pick(undefined);
            setSong(blankScore(bars, [beats, unit], voicing));
            edit(true);
          }}
        >
          Start writing
        </Button>
      </section>
      <section className="paper">
        <label
          className="drop"
          onDragOver={(ev) => ev.preventDefault()}
          onDrop={(ev) => {
            ev.preventDefault();
            const f = ev.dataTransfer.files[0];
            if (f) void upload(f);
          }}
        >
          <input
            type="file"
            aria-label="Choose score"
            accept=".zip,.musicxml,.mxl,.xml"
            disabled={busy}
            onChange={(ev) => {
              const f = ev.target.files?.[0];
              if (f) void upload(f);
              ev.target.value = "";
            }}
          />
          <FileArchive size={34} />
          <strong>{busy ? "Processing…" : (file?.name ?? "Drop MusicXML, MXL or ZIP here")}</strong>
          <span>One MusicXML score · 64 MB maximum</span>
        </label>
        {error && (
          <p className="problem" role="alert">
            {error}
          </p>
        )}
        {song && (
          <>
            <SongInfo song={song} />
            <Checks song={song} />
            {blocked ? (
              <p className="problem">Replace or remove mismatched files and choose the ZIP again.</p>
            ) : (
              uncertain && (
                <label className="ack">
                  <input type="checkbox" checked={ack} onChange={(ev) => confirm(ev.target.checked)} />
                  I’ve reviewed the files that couldn’t be fully matched.
                </label>
              )
            )}
            <Button disabled={busy || blocked || (!!uncertain && !ack)} onClick={() => edit(true)}>
              <Upload />
              Edit draft
            </Button>
          </>
        )}
      </section>
      <section className="instructions">
        <h2>Preparing your score</h2>
        <p>
          Export one .musicxml, .xml or .mxl with 1–16 vocal lines. Numeric tempo marks are imported. Meter
          changes and brief splits on the same staff are supported. Simple repeats and first and second
          endings are expanded.
        </p>
        <p>
          Everything else is optional. MIDI is checked against pitches and timing. Audio is checked for length
          and PDFs for title metadata. The source is archived as a ZIP. The edited score is saved
          independently. Practice uses the score’s synthesized voices.
        </p>
        <a href="/example-choir.zip" download>
          <Download size={16} />
          Download example ZIP
        </a>
      </section>
    </main>
  );
}
