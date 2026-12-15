import { recordingNotice } from "../../shared/recordingNotice";
import { preference } from "../../app/auth";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearch, Link } from "@tanstack/react-router";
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
  const navigate = useNavigate();
  const key = useMemo(() => song || localStorage[preference("song")], [song]);
  const [loaded, ready] = useState<{ key?: string; id: string }>();
  const [error, fail] = useState("");
  const isReady = loaded && (loaded.key === key || loaded.id === key);
  useEffect(() => {
    fail("");
    if (isReady) return;
    let active = true;
    async function loadSong() {
      // Old links and saved preferences can still point to the removed demo.
      let id = key;
      if (!id || id === "ode-to-joy") {
        const songs = await request<{ id: string }[]>("");
        id = songs.find(s => s.id === key)?.id ?? songs[0]?.id;
      }
      if (!id) throw new Error("The song library is empty.");
      try{
        return await request<Song>("/" + encodeURIComponent(id));
      } catch(err) {
        if(song || !key) throw err;
        const songs=await request<{id:string}[]>("");
        if(!songs.length || songs.some(s=>s.id===id))throw err;
        return request<Song>("/"+encodeURIComponent(songs[0].id));
      }
    }
    loadSong()
      .then((data) => {
        if (!active) return;
        practice.load(data);
        localStorage[preference("song")] = data.id;
        ready({ key, id: data.id });
      })
      .catch((err) => {
        if (active) fail(err.message);
      });
    return () => {
      active = false;
    };
  }, [key, isReady]);

  useEffect(() => {
    if (!isReady) return;
    const index = practice.parts.findIndex(name => name === part);
    if (index >= 0) practice.select(index);
    const selected = practice.parts[practice.part];
    if (song !== loaded.id || part !== selected) {
      void navigate({
        to: "/",
        search: { song: loaded.id, part: selected, bar },
        replace: true,
        resetScroll: false,
      });
    }
  }, [isReady, loaded, song, part, bar, navigate]);

  // Changing voices should neither fetch the song again nor restart a bar loop.
  useEffect(() => {
    if (!isReady || !bar || bar > practice.bars) return;
    practice.from = practice.to = bar;
    practice.loop = true;
    practice.seek(practice.first);
  }, [isReady, loaded, bar]);

  function selectPart(index: number) {
    practice.select(index);
    void navigate({
      to: "/",
      search: { song: practice.song.id, part: practice.parts[index], bar },
      replace: true,
      resetScroll: false,
    });
  }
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
  if (!isReady) return <main className="wrap catalog">Loading score…</main>;
  return (
    <main className={"wrap " + (focus ? "focus" : "")}>
      {!focus && <Title selectPart={selectPart} />}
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
        <Score engine={practice} selectPart={selectPart} />
        <Transport />
      </section>
    </main>
  );
}
