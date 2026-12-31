import { createContext, useContext, useEffect, useMemo, useState, useLayoutEffect } from "react";
import { useNavigate, useSearch, Link } from "@tanstack/react-router";
import { MessageSquare, X } from "lucide-react";
import { Button } from "../../shared/ui/button";
import { PracticeComments, useMarks } from "./PracticeComments";
import { useQuery } from "@tanstack/react-query";
import { verses, unroll, type PlayedNote } from "@utantill/core/score";
import { writeSetting } from "../../app/storage";
import { recordingNotice } from "../../shared/recordingNotice";
import { preference, singer } from "../../app/auth";
import type { SongRecord } from "@utantill/core/api";
import { performanceOf, score } from "../../app/queries";
import { Loading } from "../../shared/ui/Loading";
import { Title } from "./Title";
import { Feedback } from "./Feedback";
import { Transport } from "./Transport";
import { Score } from "./notation/Score";
import { rememberPractice } from "./session/history";
import { practice } from "./session/session";
import { modeFor, type Mode } from "./modes/modes";
import { phrases } from "./modes/phrases";
import { Follow } from "./modes/Follow";
import { Concert, Flashcards } from "./modes/LyricsModes";
import { Passage, Memory } from "./modes/Passage";
import { Rhythm } from "./modes/Rhythm";

export const Version = createContext(0);

export function PracticePage() {
  const { song, part, bar, mode: key } = useSearch({ strict: false });
  const mode = modeFor(key);
  const { data, error } = useQuery({ ...score(song ?? ""), enabled: !!song });
  if (!data && error)
    return (
      <main className="wrap catalog">
        <p className="problem">{error.message}</p>
        <Link to="/library">Choose another song</Link>
      </main>
    );
  if (!data) return <Loading>Loading score…</Loading>;
  return <Rehearsal key={JSON.stringify([data.id, mode, bar])} initial={data} mode={mode} part={part} bar={bar} />;
}

function Rehearsal({ initial, mode, part, bar }: { initial: SongRecord; mode: Mode; part?: string; bar?: number }) {
  useContext(Version);
  // Pin the score revision for this rehearsal, including any recording.
  const [record] = useState(initial);
  const [verse, setVerse] = useState(0);
  const options = useMemo(() => verses(record.score), [record]);
  const song = useMemo(
    () =>
      verse
        ? unroll(record.score, { id: record.id, revision: record.revision, assets: record.assets, verse })
        : performanceOf(record),
    [record, verse],
  );
  const [selected, setSelected] = useState<number>();
  const [focus, setFocus] = useState(false);
  const [commenting, setCommenting] = useState(false);
  const [picked, pick] = useState<PlayedNote>();
  const commentable = !!singer && mode === "score";
  const { marks, open: openComments } = useMarks(song);
  const navigate = useNavigate();
  const voices = song.voices ?? [];
  const index = Math.max(0, voices.indexOf(part ?? ""));
  const track = song.tracks[index];
  const lines = useMemo(() => phrases(track), [track]);
  const standard = mode === "score" || mode === "memory" || mode === "concert";
  const timed = standard || mode === "phrase" || mode === "slow";

  useLayoutEffect(() => {
    practice.load(song);
    const { click, countIn, volume, levels, part: previousPart } = practice;
    const fixedMix = mode === "test" || mode === "rhythm" || mode === "cards";
    if (fixedMix) {
      practice.volume = volume || 0.78;
      practice.levels = voices.map(() => 0.48);
    }
    practice.loop = false;
    practice.bpm = mode === "slow" ? Math.round(song.bpm * 0.65) : song.bpm;
    practice.muteGuide = mode === "test";
    practice.muteVoices = mode === "rhythm";
    if (mode === "test" || mode === "rhythm") {
      practice.click = mode === "rhythm";
      practice.countIn = true;
    }
    if (mode === "score" && bar && bar <= practice.bars) {
      practice.from = practice.to = bar;
      practice.loop = true;
    }
    practice.restart();

    return () => {
      practice.finish();
      practice.disconnect();
      practice.reset();
      practice.passage = undefined;
      practice.loop = practice.muteGuide = practice.muteVoices = false;
      practice.bpm = song.bpm;
      if (mode === "test" || mode === "rhythm") {
        practice.click = click;
        practice.countIn = countIn;
      }
      if (fixedMix) {
        practice.volume = volume;
        practice.levels = levels;
        practice.part = previousPart;
      }
      practice.seek(0);
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- predates the linter
  }, [song, mode, bar, voices]);

  useLayoutEffect(() => {
    if (practice.part !== index && !standard) {
      practice.finish();
      practice.disconnect();
      practice.passage = undefined;
      practice.loop = false;
      practice.seek(0);
    }
    practice.select(index);
    if (mode === "cards") practice.levels = voices.map((_, i) => Number(i === index));
    setSelected(index);
    writeSetting(preference("part:" + song.id), voices[index]);
    if (part !== voices[index]) {
      void navigate({
        to: "/",
        search: { song: song.id, part: voices[index], mode, bar },
        replace: true,
        resetScroll: false,
      });
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- predates the linter
  }, [song, index, part, mode, bar, navigate, standard, voices]);

  const playing = selected === index && practice.running && !practice.count;
  useEffect(() => {
    if (playing) rememberPractice(song.id, song.title, voices[index]);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- predates the linter
  }, [playing, song, index, voices]);

  function selectPart(i: number) {
    void navigate({
      to: "/",
      search: { song: song.id, part: voices[i], mode, bar },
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
    const keys = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setFocus(false);
      if (timed && (track.length || mode === "score") && ev.code === "Space" && ev.target === document.body) {
        ev.preventDefault();
        if (!ev.repeat) practice.toggle();
      }
    };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("keydown", keys);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("keydown", keys);
    };
  }, [timed, track, mode]);

  if (selected !== index) return <Loading>Loading score…</Loading>;
  function content() {
    if (!singer && (mode === "test" || mode === "follow"))
      return <p className="stage">Sign in to rehearse with your microphone.</p>;
    if (!track.length && mode !== "score") return <p className="stage">Choose a voice with notes to rehearse.</p>;
    switch (mode) {
      case "follow":
        return <Follow key={index} selectPart={selectPart} />;
      case "rhythm":
        return <Rhythm key={index} selectPart={selectPart} />;
      case "cards":
        return <Flashcards key={index} lines={lines} />;
      case "test":
        return <Concert key={index} lines={lines} test />;
      case "concert":
        return (
          <>
            <Concert lines={lines} test={false} />
            <Transport />
          </>
        );
      case "slow":
      case "phrase":
        return <Passage key={index} lines={lines} slow={mode === "slow"} selectPart={selectPart} />;
      case "memory":
        return <Memory selectPart={selectPart} />;
      default:
        return (
          <>
            <Score
              engine={practice}
              selectPart={selectPart}
              marks={commentable ? marks : undefined}
              picked={picked && { key: picked.ref.voice + ":" + picked.ref.note, start: picked.start }}
              onPick={commentable ? (_, note) => pick(note) : undefined}
            />
            <Transport />
          </>
        );
    }
  }
  return (
    <main className={"wrap " + (focus ? "focus" : "")}>
      {!focus && (
        <Title selectPart={selectPart} mode={mode}>
          {options.length > 1 && (
            <select
              aria-label="Practice verse"
              value={verse}
              disabled={practice.armed || practice.running}
              onChange={(e) => {
                pick(undefined);
                setSelected(undefined);
                setVerse(+e.target.value);
              }}
            >
              <option value={0}>As written</option>
              {options.map((v) => (
                <option key={v} value={v}>
                  Verse {v}
                </option>
              ))}
            </select>
          )}
          {commentable && (
            <Button
              variant="outline"
              className="mixer"
              aria-pressed={commenting}
              aria-label="Comments"
              onClick={() => setCommenting(!commenting)}
            >
              <MessageSquare size={17} />
              <span>Comments{openComments ? " · " + openComments : ""}</span>
            </Button>
          )}
        </Title>
      )}
      <section className="player">
        <Feedback focus={focus} toggle={() => setFocus(!focus)} quiet={!timed} />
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
        {content()}
        {commentable && picked && !commenting && (
          <button className="commentChip" onClick={() => setCommenting(true)}>
            <MessageSquare /> Comment on note
          </button>
        )}
        {commentable && commenting && (
          <PracticeComments
            song={song}
            part={index}
            picked={picked}
            pick={pick}
            onClose={() => {
              setCommenting(false);
              pick(undefined);
            }}
          />
        )}
      </section>
    </main>
  );
}
