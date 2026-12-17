import { lazy, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { Button } from "../../shared/ui/button";
import { Loading } from "../../shared/ui/Loading";
import { Back } from "./SongInfo";
import { changeDraft, listDrafts, readDraft } from "./draftStore";

const Editor = lazy(async () => ({ default: (await import("./EditSong")).Editor }));

export function Drafts() {
  const { data, refetch, isError } = useQuery({
    queryKey: ["drafts"],
    queryFn: listDrafts,
    staleTime: 0,
    gcTime: 0,
  });
  const [error, fail] = useState("");
  if (isError)
    return <p role="status">Local drafts are unavailable. Check your browser’s storage settings.</p>;
  if (!data?.length) return null;
  return (
    <section className="paper draftList" aria-label="Local drafts">
      <h2>Drafts on this device</h2>
      {error && <p role="alert">{error}</p>}
      {data.map(({ id, version, title, revision, updated }) => (
        <div key={id} className="catalogRow">
          <div className="songInfo">
            <b>{title}</b>
            <p>
              {revision ? "Based on v" + revision : "New score"} · {new Date(updated).toLocaleString()}
            </p>
          </div>
          <div className="actions">
            <Button variant="outline" asChild>
              <Link to="/library/drafts/$draftId" params={{ draftId: id }}>
                Resume
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={"Discard draft of " + title}
              onClick={async () => {
                if (!window.confirm("Delete the local draft of “" + title + "”? This cannot be undone."))
                  return;
                fail("");
                try {
                  await changeDraft(id, version);
                } catch {
                  fail("Could not delete the draft. Check for changes in another tab.");
                }
                void refetch();
              }}
            >
              <Trash2 />
            </Button>
          </div>
        </div>
      ))}
    </section>
  );
}

export function ResumeDraft() {
  const { draftId } = useParams({ strict: false });
  const { data, isPending } = useQuery({
    queryKey: ["draft", draftId],
    queryFn: async () => (await readDraft(draftId!)) ?? null,
    staleTime: Infinity,
    gcTime: 0,
  });
  if (isPending) return <Loading>Opening draft…</Loading>;
  if (!data)
    return (
      <main className="wrap catalog">
        <Back />
        This draft is unavailable on this device.
      </main>
    );
  return <Editor key={draftId} initial={data.base} file={data.file} overrides={data.overrides} recovered={data} />;
}
