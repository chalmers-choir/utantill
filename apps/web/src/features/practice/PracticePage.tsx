import { readSetting, writeSetting } from "../../app/storage";
import { recordingNotice } from "../../shared/recordingNotice";
import { preference } from "../../app/auth";
import { createContext, useContext, useEffect, useMemo, useState, useLayoutEffect } from "react";
import { useNavigate, useSearch, Link } from "@tanstack/react-router";
import { X } from "lucide-react";
import { Score } from "./Score";
import { useQuery } from "@tanstack/react-query";
import { library, score } from "../../app/queries";
import { Loading } from "../../shared/ui/Loading";
import { Title } from "./Title";
import { Feedback } from "./Feedback";
import { Transport } from "./Transport";
import { rememberPractice } from "./history";
import { practice } from "./session";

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
  const key = useMemo<string>(() => song || readSetting(preference("song")) || "", [song]);
  const list = useQuery({ ...library, enabled: !song || key === "ode-to-joy" });
  const id =
    (!song || key === "ode-to-joy") && list.data
      ? (list.data.find((item) => item.id === key)?.id ?? list.data[0]?.id)
      : key;
  const result = useQuery({ ...score(id ?? ""), enabled: !!id });
  const [loaded, ready] = useState<typeof result.data>();
  const isReady = !!loaded && loaded.id === id;
  const error =
    !isReady &&
    (result.error?.message ||
      (!id && (list.error?.message || (list.data && "The song library is empty."))));
  useLayoutEffect(() => {
    const data = result.data;
    if (!data || (isReady && (practice.running || practice.armed || practice.seconds))) return;
    practice.load(data);
    writeSetting(preference("song"), data.id);
    ready(data);
  }, [result.data, isReady]);

  useEffect(() => {
    if (!isReady) return;
    const index = practice.parts.findIndex((name) => name === part);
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

  const playing = isReady && practice.running && !practice.count;
  useEffect(() => {
    if (playing) rememberPractice(practice.song.id, practice.song.title, practice.parts[practice.part]);
  }, [playing, loaded, practice.part]);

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
    const warn = (event: BeforeUnloadEvent) => {
      if (!practice.armed) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    const keys = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setFocus(false);
      if (ev.code === "Space" && ev.target === document.body) {
        ev.preventDefault();
        practice.toggle();
      }
    };
    window.addEventListener("keydown", keys);
    return () => {
      window.removeEventListener("beforeunload", warn);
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
  if (!isReady) return <Loading>Loading score…</Loading>;
  return (
    <main className={"wrap " + (focus ? "focus" : "")}>
      {!focus && <Title selectPart={selectPart} />}
      <section className="player">
        <Feedback focus={focus} toggle={() => setFocus(!focus)} />
        {practice.armed && (
          <p className="recordingNotice" id="recording-notice">
            {recordingNotice}
          </p>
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
