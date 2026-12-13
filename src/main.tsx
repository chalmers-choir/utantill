import {Scoring} from "./Scoring";
import { SoundCheck } from "./SoundCheck";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useReducer,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import {
  createRootRoute,
  createRoute,
  createRouter,
  useSearch,
  RouterProvider,
  Link,
  Outlet,
} from "@tanstack/react-router";
import { Dialog, Popover } from "radix-ui";
import {
  Headphones,
  Settings,
  SlidersVertical,
  MicOff,
  Mic,
  Maximize,
  Minimize,
  Metronome,
  SkipBack,
  SkipForward,
  RotateCcw,
  Repeat2,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Minus,
  Plus,
  X,
  ChevronDown,
  AudioLines,
  Target,

} from "lucide-react";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/source-serif-4";
import "@fontsource/bravura";
import "./style.css";
import { Button } from "./components/ui/button";
import { Score } from "./Score";
import { Library, ImportSong, EditSong, request } from "./Library";
import { Cover } from "./Cover";
import { voice } from "./capture";
import { time } from "./Review";
import { DelayTest } from "./DelayTest";

import { signed, tuning } from "./take";
import { Practice } from "./engine";
import { noteName, type Song } from "./music";

const singer = (localStorage.utantillId ??= crypto.randomUUID());
const url = "/api/practice/" + singer;
let saving = Promise.resolve();
const e = new Practice((data, clip) => {
  saving = saving
    .then(async () => {
      const response = await fetch(url, {
        method: "POST",
        body: JSON.stringify(data),
        headers: { "Content-Type": "application/json" },
      });
      if (!response.ok) throw Error();
      const { id } = await response.json();
      if (clip) {
        try {
          await voice(id, "save", clip);
        } catch {
          e.error =
            "Score saved, but the recording could not be stored. Check browser storage space.";
        }
      }
    })
    .catch(() => {
      e.error = "Could not save this session. Check your connection.";
    });
});
e.offset = Number(localStorage.utantillDelay ?? 100);
function Range({
  name,
  value,
  set,
  max = 100,
  min = 0,
  step = 1,
}: {
  name: string;
  value: number;
  set: (n: number) => void;
  max?: number;
  min?: number;
  step?: number;
}) {
  return (
    <input
      aria-label={name}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(ev) => set(Number(ev.target.value))}
      style={{ backgroundSize: (100 * (value - min)) / (max - min) + "% 100%" }}
    />
  );
}
function Popup({
  button,
  title,
  children,
}: {
  button: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>{button}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="popup"
          sideOffset={10}
          collisionPadding={12}
        >
          <div className="row">
            <strong>{title}</strong>
            <Popover.Close aria-label="Close">
              <X size={17} />
            </Popover.Close>
          </div>
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
function SettingsModal() {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Practice settings"
          title="Practice settings"
        >
          <Settings size={20} />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog popup">
          <div className="row">
            <Dialog.Title>Practice settings</Dialog.Title>
            <Dialog.Close aria-label="Close">
              <X />
            </Dialog.Close>
          </div>
          <Dialog.Description>
            Use headphones so the microphone hears your voice clearly. Wired
            headphones give the shortest delay.
          </Dialog.Description>
          <SoundCheck engine={e} />
          <label className="row">
            Count-in with starting pitch
            <input
              type="checkbox"
              checked={e.countIn}
              onChange={() => (e.countIn = !e.countIn)}
            />
          </label>
          <div className="row">
            Pitch timing compensation <b>{e.offset} ms</b>
          </div>
          <Range
            name="Pitch timing compensation"
            max={600}
            step={1}
            value={e.offset}
            set={(v) => {
              e.offset = v;
              localStorage.utantillDelay = String(v);
            }}
          />
          <DelayTest engine={e} />
          <details>
            <summary>How scoring works</summary>
            <p>
              Each cent away from the written pitch costs one point, down to
              zero at a semitone. The score averages detected pitches, skipping
              silence and note transitions. Green is within 15 cents. Negative
              is flat and positive is sharp.
            </p>
            <p>
              Turn on Record before playing to save your voice in this browser.
              Only recordings appear in Scoring. Finish a piece, restart, change part or open Scoring to save.
            </p>
          </details>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function Header() {
  return (
    <header>
      <div className="wrap row">
        <div className="brand">
          <img src="/mark.svg" width="37" alt="" />
          Utantill
        </div>
        <nav>
          <Link to="/" activeOptions={{ exact: true }}>
            Practice
          </Link>
          <Link to="/library">Library</Link>
          <Link to="/scoring">Scoring</Link>
        </nav>
        <div className="tip">
          <Headphones size={17} />
          Headphones recommended
        </div>
        <SettingsModal />
      </div>
    </header>
  );
}
function Title() {
  return (
    <section className="piece">
      <Cover />
      <div className="description">
        <h1>{e.song.title}</h1>
        <p>
          {e.song.composer && (
            <>
              {e.song.composer.split("\n")[0]} <span>·</span>{" "}
            </>
          )}
          {e.song.voicing ?? "SATB"}
        </p>
      </div>
      <div className="partControls">
        <div className="parts" role="group" aria-label="Your voice part">
          {e.parts.map((name, i) => (
            <button
              key={name}
              aria-pressed={i === e.part}
              onClick={() => e.select(i)}
            >
              {name}
            </button>
          ))}
        </div>
        <Popup
          title="Voice mixer"
          button={
            <Button variant="outline" className="mixer" aria-label="Mixer">
              <SlidersVertical size={17} />
              <span>Mixer</span>
            </Button>
          }
        >
          {e.parts.map((p, i) => (
            <div key={p} className="mixRow">
              <button
                aria-label={e.levels[i] ? "Mute " + p : "Unmute " + p}
                onClick={() => {
                  e.levels[i] = e.levels[i] ? 0 : 0.65;
                  e.mix();
                }}
              >
                {e.levels[i] ? <Volume2 /> : <VolumeX />}
              </button>
              <span className={e.part === i ? "accent" : ""}>{p}</span>
              <Range
                name={p + " level"}
                value={Math.round(100 * e.levels[i])}
                set={(n) => {
                  e.levels[i] = n / 100;
                  e.mix();
                }}
              />
            </div>
          ))}
          <div className="row">
            {["Solo me", "Choir only", "Reset"].map((t, i) => (
              <Button
                key={t}
                variant="outline"
                className="px-2 h-8 text-xs"
                onClick={() => {
                  e.levels = e.parts.map((_, j) =>
                    i === 0
                      ? Number(j === e.part)
                      : i === 1
                        ? Number(j !== e.part) * 0.65
                        : j === e.part
                          ? 0.85
                          : 0.48,
                  );
                  e.mix();
                }}
              >
                {t}
              </Button>
            ))}
          </div>
        </Popup>
      </div>
    </section>
  );
}
function Feedback({ focus, toggle }: { focus: boolean; toggle: () => void }) {
  return (
    <div className="feedback">
      <Button
        disabled={e.pending}
        onClick={() => void e.mic()}
        variant="outline"
        className={"mic " + (e.stream ? "enabled" : "")}
        title={
          e.stream ? "Turn off microphone" : "Enable microphone for scoring"
        }
      >
        {e.stream ? <Mic /> : <MicOff />}
        {e.pending ? "Allow mic…" : e.stream ? "Mic on" : "Mic off"}
      </Button>
      <Button
        variant="outline"
        className={"mic recordButton " + (e.armed ? "armed" : "")}
        disabled={e.pending}
        aria-pressed={e.armed}
        title="Record microphone during playback in this browser"
        onClick={() => void e.arm()}
      >
        <i />
        {e.recording ? "Recording" : e.armed ? "Ready" : "Record"}
      </Button>
      <div className="meter">
        {[6, 11, 17, 10, 22, 14, 8, 16, 20, 11, 6].map((n, i) => (
          <i
            key={i}
            style={{
              height: n,
              background: e.level > i / 11 ? "#298667" : undefined,
            }}
          />
        ))}
      </div>
      <div className="stat">
        <AudioLines /> <span>Pitch</span>{" "}
        <b>{e.midi === null ? "—" : noteName(e.midi)}</b>
        {e.running && (
          <span className="targetNote">/ {e.targetName}</span>
        )}
        {e.cents !== null && (
          <small
            className={
              Math.abs(e.cents) <= 15 ? "good" : e.cents < 0 ? "flat" : "miss"
            }
          >
            {signed(e.cents)}¢ {tuning(e.cents)}
          </small>
        )}
      </div>
      <div className="stat">
        <Target />
        <span>Accuracy</span>
        <b>{e.score === null ? "—" : e.score + "%"}</b>
      </div>
      {!e.running && e.canSave && (
        <Link className="saveTake" to="/scoring">
          Save &amp; review
        </Link>
      )}
      <div className="measure">
        Measure <b>{e.measure + 1}</b> / {e.bars}
      </div>
      <Button
        variant="ghost"
        size="icon"
        title={focus ? "Exit focus mode" : "Focus mode"}
        aria-label="Toggle focus mode"
        onClick={toggle}
      >
        {focus ? <Minimize /> : <Maximize />}
      </Button>
    </div>
  );
}
function setTempo(v: number) {
  const playing = e.running;
  e.stop();
  e.bpm = Math.max(40, Math.min(160, v));
  if (playing) e.play();
}
function Transport() {
  const [unmuted, remember] = useState(0.78);
  const measure = e.measure,
    { bars, beats } = e;
  return (
    <footer>
      <div className="timeline">
        <span>{time((e.position * 60) / e.bpm)}</span>
        <Range
          name="Playback position"
          max={beats}
          step={0.01}
          value={e.position}
          set={(v) => {
            if (v < e.first || v > e.last) e.loop = false;
            e.seek(v);
          }}
        />
        <span>{time((beats * 60) / e.bpm)}</span>
      </div>
      <div className="controls">
        <div className="group">
          <Popup
            title="Tempo"
            button={
              <Button className="tempo" variant="outline">
                <span className="quarter">{"\ue1d5"}</span>
                {e.bpm} BPM <ChevronDown size={14} />
              </Button>
            }
          >
            <div className="row">
              <button aria-label="Slower" onClick={() => setTempo(e.bpm - 1)}>
                <Minus />
              </button>
              {e.bpm} BPM
              <button aria-label="Faster" onClick={() => setTempo(e.bpm + 1)}>
                <Plus />
              </button>
            </div>
            <Range
              name="Tempo"
              min={40}
              max={160}
              value={e.bpm}
              set={setTempo}
            />
            <button className="accent" onClick={() => setTempo(e.song.bpm)}>
              Reset to {e.song.bpm} BPM
            </button>
          </Popup>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Metronome"
            title="Metronome"
            aria-pressed={e.click}
            onClick={() => (e.click = !e.click)}
          >
            <Metronome />
          </Button>
        </div>
        <div className="group middle">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Restart"
            title="Restart and clear score"
            onClick={() => e.restart()}
          >
            <RotateCcw />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous measure"
            title="Previous measure"
            onClick={() => e.seek(e.song.boundaries[Math.max(0, measure - 1)])}
          >
            <SkipBack fill="currentColor" />
          </Button>
          <Button
            size="icon"
            aria-label={e.running ? "Pause" : "Play"}
            title={e.running ? "Pause (Space)" : "Play (Space)"}
            className="play"
            onClick={() => e.toggle()}
          >
            {e.count ||
              (e.running ? (
                <Pause fill="currentColor" />
              ) : (
                <Play fill="currentColor" />
              ))}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next measure"
            title="Next measure"
            onClick={() =>
              e.seek(
                e.song.boundaries[
                  Math.min((e.loop ? e.to : bars) - 1, measure + 1)
                ],
              )
            }
          >
            <SkipForward fill="currentColor" />
          </Button>
          <Popup
            title="Loop measures"
            button={
              <Button
                variant="ghost"
                size="icon"
                aria-label="Loop measures"
                title="Loop measures"
                aria-pressed={e.loop}
              >
                <Repeat2 />
              </Button>
            }
          >
            <div className="row">
              {(["from", "to"] as const).map((key) => (
                <label key={key}>
                  {key === "from" ? "From" : "To"}{" "}
                  <select
                    value={e[key]}
                    onChange={(ev) => {
                      e[key] = +ev.target.value;
                      if (e.from > e.to)
                        e[key === "from" ? "to" : "from"] = e[key];
                      if (e.loop) e.seek(e.first);
                    }}
                  >
                    {Array.from({ length: bars }, (_, i) => (
                      <option key={i}>{i + 1}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <Button
              onClick={() => {
                e.loop = !e.loop;
                if (e.loop) e.seek(e.first);
              }}
            >
              {e.loop
                ? "Turn loop off"
                : "Loop measures " + e.from + "–" + e.to}
            </Button>
          </Popup>
        </div>
        <div className="group volume">
          <Button
            size="icon"
            variant="ghost"
            aria-label={e.volume ? "Mute" : "Unmute"}
            onClick={() => {
              if (e.volume) remember(e.volume);
              e.volume = e.volume ? 0 : unmuted;
              e.mix();
            }}
          >
            {e.volume ? <Volume2 /> : <VolumeX />}
          </Button>
          <Range
            name="Backing volume"
            value={Math.round(e.volume * 100)}
            set={(n) => {
              e.volume = n / 100;
              e.mix();
            }}
          />
        </div>
      </div>
    </footer>
  );
}
const Version = createContext(0);
function PracticePage() {
  useContext(Version);
  const [focus, setFocus] = useState(false);
  const {song,part,bar}=useSearch({strict:false}) as {song?:string;part?:string;bar?:number};
  const key = song || localStorage.utantillSong || "ode-to-joy";
  const [loaded, ready] = useState("");
  const [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    fail("");
    request<Song>("/" + encodeURIComponent(key))
      .then((data) => {
        if (!active) return;
        e.load(data);
        if(bar && part && bar<=e.bars){
          const index=e.parts.findIndex(p=>p===part)
          if(index>=0){
            e.select(index)
            e.from=e.to=bar
            e.loop=true
            e.seek(e.first)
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
  }, [key,part,bar]);
  useEffect(() => {
    const keys = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setFocus(false);
      if (ev.code === "Space" && ev.target === document.body) {
        ev.preventDefault();
        e.toggle();
      }
    };
    window.addEventListener("keydown", keys);
    return () => {
      window.removeEventListener("keydown", keys);
      e.finish();
      e.disconnect();
      e.reset();
    };
  }, []);
  if (error)
    return (
      <main className="wrap catalog">
        <p className="problem">{error}</p>
        <Link to="/library">Choose another song</Link>
      </main>
    );
  if (loaded !== key)
    return <main className="wrap catalog">Loading score…</main>;
  return (
    <main className={"wrap " + (focus ? "focus" : "")}>
      {!focus && <Title />}
      <section className="player">
        <Feedback focus={focus} toggle={() => setFocus(!focus)} />
        {e.error && (
          <div className="error" role="alert">
            {e.error}
            <button aria-label="Dismiss" onClick={() => (e.error = "")}>
              <X />
            </button>
          </div>
        )}
        <Score engine={e} />
        <Transport />
      </section>
    </main>
  );
}
const waitForSave=()=>saving
function ScoringPage(){
 return <Scoring url={url} waitForSave={waitForSave}/>
}
function Layout() {
  const [version, update] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    let frame = 0,
      prev = "";
    function draw() {
      e.tick();
      const state = [
        e.armed,
        e.seconds,
        e.pending,
        e.stream,
        e.midi,
        e.level,
        e.error,
        e.running,
        e.beat,
        e.part,
        e.score,
      ].join();
      if (prev !== state) {
        update();
        prev = state;
      }
      frame = requestAnimationFrame(draw);
    }
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div onClick={update} onChange={update}>
      <Header />
      <Version.Provider value={version}>
        <Outlet />
      </Version.Provider>
    </div>
  );
}
const root = createRootRoute({ component: Layout });
const router = createRouter({
  routeTree: root.addChildren([
    createRoute({
      getParentRoute: () => root,
      path: "/library",
      component: Library,
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/library/import",
      component: ImportSong,
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/library/$id",
      component: EditSong,
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/",
      validateSearch: (params: Record<string, unknown>) => ({
        part:typeof params.part==="string"?params.part:undefined,
        bar:typeof params.bar==="number"&&Number.isInteger(params.bar)&&params.bar>0?params.bar:undefined,
        song: typeof params.song === "string" ? params.song : undefined,
      }),
      component: PracticePage,
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/scoring",
      component: ScoringPage,
    }),
    createRoute({
      getParentRoute: () => root,
      path: "/history",
      component: ScoringPage,
    }),
  ]),
});
createRoot(document.getElementById("root")!).render(
  <RouterProvider router={router} />,
);
