import { useState } from "react";
import { X } from "lucide-react";

import { Button } from "../../shared/ui/button";
import { readSetting, writeSetting } from "../../app/storage";
import { preference, canEdit } from "../../app/auth";

const releases = [
  {
    version: "0.0.1",
    date: "18 December 2026",
    summary: "Pick a voice, slow down a tricky passage or see how much you remember without the score.",
    sections: [
      {
        heading: "Start with your part",
        body: "Search by title or composer, choose a voice and adjust the choir mix. Follow the score and lyrics, change tempo or loop a few measures.",
        restricted: false,
      },
      {
        heading: "Practise nine ways",
        body: "Open score and Phrase by phrase keep the music in view. Try Slow build, Tap the rhythm or Follow my voice to work on timing and pitch.",
        restricted: false,
      },
      {
        heading: "Sing from memory",
        body: "Hide bars with Missing bars, recall words with Finish the line or follow just the lyrics in Concert. Concert test saves pitch feedback until the end.",
        restricted: false,
      },
      {
        heading: "After signing in",
        body: "Open shared setlists, discuss passages in comments and download available sources. Calibrate your microphone, record a take and review your own pitch against the music.",
        restricted: false,
      },
      {
        heading: "For editors",
        body: "Import MusicXML, check the interpretation and compare optional MIDI, audio or PDF files. Edit parts, lyrics and tempo, arrange setlists and choose who can see each song.",
        restricted: true,
      },
    ],
  },
] as const;
const current = releases[0];

export function WhatsNew() {
  const key = preference(canEdit() ? "editor-news" : "news");
  const [seen, setSeen] = useState(() => readSetting(key) === current.version);
  function dismiss() {
    setSeen(true);
    writeSetting(key, current.version);
  }
  return (
    <section
      aria-label="What's new in Utantill"
      className="mb-4 rounded-lg border border-line bg-white px-4 relative text-sm"
    >
      <details
        onToggle={(event) => {
          if (event.currentTarget.open) dismiss();
        }}
      >
        <summary className="cursor-pointer py-3 pr-10 font-semibold focus-visible:outline-2">
          {!seen && (
            <span className="mr-2 inline-block size-2 rounded-full bg-primary">
              <span className="sr-only">Unread</span>
            </span>
          )}
          What’s new in Utantill{" "}
          <span className="ml-1 whitespace-nowrap text-xs font-normal">v{current.version} · Beta</span>
        </summary>
        {releases.map((release) => (
          <article key={release.version} className="max-w-prose space-y-3 border-t py-4 leading-6">
            <h2 className="font-semibold">
              v{release.version} · {release.date}
            </h2>
            {release.sections.map((section) =>
              section.restricted && !canEdit() ? null : (
                <div key={section.heading}>
                  <h3 className="font-semibold">{section.heading}</h3>
                  <p>{section.body}</p>
                </div>
              ),
            )}
          </article>
        ))}
      </details>
      {!seen && (
        <>
          <p className="max-w-prose pb-4 leading-6">{current.summary}</p>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute top-1 right-2"
            aria-label="Dismiss release summary"
            onClick={dismiss}
          >
            <X aria-hidden="true" />
          </Button>
        </>
      )}
    </section>
  );
}
