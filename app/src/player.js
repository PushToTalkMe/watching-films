// Keeps the local <video> aligned with the room's shared playback state.

const HARD_SEEK = 1.0; // s — larger drift → jump
const SOFT_DRIFT = 0.2; // s — larger drift → nudge playbackRate
const PAUSED_DRIFT = 0.3; // s — when paused, align exactly beyond this

export class SyncPlayer extends EventTarget {
  constructor(video, net) {
    super();
    this.video = video;
    this.net = net;
    this.pb = { src: null, playing: false, pos: 0, at: 0 };
    this.blocked = false; // autoplay blocked by the browser
    setInterval(() => this.tick(), 500);
    video.addEventListener('loadedmetadata', () => this.tick());
    video.addEventListener('canplay', () => this.tick());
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
      if (playback.src) {
        this.video.src = playback.src;
        this.video.load();
      } else {
        this.video.removeAttribute('src');
        this.video.load();
      }
    }
    this.tick();
  }

  unlock() {
    this.blocked = false;
    this.tick();
  }

  tick() {
    const v = this.video;
    if (!this.pb.src || v.readyState < 1) return; // no metadata yet

    const target = this.expected();

    if (this.pb.playing) {
      if (v.paused && !this.blocked) {
        v.currentTime = target;
        v.play().catch((err) => {
          if (err.name === 'NotAllowedError') {
            this.blocked = true;
            this.#emit('blocked');
          }
        });
        return;
      }
      if (v.readyState < 3) return; // buffering — don't fight it
      const diff = v.currentTime - target;
      if (Math.abs(diff) > HARD_SEEK) {
        v.currentTime = target;
        v.playbackRate = 1;
      } else if (Math.abs(diff) > SOFT_DRIFT) {
        v.playbackRate = diff > 0 ? 0.95 : 1.05;
      } else {
        v.playbackRate = 1;
      }
    } else {
      if (!v.paused) v.pause();
      v.playbackRate = 1;
      if (Math.abs(v.currentTime - target) > PAUSED_DRIFT) v.currentTime = target;
    }
  }

  #emit(type) {
    this.dispatchEvent(new Event(type));
  }
}
