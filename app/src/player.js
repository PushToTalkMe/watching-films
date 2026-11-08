// Keeps the local <video> aligned with the room's shared playback state.
//
// Priority: smooth playback over perfect sync. A drift of up to SYNC_TOLERANCE seconds is
// left alone — no speed tricks (each playbackRate change makes Safari on iPhone stutter) and
// no seeks (each seek rebuffers). Only a larger drift is fixed.
//
// Catching up into a part of the file that isn't downloaded yet ("jump and hold"): we jump
// LEAD seconds *ahead* of the room and stay paused there while the browser downloads. When
// the room's timeline reaches our frame we start playing — in sync, with LEAD seconds of
// data already buffered. Before, we jumped right to the room and started playing at once:
// on a slow link that meant "jump → buffer → behind again → jump", the endless loading with
// time skips. LEAD adapts to the measured load time, so a slow connection gets a bigger head
// start instead of a loop.

const SYNC_TOLERANCE = 3; // s — drift that is simply accepted
const PAUSED_DRIFT = 0.3; // s — while paused, align exactly (nothing plays, so it's free)
const SEEK_COOLDOWN_MS = 4000; // at most one corrective jump per 4 s
const STALL_MS = 6000; // stuck loading this long while far behind → jump and hold
const LOAD_TIME_INIT = 2; // s — initial guess of "jump → enough data to play"
const LOAD_TIME_MAX = 30;
const LEAD_MIN = 6; // s — head start of a jump into undownloaded data
const LEAD_MAX = 45;
const READY_AHEAD = 2; // s — buffered ahead of the frame to count as "loaded"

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
    this.loadTime = LOAD_TIME_INIT; // measured: jump into undownloaded data → playable
    this.holding = false; // jumped ahead, paused, waiting for the room to arrive
    this.holdStartedAt = 0;
    this.holdLoaded = false; // the data at the hold point has arrived
    this.stallSince = 0;
    setInterval(() => this.tick(), 500);
    for (const ev of ['loadedmetadata', 'canplay', 'seeked', 'progress']) video.addEventListener(ev, () => this.tick());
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
      this.playPending = false;
      this.#setHolding(false);
      if (playback.src) {
        this.video.src = playback.src;
        this.video.load();
      } else {
        this.video.removeAttribute('src');
        this.video.load();
      }
    }
    if (!playback.playing) this.#setHolding(false);
    // A command from the room (seek / pause / play) is always followed right away.
    this.lastSeekAt = 0;
    this.tick();
  }

  unlock() {
    this.blocked = false;
    this.tick();
  }

  /** Seconds of downloaded data from `t` onward (0 if `t` isn't downloaded). */
  #bufferedAhead(t) {
    const b = this.video.buffered;
    for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.05 && t < b.end(i)) return b.end(i) - t;
    return 0;
  }

  #isBuffered(t) {
    return this.#bufferedAhead(t) >= 0.5;
  }

  #lead() {
    return clamp(this.loadTime * 1.5 + 3, LEAD_MIN, LEAD_MAX);
  }

  #setHolding(on) {
    if (this.holding === on) return;
    this.holding = on;
    this.#emit(on ? 'hold' : 'release');
  }

  #seek(pos) {
    const v = this.video;
    const d = v.duration;
    if (Number.isFinite(d)) pos = Math.min(pos, Math.max(0, d - 0.1));
    v.currentTime = Math.max(0, pos);
    this.lastSeekAt = performance.now();
    this.stallSince = 0;
  }

  /** Fixes a big drift: a cheap jump inside downloaded data, or "jump ahead and hold". */
  #catchUp(target) {
    if (this.#isBuffered(target) || !this.pb.playing) return this.#seek(target);
    if (!this.video.paused) this.video.pause();
    this.#setHolding(true);
    this.holdStartedAt = performance.now();
    this.holdLoaded = false;
    this.#seek(target + this.#lead());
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

  /** While holding: paused at a point ahead of the room, letting the download run. */
  #tickHold(target) {
    const v = this.video;
    if (!v.paused) v.pause();
    const ahead = this.#bufferedAhead(v.currentTime);
    if (!this.holdLoaded && ahead >= READY_AHEAD) {
      this.holdLoaded = true;
      const took = (performance.now() - this.holdStartedAt) / 1000;
      this.loadTime = clamp(0.5 * this.loadTime + 0.5 * took, 0.5, LOAD_TIME_MAX);
    }
    const wait = v.currentTime - target; // > 0: the room hasn't reached us yet
    if (wait > 0.15) return;
    if (this.holdLoaded || ahead >= READY_AHEAD) {
      this.#setHolding(false);
      if (wait < -SYNC_TOLERANCE) this.#seek(target); // overshot a little, but the data is here
      if (!this.blocked) this.#play();
      return;
    }
    // The room passed us before the data came: the link is slower than we guessed.
    if (wait < -SYNC_TOLERANCE) {
      this.loadTime = clamp(Math.max(this.loadTime * 2, (performance.now() - this.holdStartedAt) / 1000), 0.5, LOAD_TIME_MAX);
      this.#catchUp(target);
    }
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
      if (Math.abs(diff) > PAUSED_DRIFT) this.#seek(target);
      return;
    }

    if (this.holding) return this.#tickHold(target);

    if (v.paused) {
      if (this.blocked) return;
      // Starting / resuming: if far off, catch up (it plays on its own once in place).
      if (Math.abs(diff) > SYNC_TOLERANCE) return this.#catchUp(target);
      this.#play();
      return;
    }

    if (v.readyState < 3) {
      // Stuck loading. Short stalls are waited out; a long one while far behind means the
      // download can't keep up from here — jump ahead and let it buffer.
      const now = performance.now();
      if (!this.stallSince) this.stallSince = now;
      if (now - this.stallSince > STALL_MS && diff < -SYNC_TOLERANCE && this.#canSeek()) this.#catchUp(target);
      return;
    }
    this.stallSince = 0;

    if (Math.abs(diff) > SYNC_TOLERANCE && this.#canSeek()) this.#catchUp(target);
  }

  #emit(type) {
    this.dispatchEvent(new Event(type));
  }
}
