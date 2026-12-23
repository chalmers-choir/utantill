import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { SongRecord } from "@utantill/core/api";
import { meiId, toMei, type Score } from "@utantill/core/score";
import { Button } from "../../shared/ui/button";
import { Loading } from "../../shared/ui/Loading";
import { request } from "../library/client";
import { loadToolkit } from "./verovio";
import "./sheet.css";

// Verovio units per CSS pixel at this zoom.
const scale = 40;

// Engraved pages of a written score. `voice` highlights one voice by id.
export function SheetView({ score, voice }: { score: Score; voice?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [pages, setPages] = useState<string[]>();
  const [page, setPage] = useState(0);
  const [error, setError] = useState<string>();
  const mei = useMemo(() => toMei(score), [score]);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width / 40) * 40));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!width) return;
    let live = true;
    loadToolkit()
      .then((tk) => {
        tk.setOptions({
          scale,
          pageWidth: (width * 100) / scale,
          pageHeight: (Math.max(480, window.innerHeight - 160) * 100) / scale,
          adjustPageHeight: true,
          breaks: "auto",
          footer: "none",
          svgViewBox: true,
        });
        if (!tk.loadData(mei)) throw new Error("Verovio could not read this score.");
        const rendered = Array.from({ length: tk.getPageCount() }, (_, i) => tk.renderToSVG(i + 1));
        if (live) {
          setPages(rendered);
          setPage((p) => Math.min(p, rendered.length - 1));
          setError(undefined);
        }
      })
      .catch((err: unknown) => live && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      live = false;
    };
  }, [mei, width]);

  // Layers carry ids l-<voice>-<measure>; colour the chosen voice's.
  const highlight = voice
    ? `.sheetPage g.layer[id^="${CSS.escape(meiId("l", voice) + "-")}"] { fill: var(--sheet-accent); stroke: var(--sheet-accent); }`
    : "";
  const count = pages?.length ?? 0;
  return (
    <div className="sheet" ref={box}>
      {highlight && <style>{highlight}</style>}
      {error ? (
        <p role="alert">{error}</p>
      ) : !pages ? (
        <Loading>Engraving score…</Loading>
      ) : (
        <>
          <div className="sheetPage" dangerouslySetInnerHTML={{ __html: pages[page] ?? "" }} />
          {count > 1 && (
            <nav className="sheetPager" aria-label="Pages">
              <Button
                variant="outline"
                size="icon"
                aria-label="Previous page"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft size={18} />
              </Button>
              <span>
                Page {page + 1} of {count}
              </span>
              <Button
                variant="outline"
                size="icon"
                aria-label="Next page"
                disabled={page === count - 1}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight size={18} />
              </Button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

// Route /songs/$id/sheet: the engraved score with an optional voice highlight.
export function SheetPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const { data, error } = useQuery({
    queryKey: ["songRecord", id],
    queryFn: ({ signal }) => request<SongRecord>("/" + encodeURIComponent(id), { signal }),
  });
  const [voice, setVoice] = useState("");
  if (!data)
    return error ? (
      <main className="wrap catalog">
        <p role="alert">{error.message}</p>
      </main>
    ) : (
      <Loading>Loading song…</Loading>
    );
  const voices = data.score.parts.filter((p) => p.role === "voice").flatMap((p) => p.voices);
  return (
    <main className="wrap catalog sheetScreen">
      <div className="heading">
        <Link to="/library" className="back">
          <ChevronLeft size={16} /> Library
        </Link>
        <h1>{data.score.title}</h1>
        <label className="sheetVoice">
          Highlight
          <select value={voice} onChange={(e) => setVoice(e.target.value)}>
            <option value="">No voice</option>
            {voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <SheetView score={data.score} voice={voice || undefined} />
    </main>
  );
}
