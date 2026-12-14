import { Checks } from "./Checks";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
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
  const navigate = useNavigate();
  async function upload(f: File, mode: "preview" | "save") {
    if (busy) return;
    if (mode === "preview") {
      pick(f);
      setSong(undefined);
      confirm(false);
    }
    fail("");
    if (!f.name.toLowerCase().endsWith(".zip") || f.size > 64 * 1024 * 1024) {
      fail("Choose a ZIP file up to 64 MB.");
      return;
    }
    const body = new FormData();
    body.append("file", f);
    body.append("mode", mode);
    wait(true);
    try {
      const data = await request<Song>("/import", { method: "POST", body });
      if (mode === "save") await navigate({ to: "/library/$id", params: { id: data.id } });
      else setSong(data);
    } catch (err) {
      fail((err as Error).message);
    } finally {
      wait(false);
    }
  }
  const blocked = song?.assets.some((a) => a.status === "mismatch");
  const uncertain = song?.assets.some((a) => ["partial", "unchecked"].includes(a.status));
  return (
    <main className="wrap catalog importing">
      <Back />
      <h1>Import song</h1>
      <section className="paper">
        <label
          className="drop"
          onDragOver={(ev) => ev.preventDefault()}
          onDrop={(ev) => {
            ev.preventDefault();
            const f = ev.dataTransfer.files[0];
            if (f) void upload(f, "preview");
          }}
        >
          <input
            type="file"
            aria-label="Choose ZIP"
            accept=".zip,application/zip"
            disabled={busy}
            onChange={(ev) => {
              const f = ev.target.files?.[0];
              if (f) void upload(f, "preview");
              ev.target.value = "";
            }}
          />
          <FileArchive size={34} />
          <strong>
            {busy ? "Processing…" : (file?.name ?? "Drop a ZIP here or choose a file")}
          </strong>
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
              <p className="problem">
                Replace or remove mismatched files and choose the ZIP again.
              </p>
            ) : (
              uncertain && (
                <label className="ack">
                  <input
                    type="checkbox"
                    checked={ack}
                    onChange={(ev) => confirm(ev.target.checked)}
                  />
                  I’ve reviewed the files that couldn’t be fully matched.
                </label>
              )
            )}
            <Button
              disabled={busy || blocked || (!!uncertain && !ack)}
              onClick={() => file && upload(file, "save")}
            >
              <Upload />
              Import to library
            </Button>
          </>
        )}
      </section>
      <section className="instructions">
        <h2>Preparing your score</h2>
        <p>
          Export one .musicxml, .xml or .mxl with four SATB or TTBB vocal lines. Use a fixed tempo.
          Meter changes and brief splits on the same staff are supported. Simple repeats and first and second endings are expanded.
        </p>
        <p>
          Everything else is optional. MIDI is checked against pitches and timing. Audio is checked
          for length and PDFs for title metadata. The original ZIP is kept for download. Practice
          uses the score’s synthesized voices.
        </p>
        <a href="/example-choir.zip" download>
          <Download size={16} />
          Download example ZIP
        </a>
      </section>
    </main>
  );
}
