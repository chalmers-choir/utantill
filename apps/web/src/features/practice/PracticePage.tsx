import { recordingNotice } from "../../shared/recordingNotice";
import { preference } from "../../app/auth";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useSearch, Link } from "@tanstack/react-router";
import { X } from "lucide-react";
import { Score } from "./Score";
import { type Song } from "@utantill/core/music";
import { Title } from "./Title";
import { Feedback } from "./Feedback";
import { Transport } from "./Transport";
import { practice } from "./session";
import { request } from "../library/client";

export const Version = createContext(0);
export function PracticePage() {
  useContext(Version);
  const [focus, setFocus] = useState(false);
  const { song, part, bar } = useSearch({ strict: false }) as {
    song?: string;
    part?: string;
    bar?: number;
  };
  const saved = useMemo(() => song || localStorage[preference("song")], [song]);
  const key = saved && saved !== "ode-to-joy" ? saved : "";
  const [loaded, ready] = useState<string>();
  const [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    fail("");
    async function loadSong() {
      // Old links and saved preferences can still point to the removed demo.
      const id = key || (await request<{ id: string }[]>(""))[0]?.id;
      if (!id) throw new Error("The song library is empty.");
      return request<Song>("/" + encodeURIComponent(id));
    }
    loadSong()
      .then((data) => {
        if (!active) return;
        practice.load(data);
        if (bar && part && bar <= practice.bars) {
          const index = practice.parts.findIndex((p) => p === part);
          if (index >= 0) {
            practice.select(index);
            practice.from = practice.to = bar;
            practice.loop = true;
            practice.seek(practice.first);
          }
        }
        localStorage[preference("song")] = data.id;
        ready(key);
      })
      .catch((err) => {
        if (active) fail(err.message);
      });
    return () => {
      active = false;
    };
  }, [key, part, bar]);
  useEffect(() => {
    const keys = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setFocus(false);
      if (ev.code === "Space" && ev.target === document.body) {
        ev.preventDefault();
        practice.toggle();
      }
    };
    window.addEventListener("keydown", keys);
    return () => {
      window.removeEventListener("keydown", keys);
      practice.finish();
      practice.disconnect();
      practice.reset();
    };
  }, []);
  if (error)
    return (
      <main className="wrap catalog">
        <p className="problem">{error}</p>
        <Link to="/library">Choose another song</Link>
      </main>
    );
  if (loaded !== key) return <main className="wrap catalog">Loading score…</main>;
  return (
    <main className={"wrap " + (focus ? "focus" : "")}>
      {!focus && <Title />}
      <section className="player">
        <Feedback focus={focus} toggle={() => setFocus(!focus)} />
        {practice.armed && (
          <p className="recordingNotice" id="recording-notice">{recordingNotice}</p>
        )}
        {practice.error && (
          <div className="error" role="alert">
            {practice.error}
            <button aria-label="Dismiss" onClick={() => (practice.error = "")}>
              <X />
            </button>
          </div>
        )}
        <Score engine={practice} />
        <Transport />
      </section>
    </main>
  );
}
