import { useEffect, useRef, useState } from "react";
import { cache } from "../../app/queries";
import { changeDraft, type Draft, type Recovery } from "./draftStore";

export function useDraft(draft: Draft, dirty: boolean, recovered?: Recovery) {
  const [id] = useState(() => recovered?.summary.id ?? crypto.randomUUID());
  const version = useRef(recovered?.summary.version);
  const queue = useRef(Promise.resolve());
  const [status, setStatus] = useState<"saving" | "saved" | "failed" | "idle">(recovered ? "saved" : "idle");
  const lastScore = useRef(recovered?.score);
  const timer = useRef<number | undefined>(undefined);

  function update(value?: Draft) {
    window.clearTimeout(timer.current);
    const task = queue.current.then(async () => {
      if (value || version.current) {
        version.current = await changeDraft(id, version.current, value);
        void cache.invalidateQueries({ queryKey: ["drafts"] });
      }
    });
    queue.current = task.catch(() => {});
    return task;
  }

  useEffect(() => {
    if (dirty && draft.score === lastScore.current && recovered?.score === draft.score) return;
    lastScore.current = draft.score;
    let active = true;
    const save = () => {
      update(dirty ? draft : undefined).then(
        () => {
          if (active) setStatus(dirty ? "saved" : "idle");
        },
        () => {
          if (active) setStatus("failed");
        },
      );
    };
    if (dirty) {
      setStatus("saving");
      timer.current = window.setTimeout(save, 450);
    } else save();
    return () => {
      active = false;
      window.clearTimeout(timer.current);
    };
    // Cursor movement alone should not rewrite an entire score.
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- predates the linter
  }, [draft.score, dirty]);

  return { status, clear: () => update() };
}
