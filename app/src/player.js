// Keeps the local <video> aligned with the room's shared playback state.
//
// The hard part is a slow network: seeking into a part of the file that isn't downloaded
// yet stalls playback while the room's timeline keeps moving. Seeking again at that point
// lands in undownloaded data again — an endless "seek → buffer → behind → seek" loop.
// So: small drift is corrected by playback speed, seeks are rare (cooldown), never issued
// while a seek is in progress, and aim ahead by the measured time it takes to load.

const PAUSED_DRIFT = 0.3; // s — paused: align exactly beyond this
const SOFT_DRIFT = 0.15; // s — playing: adjust speed beyond this
const HARD_SEEK = 3; // s — playing: jump only beyond this
const RATE_GAIN = 0.3; // speed change per second of drift (error halves in ~2 s)
const MIN_RATE_DELTA = 0.03;
const MAX_RATE_DELTA = 0.2; // ±20 %, pitch is preserved by the browser
const SEEK_COOLDOWN_MS = 5000; // at most one corrective seek per 5 s
const LOAD_TIME_INIT = 1.5; // s — initial guess of "seek until playable"
const LOAD_TIME_MIN = 0.3;
const LOAD_TIME_MAX = 8;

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
      this.lastSeekAt = 0;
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
    // A command from the room (seek / pause / play) may correct right away.
    this.lastSeekAt = 0;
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
      if (this.pb.playing) pos = target + this.loadTime;
      this.loadStartedAt = performance.now();
    }
    const d = v.duration;
    if (Number.isFinite(d)) pos = Math.min(pos, Math.max(0, d - 0.1));
    v.currentTime = Math.max(0, pos);
    v.playbackRate = 1;
    this.lastSeekAt = performance.now();
  }

  #canSeek() {
    return performance.now() - this.lastSeekAt > SEEK_COOLDOWN_MS;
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

    const target = this.expected();
    const diff = v.currentTime - target; // > 0: ahead of the room, < 0: behind

    if (!this.pb.playing) {
      if (!v.paused) v.pause();
      v.playbackRate = 1;
      if (Math.abs(diff) > PAUSED_DRIFT) this.#seekTo(target);
      return;
    }

    if (v.paused) {
      if (this.blocked) return;
      // Starting / resuming: line up first (cheap if the data is there), then play once.
      if (Math.abs(diff) > SOFT_DRIFT && (this.#isBuffered(target) || this.#canSeek())) this.#seekTo(target);
      this.#play();
      return;
    }

    if (v.readyState < 3) return; // buffering — seeking now would only restart the download

    if (Math.abs(diff) > HARD_SEEK && this.#canSeek()) {
      this.#seekTo(target);
    } else if (Math.abs(diff) > SOFT_DRIFT) {
      const delta = clamp(-diff * RATE_GAIN, -MAX_RATE_DELTA, MAX_RATE_DELTA);
      v.playbackRate = 1 + (Math.abs(delta) < MIN_RATE_DELTA ? Math.sign(delta) * MIN_RATE_DELTA : delta);
    } else {
      v.playbackRate = 1;
    }
  }

  #emit(type) {
    this.dispatchEvent(new Event(type));
  }
}
