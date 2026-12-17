import { blankScore } from "@utantill/core/score";
import type { ImportOverrides, ImportResult } from "@utantill/core/api";
import { Checks, Decisions } from "./Checks";
import { useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Editor } from "./EditSong";
import { Download, FileArchive, Pencil, Upload } from "lucide-react";
import { Button } from "../../shared/ui/button";
import { rememberScore } from "../../app/queries";
import { Back, SongInfo } from "./SongInfo";
import { importSong } from "./client";
import type { Base } from "./draftStore";

export function ImportSong() {
  const [file, pick] = useState<File>();
  const [result, setResult] = useState<ImportResult>();
  const [overrides, setOverrides] = useState<ImportOverrides>({});
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [ack, confirm] = useState(false);
  const [bars, setBars] = useState(16);
  const [meter, setMeter] = useState("4/4");
  const [voicing, setVoicing] = useState<"SATB" | "TTBB">("SATB");
  const [editing, edit] = useState<Base>();
  const navigate = useNavigate();
  // Only the latest preview request may update the page.
  const latest = useRef(0);

  async function preview(f: File, next: ImportOverrides) {
    const request = ++latest.current;
    wait(true);
    fail("");
    try {
      const data = await importSong(f, "preview", next);
      if (request === latest.current) setResult(data);
    } catch (err) {
      if (request === latest.current) fail((err as Error).message);
    } finally {
      if (request === latest.current) wait(false);
    }
  }
  function upload(f: File) {
    if (busy) return;
    pick(f);
    setResult(undefined);
    setOverrides({});
    confirm(false);
    fail("");
    if (!/\.(zip|musicxml|mxl|xml)$/i.test(f.name) || f.size > 64 * 1024 * 1024) {
      fail("Choose MusicXML, MXL or ZIP up to 64 MB.");
      return;
    }
    void preview(f, {});
  }
  function override(key: string, value: string | undefined) {
    const next = { ...overrides };
    if (value === undefined) delete next[key];
    else next[key] = value;
    setOverrides(next);
    if (file) void preview(file, next);
  }
  async function add() {
    if (!file || busy) return;
    wait(true);
    fail("");
    try {
      const saved = await importSong(file, "save", overrides);
      rememberScore(saved);
      await navigate({ to: "/library/$id", params: { id: saved.id } });
    } catch (err) {
      fail((err as Error).message);
      wait(false);
    }
  }
  const blocked = result?.assets.some((a) => a.status === "mismatch");
  const uncertain = result?.assets.some((a) => ["partial", "unchecked"].includes(a.status));
  if (editing) return <Editor initial={editing} file={file} overrides={file ? overrides : undefined} />;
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
            edit({ id: "", revision: 0, assets: [], score: blankScore(bars, { beats, unit: unit as 4 }, voicing) });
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
            if (f) upload(f);
          }}
        >
          <input
            type="file"
            aria-label="Choose score"
            accept=".zip,.musicxml,.mxl,.xml"
            disabled={busy}
            onChange={(ev) => {
              const f = ev.target.files?.[0];
              if (f) upload(f);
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
        {result && (
          <>
            <SongInfo score={result.score} />
            <Decisions decisions={result.decisions} score={result.score} overrides={overrides} change={override} disabled={busy} />
            <Checks assets={result.assets} />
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
            <div className="actions">
              <Button
                variant="outline"
                disabled={busy || blocked || (!!uncertain && !ack)}
                onClick={() => edit({ id: "", revision: 0, ...result })}
              >
                <Pencil />
                Edit draft
              </Button>
              <Button disabled={busy || blocked || (!!uncertain && !ack)} onClick={add}>
                <Upload />
                Add to library
              </Button>
            </div>
          </>
        )}
      </section>
      <section className="instructions">
        <h2>Preparing your score</h2>
        <p>
          Export one .musicxml, .xml or .mxl with 1–16 vocal lines. Repeats, endings, D.C., D.S., coda and fine,
          key and meter changes, numbered verses and divisi are kept as written. Check the decisions listed in the
          preview and change any that read the score differently from what you sing.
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
