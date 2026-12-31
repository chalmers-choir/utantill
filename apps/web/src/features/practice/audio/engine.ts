import { tempoClock } from "@utantill/core/tempo";
import { keyAt, notation } from "@utantill/core/keySignature";
import { output } from "../../../shared/audio/output";
import { PitchFilter } from "@utantill/core/pitchFilter";
import { LivePitch } from "./livePitch";
import { demo, barAt, noteIndex, frequency, tuned } from "@utantill/core/music";
import { fromLegacy, unroll, type Performance, type PlayedNote } from "@utantill/core/score";

import {
  accuracy,
  closestPitch,
  empty,
  matchSplit,
  scoringTrack,
  tally,
  type Tally,
  type Take,
} from "@utantill/core/take";
import { prepare, Recording, type Clip } from "../../../shared/audio/capture";

export type Result = {
  part: string;
  seconds: number;
  accuracy: number | null;
  take: Take;
};
export const demoSong = unroll(fromLegacy(demo), demo);
// Channels: one per vocal line, then click, cue and accompaniment.
export class Practice {
  song: Performance = demoSong;
  get targetName() {
    const note = this.target;
    if (!note) return "Rest";
    const cents = this.midi === null ? 0 : (this.midi - tuned(note)) * 100;
    return notation(keyAt(this.song, note.bar)).spell(closestPitch(note, cents).pitch).name;
  }
  get parts() {
    return this.song.voices ?? [];
  }
  get hasAccompaniment() {
    return this.song.accompaniment.some((t) => t.length);
  }
  private targets?: { song: Performance; part: number; track: ReturnType<typeof scoringTrack> };
  get track() {
    if (this.targets?.song !== this.song || this.targets.part !== this.part)
      this.targets = { song: this.song, part: this.part, track: scoringTrack(this.song, this.part) };
    return this.targets.track;
  }
  get bars() {
    return this.song.boundaries.length - 1;
  }
  get beats() {
    return this.song.boundaries[this.bars];
  }
  get measure() {
    return barAt(this.song, this.position);
  }
  get target() {
    const n = this.track[noteIndex(this.track, this.position)];
    return n && (this.count || n.start <= this.position) ? n : undefined;
  }
  load(song: Performance) {
    if (
      this.song === song ||
      (this.song !== demoSong &&
        this.song.id === song.id &&
        this.song.revision === song.revision &&
        this.song.verse === song.verse)
    )
      return;
    this.finish();
    this.reset();
    this.song = song;
    if (this.part >= this.parts.length) this.part = 0;
    this.levels = this.parts.map((_, i) => (i === this.part ? 0.85 : 0.48));
    this.bpm = song.bpm;
    this.from = 1;
    this.to = Math.min(4, this.bars);
    this.loop = false;
    this.seek(0);
  }
  context?: AudioContext;
  master?: GainNode;
  wave?: PeriodicWave;
  channels: GainNode[] = [];
  inputId = "";
  stream?: MediaStream;
  analyser?: AnalyserNode;
  private pitch = new LivePitch();
  onPitch?: (midi: number | null, time: number) => void;
  onPass?: () => void;
  passage?: { start: number; end: number };
  muteGuide = false;
  muteVoices = false;
  running = false;
  beat = 0;
  bpm = 88;
  private cached?: { song: Performance; bpm: number; clock: ReturnType<typeof tempoClock> };
  get clock() {
    if (this.cached?.song !== this.song || this.cached.bpm !== this.bpm)
      this.cached = { song: this.song, bpm: this.bpm, clock: tempoClock(this.song, this.bpm) };
    return this.cached.clock;
  }
  private elapsed(beat: number) {
    return this.clock.time(beat) - this.clock.time(this.startBeat);
  }
  private positionAt(seconds: number) {
    return seconds < 0
      ? this.startBeat + (seconds * this.clock.bpm(this.startBeat)) / 60
      : this.clock.beat(this.clock.time(this.startBeat) + seconds);
  }
  part = 0;
  volume = 0.78;
  levels = [0.85, 0.48, 0.48, 0.48];
  accompanimentLevel = 0.4;
  click = false;
  loop = false;
  from = 1;
  to = 4;
  countIn = true;
  offset = 100;
  origin = 0;
  startBeat = 0;
  scheduled = 0;
  timer?: number;
  midi: number | null = null;
  cents: number | null = null;
  level = 0;
  total = empty();
  scores: Tally[] = [];
  seconds = 0;
  lastSample = 0;
  error = "";
  pending = false;
  private micRequest = 0;
  armed = false;
  preparing = false;
  recorder = new Recording();
  take: Take = { segments: [], frames: [], recorded: false };
  private filter = new PitchFilter((i, frame) => {
    // Preserve the original two-value wire format for existing and new takes.
    this.take.frames.push([frame[0], frame[1] + (frame[2] ?? 0)]);
    const main = this.song.tracks[this.part];
    const start = this.track[i].start;
    const index = this.track === main ? i : noteIndex(main, start);
    if (main[index]?.start <= start) tally((this.scores[index] ??= empty()), frame[1]);
    tally(this.total, frame[1]);
  });
  get recording() {
    return this.armed && this.running && !!this.stream;
  }
  constructor(public save: (result: Result, clip?: Clip) => void) {}
  capture() {
    if (!this.recording || !this.context || !this.analyser) return;
    this.recorder.begin(this.context, this.analyser, this.origin + this.offset / 1000, this.seconds);
  }
  private autoMic = false;
  completed = false;
  get canSave() {
    return this.seconds >= 0.15 && this.recorder.hasAudio;
  }
  async record() {
    if (this.preparing || this.pending) return;
    if (this.armed) return this.finish();
    this.stop();
    const song = this.song,
      part = this.part;
    const automatic = !this.stream;
    if (automatic) await this.mic();
    if (!this.stream) return;
    const input = this.stream;
    this.preparing = true;
    try {
      await prepare(this.audio());
      if (this.stream !== input || this.song !== song || this.part !== part || this.running) return;
      this.finish();
      this.reset();
      this.autoMic = automatic;
      this.armed = true;
      this.play(this.position === this.first || this.position >= this.last);
    } catch {
      this.stop();
      this.armed = this.autoMic = false;
      this.error = "Recording requires an AudioWorklet-capable browser on localhost or HTTPS.";
    } finally {
      if (automatic && !this.armed && this.stream === input) this.disconnect();
      this.preparing = false;
    }
  }
  get first() {
    return this.passage?.start ?? (this.loop ? this.song.boundaries[this.from - 1] : 0);
  }
  get last() {
    return this.passage?.end ?? (this.loop ? this.song.boundaries[this.to] : this.beats);
  }
  get position() {
    return Math.max(this.startBeat, this.beat);
  }
  private get countInTiming() {
    const [beats, denominator] = this.song.meters?.[barAt(this.song, this.startBeat)] ?? this.song.meter;
    // The playback clock uses quarter notes, even for half- and eighth-note meters.
    const unit = 4 / denominator;
    const full = beats * unit;
    const opening = this.song.boundaries[1];
    const pickup = this.startBeat === 0 && opening < full - 1e-6 ? opening : 0;
    return { unit, length: full - pickup };
  }
  get count() {
    if (!this.running || this.beat >= this.startBeat) return 0;
    return Math.ceil((this.startBeat - this.beat) / this.countInTiming.unit);
  }
  get score() {
    return accuracy(this.total);
  }
  audio() {
    if (!this.context) {
      const ctx = (this.context = output());
      this.master = ctx.createGain();
      this.master.connect(ctx.destination);
      this.wave = ctx.createPeriodicWave(
        new Float32Array(9),
        new Float32Array([0, 1, 0.43, 0.21, 0.12, 0.07, 0.04, 0.025, 0.018]),
      );
    }
    if (this.context.state !== "running") {
      void this.context.resume().catch(() => {
        this.error = "Allow sound for this site and press Play again.";
      });
      setTimeout(() => {
        if (this.context?.state !== "running" && this.running) {
          this.stop();
          this.error = "Playback was interrupted. Check Test sound in settings and try Play again.";
        }
      }, 1200);
    }
    return this.context;
  }
  mix() {
    const now = this.context?.currentTime ?? 0;
    this.master?.gain.setTargetAtTime(this.volume, now, 0.012);
    const n = this.parts.length;
    this.channels.forEach((gain, i) => {
      const silent = (this.muteGuide && i === this.part) || (this.muteVoices && (i < n || i === n + 2));
      const level = i === n + 2 ? this.accompanimentLevel : (this.levels[i] ?? 1);
      if (silent) gain.gain.setValueAtTime(0, now);
      else gain.gain.setTargetAtTime(level, now, 0.012);
    });
  }
  tone(channel: number, hz: number, start: number, length: number) {
    const ctx = this.context!,
      osc = ctx.createOscillator(),
      amp = ctx.createGain();
    const click = channel === this.parts.length;
    if (!click) osc.setPeriodicWave(this.wave!);
    osc.frequency.value = hz;
    osc.connect(amp).connect(this.channels[channel]);
    const end = start + length;
    amp.gain.setValueAtTime(0, start);
    amp.gain.linearRampToValueAtTime(click ? 0.13 : 0.23, start + Math.min(0.013, length / 4));
    amp.gain.exponentialRampToValueAtTime(click ? 0.001 : 0.077, end);
    amp.gain.linearRampToValueAtTime(0, end + 0.045);
    osc.start(start);
    osc.stop(end + 0.05);
  }
  // Schedule ahead against the audio clock. Rendering may run at any frame rate.
  schedule() {
    const ctx = this.context!,
      step = 60 / this.clock.bpm(this.startBeat);
    while (this.scheduled < this.last) {
      const b = this.scheduled,
        at = this.origin + (b < this.startBeat ? (b - this.startBeat) * step : this.elapsed(b));
      if (at > ctx.currentTime + 0.16) break;
      if (b < this.startBeat) {
        const { unit, length } = this.countInTiming;
        const first = b === this.startBeat - length;
        this.tone(this.parts.length, first ? 1450 : 950, at, 0.062);
        if (first) {
          // Leave room to breathe even in short measures.
          const cue = this.track[noteIndex(this.track, this.startBeat)];
          if (cue && cue.start < this.last)
            this.tone(this.parts.length + 1, frequency(tuned(cue)), at, Math.min(2 * unit, length / 2) * step);
        }
        this.scheduled = b + unit >= this.startBeat - 1e-7 ? this.startBeat : b + unit;
        continue;
      }
      const bar = barAt(this.song, b);
      // Anchor the metronome to the next downbeat for a partial opening bar.
      const [beats, denominator] = this.song.meters?.[bar] ?? this.song.meter;
      const start =
        bar === 0 ? Math.min(0, this.song.boundaries[1] - (beats * 4) / denominator) : this.song.boundaries[bar];
      const unit = 4 / denominator;
      const offset = (b - start) / unit;
      if (this.click && Math.abs(offset - Math.round(offset)) < 1e-7)
        this.tone(this.parts.length, offset < 1e-7 ? 1450 : 950, at, 0.062);
      let next = Math.min(this.song.boundaries[bar + 1], start + (Math.floor(offset + 1e-7) + 1) * unit);

      const scheduleTrack = (track: PlayedNote[], channel: number) => {
        let index = noteIndex(track, b);
        const n = track[index];
        if (!n) return;
        if (n.start <= b + 1e-7) {
          if (b === this.startBeat || Math.abs(b - n.start) < 1e-7) {
            const play = (midi: number, duration: number) => {
              const length = this.clock.time(Math.min(this.last, n.start + duration)) - this.clock.time(b);
              this.tone(channel, frequency(midi), at, length * 0.94);
            };
            if (n.tones)
              n.tones.forEach((tone, i) => {
                if (!tone.held || b === this.startBeat) play(i ? tone.midi : tuned(n), tone.duration);
              });
            else {
              play(tuned(n), n.duration);
              for (const extra of n.extra ?? []) play(extra.midi, n.duration);
            }
          }
          index++;
        }
        if (track[index]) next = Math.min(next, track[index].start);
      };
      this.song.tracks.forEach(scheduleTrack);
      for (const track of this.song.accompaniment) scheduleTrack(track, this.parts.length + 2);
      this.scheduled = next;
    }
  }
  play(count = false) {
    if (this.running) return;
    const ctx = this.audio();
    if (this.position >= this.last || this.position < this.first) this.seek(this.first);
    this.startBeat = this.position;
    const lead = count && this.countIn ? this.countInTiming.length : 0;
    this.beat = this.scheduled = this.startBeat - lead;
    this.origin = ctx.currentTime + 0.025 + (lead * 60) / this.clock.bpm(this.startBeat);
    this.channels = Array.from({ length: this.parts.length + 3 }, () => {
      const g = ctx.createGain();
      g.connect(this.master!);
      return g;
    });
    this.mix();
    this.completed = false;
    this.running = true;
    this.capture();
    this.schedule();
    this.timer = window.setInterval(() => this.schedule(), 40);
  }
  stop() {
    if (!this.running) return;
    clearInterval(this.timer);
    this.filter.flush();
    this.running = false;
    this.cents = null;
    this.recorder.stop?.();
    const duration = this.elapsed(this.position);
    if (duration > 0)
      this.take.segments.push({
        at: this.seconds,
        beat: this.startBeat,
        bpm: this.bpm,
        duration,
      });
    this.seconds += duration;
    this.beat = this.position;
    const old = this.channels;
    this.channels = [];
    old.forEach((g) => g.gain.setTargetAtTime(0, this.context!.currentTime, 0.006));
    setTimeout(() => old.forEach((g) => g.disconnect()), 60);
  }
  finish(keepMic = false) {
    this.stop();
    this.armed = false;
    if (this.autoMic && !keepMic) {
      this.autoMic = false;
      this.disconnect();
    }
    const clip = this.canSave && this.context ? this.recorder.render(this.context.sampleRate, this.seconds) : undefined;
    if (clip) {
      this.completed = true;
      this.take.recorded = true;
      this.take.score = {
        title: this.song.title,
        id: this.song.id,
        revision: this.song.revision,
        track: this.track.map((n) => {
          const { name, line } = notation(keyAt(this.song, n.bar)).spell(n);
          return { ...n, name, line };
        }),
        boundaries: this.song.boundaries,
        voices: this.song.voices,
        timing: { bpm: this.song.bpm, tempos: this.song.tempos },
      };
      this.save(
        {
          take: this.take,
          part: this.parts[this.part],
          seconds: Math.max(1, Math.round(this.seconds)),
          accuracy: this.score,
        },
        clip,
      );
    }
    this.recorder = new Recording();
    this.take = { segments: [], frames: [], recorded: false };
    this.seconds = 0;
  }
  select(i: number) {
    if (i === this.part) return;
    const resume = this.running;
    this.finish();
    this.reset();
    [this.levels[i], this.levels[this.part]] = [this.levels[this.part], this.levels[i]];
    this.part = i;
    if (resume) this.play();
  }
  reset() {
    this.completed = false;
    this.scores = [];
    this.total = empty();
    this.cents = null;
  }
  seek(beat: number) {
    const resume = this.running;
    if (!this.seconds && !resume && !this.take.frames.length) this.reset();
    this.stop();
    this.beat = this.startBeat = Math.min(this.last, Math.max(this.first, beat));
    if (resume && this.position < this.last) this.play();
    else if (resume && this.armed) this.finish();
  }
  restart() {
    this.finish();
    this.reset();
    this.seek(this.first);
  }
  toggle() {
    if (this.pending || this.preparing) return;
    if (this.armed) this.finish();
    else if (this.running) this.stop();
    else {
      if (this.position >= this.last) this.restart();
      this.play(this.position === this.first);
    }
  }
  disconnect() {
    if (this.armed) this.finish();
    if (this.muteGuide && this.running) this.stop();
    this.filter.flush();
    this.recorder.stop?.();
    this.micRequest++;
    this.pending = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = undefined;
    this.analyser = undefined;
    this.level = 0;
    this.midi = this.cents = null;
  }
  async mic() {
    if (this.stream) return this.disconnect();
    await this.openInput(this.inputId);
  }
  async chooseInput(id: string) {
    if (this.pending || this.recording) return false;
    if (this.stream) return this.openInput(id);
    this.inputId = id;
    this.error = "";
    return true;
  }
  private async openInput(id: string) {
    const request = ++this.micRequest;
    this.pending = true;
    this.error = "";
    let stream: MediaStream | undefined;
    try {
      const ctx = this.audio();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(id && { deviceId: { exact: id } }),
          echoCancellation: false,
          autoGainControl: false,
          noiseSuppression: false,
        },
      });
      if (request !== this.micRequest || this.recording) return false;
      const analyser = ctx.createAnalyser();
      this.pitch = new LivePitch(ctx.sampleRate);
      analyser.fftSize = this.pitch.samples.length;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const previous = this.stream;
      stream.getAudioTracks()[0].onended = () => {
        if (this.stream === stream) {
          this.stop();
          this.disconnect();
          this.error = "Microphone disconnected. Playback paused. Choose a microphone to continue.";
        }
      };
      this.stream = stream;
      this.analyser = analyser;
      this.inputId = id;
      previous?.getTracks().forEach((track) => track.stop());
      return true;
    } catch {
      if (request === this.micRequest)
        this.error = this.stream
          ? "Could not switch microphones. Your previous microphone is still active."
          : "Microphone unavailable. Allow microphone access or choose another input in Practice settings.";
      return false;
    } finally {
      if (stream && this.stream !== stream) stream.getTracks().forEach((track) => track.stop());
      if (request === this.micRequest) this.pending = false;
    }
  }
  tick() {
    const ctx = this.context;
    if (!ctx) return;
    if (this.running) {
      this.beat = Math.min(this.last, Math.max(this.beat, this.positionAt(ctx.currentTime - this.origin)));
      // Keep collecting the delayed last syllable before finalizing the take.
      const tail =
        this.stream && (!this.loop || this.passage)
          ? this.offset / 1000 + this.pitch.samples.length / (2 * ctx.sampleRate) + 0.035
          : 0;
      const endTime = this.origin + this.elapsed(this.last);
      if (this.beat >= this.last && ctx.currentTime >= endTime + tail) {
        const recording = this.armed;
        this.finish(this.loop);
        this.onPass?.();
        if (this.loop) {
          this.armed = recording;
          this.reset();
          this.seek(this.first);
          this.play();
        }
      }
    }
    if (!this.analyser || ctx.currentTime - this.lastSample < 0.03) return;
    this.lastSample = ctx.currentTime;
    this.midi = this.pitch.read(this.analyser, ctx.sampleRate, ctx.currentTime);
    this.level = this.pitch.level;
    this.onPitch?.(this.midi, ctx.currentTime);
    if (!this.running) return;
    // The pitch estimate describes the centre of the analyser window.
    const elapsed =
      ctx.currentTime - this.origin - this.offset / 1000 - this.pitch.samples.length / (2 * ctx.sampleRate);
    const b = this.positionAt(elapsed);
    const i = noteIndex(this.track, b),
      note = this.track[i];
    this.cents = null;
    if (this.midi === null || !note || b < note.start || b < this.startBeat || b >= this.last) return;
    const t = this.seconds + elapsed;
    const frame = matchSplit(note, [t, Math.round(100 * (this.midi - tuned(note)))]);
    this.cents = frame[1];
    // Leave a usable centre even on short notes.
    const onset = Math.min(0.09, note.duration * 0.25);
    const release = Math.min(0.04, note.duration * 0.12);
    if (b - note.start < onset || note.start + note.duration - b < release) return;
    if (t <= (this.take.frames.at(-1)?.[0] ?? -1)) return;
    this.cents = this.filter.push(i, frame);
    this.midi = tuned(note) + ((frame[2] ?? 0) + this.cents) / 100;
  }
}
