import { useState } from "react";
import { Check, MessageSquare, Pencil, RotateCcw, Trash2, X } from "lucide-react";
import type { Comment, CommentAnchor } from "@utantill/core/api";
import { singer } from "../../app/auth";
import { Button } from "../../shared/ui/button";
import { sameAnchor, useComments } from "./useComments";
import "./comments.css";

export type CommentTarget = { label: string; anchor: CommentAnchor };

// Comments on the given targets (most specific first), a composer, and every
// other comment on the song. `describe` labels anchors outside the targets and
// `onOpen` jumps to one.
export function CommentsPanel({
  songId,
  targets,
  describe,
  onOpen,
  onClose,
  initial,
}: {
  songId: string;
  targets: CommentTarget[];
  describe?: (anchor: CommentAnchor) => string;
  onOpen?: (anchor: CommentAnchor) => void;
  onClose?: () => void;
  // Index of the target the composer starts on.
  initial?: number;
}) {
  const state = useComments(songId);
  const [showResolved, setShowResolved] = useState(false);
  const [target, setTarget] = useState<number>();
  const [draft, setDraft] = useState("");
  const chosen = targets[Math.min(target ?? initial ?? 0, targets.length - 1)];
  const visible = state.comments.filter((c) => showResolved || !c.resolved);
  const shown = new Set<number>();
  const groups = targets.map((t) => {
    const list = visible.filter((c) => sameAnchor(c.anchor, t.anchor));
    list.forEach((c) => shown.add(c.id));
    return { ...t, list };
  });
  const others = visible.filter((c) => !shown.has(c.id));
  const resolved = state.comments.filter((c) => c.resolved).length;

  async function submit() {
    if (!chosen || !draft.trim()) return;
    await state.add.mutateAsync({ anchor: chosen.anchor, body: draft.trim() }).then(
      () => setDraft(""),
      () => {},
    );
  }
  return (
    <aside className="commentsPanel" aria-label="Comments">
      <div className="row commentsHead">
        <strong>
          <MessageSquare size={16} /> Comments
        </strong>
        {onClose && (
          <button aria-label="Close comments" onClick={onClose}>
            <X size={17} />
          </button>
        )}
      </div>
      {!singer ? (
        <p className="commentsNote">Sign in to read and add comments.</p>
      ) : (
        <>
          {state.error && (
            <p className="problem" role="alert">
              {state.error.message}
            </p>
          )}
          <div className="commentsBody">
            {groups.map((g) => (
              <section key={g.label}>
                <h3>{g.label}</h3>
                {g.list.length ? (
                  g.list.map((c) => <CommentItem key={c.id} comment={c} state={state} />)
                ) : (
                  <p className="commentsNote">{state.loading ? "Loading…" : "No comments."}</p>
                )}
              </section>
            ))}
            {others.length > 0 && (
              <details className="otherComments">
                <summary>Other comments ({others.length})</summary>
                {others.map((c) => (
                  <div key={c.id}>
                    {describe && (
                      <button className="commentAnchor" disabled={!onOpen} onClick={() => onOpen?.(c.anchor)}>
                        {describe(c.anchor)}
                      </button>
                    )}
                    <CommentItem comment={c} state={state} />
                  </div>
                ))}
              </details>
            )}
            {resolved > 0 && (
              <label className="commentsNote">
                <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} />{" "}
                Show {resolved} resolved
              </label>
            )}
          </div>
          {chosen && (
            <form
              className="commentForm"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <select
                aria-label="Comment on"
                value={targets.indexOf(chosen)}
                onChange={(e) => setTarget(+e.target.value)}
              >
                {targets.map((t, i) => (
                  <option key={t.label} value={i}>
                    {t.label}
                  </option>
                ))}
              </select>
              <textarea
                aria-label="Comment"
                placeholder="Add a comment"
                rows={2}
                maxLength={4000}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit();
                }}
              />
              <Button disabled={!draft.trim() || state.add.isPending}>
                {state.add.isPending ? "Posting…" : "Comment"}
              </Button>
            </form>
          )}
        </>
      )}
    </aside>
  );
}

function CommentItem({ comment: c, state }: { comment: Comment; state: ReturnType<typeof useComments> }) {
  const [editing, setEditing] = useState<string>();
  const busy = state.update.isPending || state.remove.isPending;
  return (
    <article className={"comment" + (c.resolved ? " resolved" : "")}>
      <div className="row">
        <b>{c.author.name}</b>
        <time dateTime={c.createdAt}>{new Date(c.createdAt).toLocaleDateString()}</time>
      </div>
      {editing === undefined ? (
        <p>{c.body}</p>
      ) : (
        <textarea aria-label="Edit comment" rows={2} value={editing} onChange={(e) => setEditing(e.target.value)} />
      )}
      {c.mine && (
        <div className="commentActions">
          {editing === undefined ? (
            <>
              <button
                disabled={busy}
                onClick={() => state.update.mutate({ id: c.id, resolved: !c.resolved })}
                title={c.resolved ? "Reopen" : "Resolve"}
              >
                {c.resolved ? <RotateCcw size={14} /> : <Check size={14} />}
                {c.resolved ? "Reopen" : "Resolve"}
              </button>
              {c.author.id === singer && (
                <button disabled={busy} onClick={() => setEditing(c.body)} title="Edit">
                  <Pencil size={14} /> Edit
                </button>
              )}
              <button
                disabled={busy}
                title="Delete"
                onClick={() => {
                  if (window.confirm("Delete this comment?")) state.remove.mutate(c.id);
                }}
              >
                <Trash2 size={14} /> Delete
              </button>
            </>
          ) : (
            <>
              <button
                disabled={busy || !editing.trim()}
                onClick={() =>
                  state.update.mutate({ id: c.id, body: editing.trim() }, { onSuccess: () => setEditing(undefined) })
                }
              >
                <Check size={14} /> Save
              </button>
              <button onClick={() => setEditing(undefined)}>Cancel</button>
            </>
          )}
        </div>
      )}
    </article>
  );
}
