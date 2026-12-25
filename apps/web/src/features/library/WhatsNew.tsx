import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Newspaper, X } from "lucide-react";
import { Dialog } from "radix-ui";

import { canEdit } from "../../app/auth";
import { readSetting, writeSetting } from "../../app/storage";
import { Button } from "../../shared/ui/button";
import { useReleases, type Release } from "./releases";

const labels = {
  en: {
    title: "What’s new in Utantill",
    history: "Changelog",
    close: "Close",
    dismiss: "Dismiss update",
    editors: "For editors",
    language: "Svenska",
  },
  sv: {
    title: "Nytt i Utantill",
    history: "Versionshistorik",
    close: "Stäng",
    dismiss: "Dölj nyheten",
    editors: "För redaktörer",
    language: "English",
  },
};

function useNotes() {
  const [locale, setLocale] = useState<keyof typeof labels>(() => {
    const saved = readSetting("utantill:release-language");
    if (saved === "sv" || saved === "en") return saved;
    return navigator.language.split("-")[0] === "sv" ? "sv" : "en";
  });
  const t = labels[locale];
  const other = locale === "en" ? "sv" : "en";
  const language = (
    <button
      type="button"
      className="text-sm underline underline-offset-4"
      lang={other}
      onClick={() => {
        writeSetting("utantill:release-language", other);
        setLocale(other);
      }}
    >
      {t.language}
    </button>
  );
  return { t, locale, language, ...useReleases(locale) };
}

function Heading({ release }: { release: Release }) {
  const date = new Date(release.date).toLocaleDateString(release.locale, {
    dateStyle: "long",
    timeZone: "UTC",
  });
  return (
    <>
      v{release.version} · <time dateTime={release.date}>{date}</time>
    </>
  );
}

function Changes({ release }: { release: Release }) {
  return release.changes.map(({ title, description }) => (
    <div key={title} className="leading-relaxed">
      <h3 className="font-semibold">{title}</h3>
      <p>{description}</p>
    </div>
  ));
}

function EditorChanges({ version, editors }: { version: string; editors: Release[] }) {
  const release = canEdit() && editors.find((entry) => entry.version === version);
  if (!release) return null;
  return (
    <details className="space-y-3">
      <summary className="cursor-pointer font-semibold">
        {labels[release.locale as keyof typeof labels].editors}
      </summary>
      <Changes release={release} />
    </details>
  );
}

const seenKey = (version: string) => `utantill:whats-new:${version}`;

export function Changelog() {
  const { t, locale, language, current, history, editors } = useNotes();
  const version = current?.version;
  useEffect(() => {
    if (version) writeSetting(seenKey(version), "seen");
  }, [version]);
  return (
    <main lang={locale} className="mx-auto max-w-2xl px-5 py-8">
      <div className="flex items-center justify-between gap-3">
        <h1>{t.history}</h1>
        {language}
      </div>
      {history.map((release) => (
        <article key={release.version} className="mt-6 space-y-4 border-t border-line pt-6">
          <h2>
            <Heading release={release} />
          </h2>
          <p>{release.summary}</p>
          <Changes release={release} />
          <EditorChanges version={release.version} editors={editors} />
        </article>
      ))}
    </main>
  );
}

export function WhatsNew() {
  const { t, locale, language, current, editors } = useNotes();
  // Only the running version is announced, and a prerelease appears once its environment is known.
  const key = current && seenKey(current.version);
  const [dismissed, setDismissed] = useState("");
  const seen = !!key && (dismissed === key || readSetting(key) === "seen");
  const link = (
    <Link to="/changelog" className="underline underline-offset-4">
      {t.history}
    </Link>
  );
  if (!key) return <p className="mb-4 text-sm">{link}</p>;
  function dismiss() {
    setDismissed(key!);
    writeSetting(key!, "seen");
  }
  return (
    <Dialog.Root
      onOpenChange={(open) => {
        if (open) dismiss();
      }}
    >
      <section
        lang={locale}
        aria-label={t.title}
        className={seen ? "mb-4 text-sm" : "relative mb-4 rounded-lg border border-line bg-white p-4 pr-12 text-sm"}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Dialog.Trigger className="inline-flex items-center gap-2 font-semibold underline underline-offset-4">
            {seen ? <Newspaper aria-hidden /> : <span className="size-2 rounded-full bg-primary" />}
            {t.title} · v{current.version}
          </Dialog.Trigger>
          {link}
        </div>
        {!seen && (
          <>
            <p className="mt-1">{current.summary}</p>
            <Button
              className="absolute top-2 right-2"
              variant="ghost"
              size="icon"
              aria-label={t.dismiss}
              onClick={dismiss}
            >
              <X />
            </Button>
          </>
        )}
      </section>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          lang={locale}
          className="fixed top-1/2 left-1/2 z-50 max-h-[calc(90dvh-var(--insets))] w-[92vw] max-w-lg -translate-1/2 space-y-4 overflow-y-auto rounded-xl bg-white p-6 shadow-xl"
        >
          <Dialog.Title className="pr-10">{t.title}</Dialog.Title>
          <Dialog.Description>
            <Heading release={current} />
          </Dialog.Description>
          <Changes release={current} />
          <EditorChanges version={current.version} editors={editors} />
          <div className="flex justify-between border-t border-line pt-4 text-sm">
            {link}
            {language}
          </div>
          <Dialog.Close asChild>
            <Button variant="ghost" size="icon" className="absolute top-3 right-3" aria-label={t.close}>
              <X />
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
