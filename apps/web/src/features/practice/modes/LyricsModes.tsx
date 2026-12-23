import { useLayoutEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Mic, Volume2 } from "lucide-react";
import { singer } from "../../../app/auth";
import { accuracy, empty } from "@utantill/core/take";
import { Button } from "../../../shared/ui/button";
import { cards, wordsText, type Phrase } from "./phrases";
import { practice as e } from "../session/session";

export function Flashcards({ lines }: { lines: Phrase[] }) {
  const deck = useMemo(() => cards(lines), [lines]);
  const [queue, setQueue] = useState(() => deck);
  const [revealed, reveal] = useState(false);
  const card = queue[0];
  function next(repeat: boolean) {
    e.finish();
    reveal(false);
    const rest = queue.slice(1);
    setQueue(repeat ? [...rest, card] : rest);
  }
  if (!deck.length) return <p className="stage">This part needs more lyrics for flashcards.</p>;
  if (!card)
    return (
      <div className="stage">
        <h2>All {deck.length} lines recalled</h2>
        <Button onClick={() => setQueue(deck)}>Start again</Button>
      </div>
    );
  return (
    <div className="stage recall">
      <p>{queue.length} left · Sing the missing words</p>
      <h2>
        {wordsText(card.prompt)} <span aria-live="polite">{revealed ? wordsText(card.answer) : "…"}</span>
      </h2>
      {revealed ? (
        <div className="drillButtons">
          <Button
            variant="outline"
            onClick={() => {
              e.finish();
              e.passage = card;
              e.restart();
              e.play();
            }}
          >
            <Volume2 /> Hear line
          </Button>
          <Button variant="outline" onClick={() => next(true)}>
            Try again later
          </Button>
          <Button onClick={() => next(false)}>Got it</Button>
        </div>
      ) : (
        <Button onClick={() => reveal(true)}>Reveal words</Button>
      )}
    </div>
  );
}

function RollingLyrics({ lines }: { lines: Phrase[] }) {
  const lyrics = useMemo(() => lines.filter((line) => line.words.length), [lines]);
  const position = e.position;
  const found = lyrics.findIndex((line) => line.end > position);
  const index = found < 0 ? lyrics.length - 1 : found;
  const line = lyrics[index];
  if (!line)
    return (
      <div className="stage">
        <h2>
          Measure {e.measure + 1} of {e.bars}
        </h2>
        <p>No lyrics for this part. Sing from memory.</p>
      </div>
    );
  return (
    <div className="stage concertWords">
      <p>{index > 0 ? wordsText(lyrics[index - 1].words) : " "}</p>
      <h2>
        {line.words.map((word) => (
          <span
            key={word.start}
            className={!e.count && position >= word.start && position < word.end ? "currentWord" : ""}
          >
            {word.text}{" "}
          </span>
        ))}
      </h2>
      <p>{lyrics[index + 1] ? wordsText(lyrics[index + 1].words) : " "}</p>
    </div>
  );
}

export function Concert({ lines, test }: { lines: Phrase[]; test: boolean }) {
  const [result, show] = useState<{ heard: number; score: number | null; bar?: number }>();
  const track = e.song.tracks[e.part];
  useLayoutEffect(() => {
    if (!test) return;
    e.onPass = () => {
      const bars = new Map<number, { points: number; count: number }>();
      for (const [i, note] of track.entries()) {
        const total = bars.get(note.bar) ?? { points: 0, count: 0 };
        total.points += accuracy(e.scores[i] ?? empty()) ?? 0;
        total.count++;
        bars.set(note.bar, total);
      }
      let bar: number | undefined,
        lowest = 80;
      for (const [measure, total] of bars) {
        if (total.points / total.count < lowest) {
          lowest = total.points / total.count;
          bar = measure + 1;
        }
      }
      show({ heard: e.scores.filter((s) => s?.heard).length, score: e.score, bar });
      e.disconnect();
    };
    return () => {
      e.onPass = undefined;
    };
  }, [test, track]);

  async function start() {
    e.restart();
    if (!e.stream) await e.mic();
    if (!e.stream) return;
    show(undefined);
    e.play(true);
  }
  const switchMode = (
    <Link
      className="changeMode"
      to="/"
      search={{
        song: e.song.id,
        part: e.parts[e.part],
        mode: test ? "concert" : "test",
      }}
    >
      {test ? "Rehearse with lyrics" : "Try the concert test"}
    </Link>
  );

  if (!test)
    return (
      <>
        {singer && <div className="modeTools">{switchMode}</div>}
        <RollingLyrics lines={lines} />
      </>
    );

  if (e.running)
    return (
      <>
        <RollingLyrics lines={lines} />
        <div className="modeTools">
          {e.count > 0 && <strong>{e.count}</strong>}
          <Button
            variant="outline"
            onClick={() => {
              e.restart();
              e.disconnect();
            }}
          >
            End test
          </Button>
        </div>
      </>
    );

  return (
    <div className="stage">
      {result ? (
        <div role="status">
          <h2>{result.score === null ? "No pitch detected" : result.score + "% pitch accuracy"}</h2>
          <p>
            Heard {result.heard} of {track.length} notes. Only detected pitches count toward accuracy.
          </p>
          {!result.heard && <p>Check your microphone and try again.</p>}
          {!!result.heard && result.bar && (
            <Link
              className="changeMode"
              to="/"
              search={{ song: e.song.id, part: e.parts[e.part], bar: result.bar, mode: "score" }}
            >
              Rehearse measure {result.bar} in a loop
            </Link>
          )}
        </div>
      ) : (
        <>
          <h2>Sing with the choir</h2>
          <p>
            One full pass with rolling lyrics and your own part muted. Use headphones. Your mic checks pitch
            only. No audio is saved.
          </p>
        </>
      )}
      <Button disabled={e.pending} onClick={() => void start()}>
        <Mic />
        {e.pending ? "Allow mic…" : result ? "Test again" : "Start concert test"}
      </Button>
      {switchMode}
    </div>
  );
}
