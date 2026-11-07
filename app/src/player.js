// Keeps the local <video> aligned with the room's shared playback state.
//
// Priority: smooth playback over perfect sync. A drift of up to SYNC_TOLERANCE seconds is
// left alone — no speed tricks (each playbackRate change makes Safari on iPhone stutter) and
// no seeks (each seek rebuffers). Only a larger drift is fixed, by one jump.
//
// Seeking into a part of the file that isn't downloaded yet stalls playback while the room's
// timeline keeps moving; seeking again would land in undownloaded data again — an endless
// "seek → buffer → behind → seek" loop. So jumps are rare (cooldown), never issued while a seek
// is in progress, and aim ahead by the measured load time. If such a jump still didn't land
// within tolerance, further ones are suspended for a growing period (15 s → … → 2 min).

const SYNC_TOLERANCE = 3; // s — drift that is simply accepted
const PAUSED_DRIFT = 0.3; // s — while paused, align exactly (nothing plays, so it's free)
const SEEK_COOLDOWN_MS = 5000; // at most one corrective jump per 5 s
const LOAD_TIME_INIT = 1.5; // s — initial guess of "seek until playable"
const LOAD_TIME_MIN = 0.3;
const LOAD_TIME_MAX = 15;
const SUSPEND_FIRST_MS = 15_000; // after a jump that didn't help
const SUSPEND_MAX_MS = 120_000;

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export class SyncPlayer extends EventTarget {
  constructor(video, net) {
    super();
    this.video = video;
    this.net = net;
    this.pb = { src: null, playing: false, pos: 0, at: 0 };
    this.blocked = false; // autoplay blocked by the browser
    this.playPending = false; // a play() call hasn't settled yet
    this.lastSeekAt = 0;
    this.loadStartedAt = 0; // set when a seek had to download data
    this.loadTime = LOAD_TIME_INIT; // measured: seek into undownloaded data → playable
    this.loadingSeek = false; // a seek into undownloaded data is waiting for its verdict
    this.suspendMs = 0; // current suspension length for such seeks (0 = not suspended)
    this.suspendUntil = 0;
    setInterval(() => this.tick(), 500);
    video.addEventListener('loadedmetadata', () => this.tick());
    video.addEventListener('canplay', () => {
      if (this.loadStartedAt) {
        const took = (performance.now() - this.loadStartedAt) / 1000;
        this.loadTime = clamp(0.6 * this.loadTime + 0.4 * took, LOAD_TIME_MIN, LOAD_TIME_MAX);
        this.loadStartedAt = 0;
      }
      this.tick();
    });
    video.addEventListener('seeked', () => this.tick());
  }

  /** Expected position (s) right now, per room state. */
  expected() {
    const { playing, pos, at } = this.pb;
    let t = playing ? pos + (this.net.serverNow() - at) / 1000 : pos;
    const d = this.video.duration;
    if (Number.isFinite(d)) t = Math.min(t, d);
    return Math.max(0, t);
  }

  apply(playback) {
    const srcChanged = playback.src !== this.pb.src;
    this.pb = { ...playback };
    if (srcChanged) {
      this.loadStartedAt = 0;
      this.playPending = false;
      if (playback.src) {
        this.video.src = playback.src;
        this.video.load();
      } else {
        this.video.removeAttribute('src');
        this.video.load();
      }
    }
    // A command from the room (seek / pause / play) is always followed right away.
    this.lastSeekAt = 0;
    this.suspendUntil = 0;
    this.tick();
  }

  unlock() {
    this.blocked = false;
    this.tick();
  }

  /** True if `t` is inside downloaded data (with a little margin to actually play). */
  #isBuffered(t) {
    const b = this.video.buffered;
    for (let i = 0; i < b.length; i++) if (b.start(i) <= t && t <= b.end(i) - 0.5) return true;
    return false;
  }

  /**
   * Jumps to the room's position. While playing, a jump into undownloaded data aims ahead
   * by the expected load time, so playback resumes where the room will be by then.
   */
  #seekTo(target) {
    const v = this.video;
    let pos = target;
    if (!this.#isBuffered(target)) {
      if (this.pb.playing) {
        pos = target + this.loadTime;
        this.loadingSeek = true;
      }
      this.loadStartedAt = performance.now();
    }
    const d = v.duration;
    if (Number.isFinite(d)) pos = Math.min(pos, Math.max(0, d - 0.1));
    v.currentTime = Math.max(0, pos);
    this.lastSeekAt = performance.now();
  }

  /** May we jump to `target` now? Jumps within downloaded data are cheap and always fine. */
  #canSeek(target) {
    const now = performance.now();
    if (now - this.lastSeekAt <= SEEK_COOLDOWN_MS) return false;
    return this.#isBuffered(target) || now >= this.suspendUntil;
  }

  /** Verdict on the last jump into undownloaded data, once playback can continue. */
  #judgeLoadingSeek(diff) {
    if (!this.loadingSeek) return;
    this.loadingSeek = false;
    if (Math.abs(diff) > SYNC_TOLERANCE) {
      // Loading took longer than we aimed ahead: jumping again would only restart it.
      this.suspendMs = this.suspendMs ? Math.min(this.suspendMs * 2, SUSPEND_MAX_MS) : SUSPEND_FIRST_MS;
      this.suspendUntil = performance.now() + this.suspendMs;
    }
  }

  #play() {
    if (this.playPending) return;
    this.playPending = true;
    this.video
      .play()
      .catch((err) => {
        if (err.name === 'NotAllowedError') {
          this.blocked = true;
          this.#emit('blocked');
        }
      })
      .finally(() => {
        this.playPending = false;
      });
  }

  tick() {
    const v = this.video;
    if (!this.pb.src || v.readyState < 1) return; // no metadata yet
    if (v.seeking) return; // let the current seek finish first
    if (v.playbackRate !== 1) v.playbackRate = 1; // never changed on purpose; reset if it was

    const target = this.expected();
    const diff = v.currentTime - target; // > 0: ahead of the room, < 0: behind

    if (!this.pb.playing) {
      if (!v.paused) v.pause();
      if (Math.abs(diff) > PAUSED_DRIFT) this.#seekTo(target);
      return;
    }

    if (v.paused) {
      if (this.blocked) return;
      // Starting / resuming: jump only if far off, then play.
      if (Math.abs(diff) > SYNC_TOLERANCE && this.#canSeek(target)) this.#seekTo(target);
      this.#play();
      return;
    }

    if (v.readyState < 3) return; // buffering — jumping now would only restart the download

    this.#judgeLoadingSeek(diff);
    if (Math.abs(diff) <= SYNC_TOLERANCE) {
      this.suspendMs = 0; // within tolerance: forget past failures
      return;
    }
    if (this.#canSeek(target)) this.#seekTo(target);
  }

  #emit(type) {
    this.dispatchEvent(new Event(type));
  }
}
