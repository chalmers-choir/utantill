import { createContext, useContext, useEffect, useState } from "react";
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
  const key = song || localStorage.utantillSong || "ode-to-joy";
  const [loaded, ready] = useState("");
  const [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    fail("");
    request<Song>("/" + encodeURIComponent(key))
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
        localStorage.utantillSong = data.id;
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
