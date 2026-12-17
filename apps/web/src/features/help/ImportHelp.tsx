import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import "./help.css";

export function ImportHelp() {
  return (
    <main className="wrap catalog help">
      <Link className="back row" to="/library">
        <ArrowLeft />
        Song library
      </Link>
      <h1>Preparing scores for import</h1>
      <p className="lead">
        Utantill reads the score as written: staves, voices, lyric lines, repeats and jumps. A clean export imports
        without surprises. A few minutes in MuseScore or Sibelius saves a lot of correction afterwards.
      </p>

      <section className="paper">
        <h2>Export compressed MusicXML</h2>
        <ul>
          <li>
            Export <b>compressed MusicXML (.mxl)</b>. MuseScore: File → Export → MusicXML, compressed. Sibelius: File →
            Export → MusicXML, compressed.
          </li>
          <li>
            Don’t upload MIDI as the score. MIDI loses lyrics, verses, note spelling, repeats and part names.
          </li>
          <li>
            You may add a MIDI file, an audio recording or the PDF to a ZIP together with the .mxl. They are optional
            checks against the imported score.
          </li>
          <li>
            Don’t upload MuseScore (.mscz) or Sibelius (.sib) files. Export them first, or convert MuseScore files in
            bulk (see below).
          </li>
        </ul>
      </section>

      <section className="paper">
        <h2>Checklist before export</h2>
        <h3>Staves and voices</h3>
        <ul>
          <li>
            One sung line per staff. Split shared staves such as “Soprano Alto” first. MuseScore: Tools → Explode.
            Sibelius: Arrange → Explode.
          </li>
          <li>
            Divisi with the same rhythm: write chords. Divisi with a different rhythm: use voice 2 for those bars, or
            give the line its own staff.
          </li>
          <li>
            Name parts Soprano, Alto, Tenor and Bass, or Tenor 1, Tenor 2 and so on. Write tenor parts in the treble 8
            clef.
          </li>
          <li>Export in concert pitch.</li>
          <li>
            Piano or other accompaniment can stay. It is detected and played as accompaniment and is never scored. You
            may also delete it.
          </li>
        </ul>
        <h3>Lyrics</h3>
        <ul>
          <li>Put lyrics under every staff, even when all voices sing the same words.</li>
          <li>
            Give each verse its own lyric line number. MuseScore: Ctrl+↓ starts the next verse line. Sibelius: use
            lyrics line 2 and so on, not chorus or above-staff lyrics.
          </li>
          <li>Don’t type verse numbers such as “2.” or footnote marks into the lyrics.</li>
          <li>Use proper hyphens between syllables and extender lines for held vowels, not slurs or typed dashes.</li>
        </ul>
        <h3>Form and tempo</h3>
        <ul>
          <li>Use real repeat barlines with play counts and volta brackets for first and second endings.</li>
          <li>Enter D.C., D.S., Coda, To Coda and Fine as proper symbols, not as plain text.</li>
          <li>Use real metronome marks. Rit. and accel. can be added in the editor after import.</li>
          <li>Write a pickup as a shortened first measure.</li>
        </ul>
        <h3>Final checks</h3>
        <ul>
          <li>Fill in the title and composer.</li>
          <li>
            Check for corrupted measures. MuseScore 4: Tools → Check for corrupted measures. Every staff must have the
            same number of measures.
          </li>
        </ul>
      </section>

      <section className="paper">
        <h2>Checking before upload</h2>
        <ul>
          <li>
            <code>bun run cli lint song.mxl</code> lists problems and the decisions the importer would make, with fixes
            for MuseScore and Sibelius.
          </li>
          <li>
            <code>scripts/convert-mscz.sh</code> converts a folder of MuseScore files with the MuseScore command line.
          </li>
          <li>Upload the PDF alongside the score so the import can be proofread against it.</li>
        </ul>
      </section>

      <section className="paper">
        <h2>After upload</h2>
        <ul>
          <li>
            The preview lists every decision the importer made, such as verse lines, divisi and accompaniment.
          </li>
          <li>Editors can override each decision before saving the song.</li>
        </ul>
      </section>
    </main>
  );
}
