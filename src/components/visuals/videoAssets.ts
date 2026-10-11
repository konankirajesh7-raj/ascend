/**
 * P2-06 — loading strategy for the four PixVerse clips.
 *
 * File names here are the contract with `scripts/pixverse/postprocess.mjs`:
 * that script writes `<name>.webm`, `<name>.mp4`, `<name>-mobile.webm` and
 * `<name>-poster.jpg` into `public/videos/` for every entry in
 * `scripts/pixverse/prompts.json`.
 *
 * Every asset is optional. `fallbackGradient` is what the zone looks like when
 * the file has not been generated yet, when it fails to load, or when the
 * visitor has asked for reduced motion — so the app never depends on them.
 */

export type VideoAssetKey = 'hero' | 'dashboardAmbient' | 'celebration' | 'coachAmbient';

export interface VideoAsset {
  /** Primary VP9 source. */
  webm: string;
  /** H.264 fallback for browsers without VP9. */
  mp4: string;
  /** 640px-wide variant served to phones. */
  mobileWebm: string;
  /** Poster frame, shown before playback and whenever the video does not load. */
  poster: string;
  /** `eager` starts loading immediately; `lazy` waits until the layer scrolls near the viewport. */
  priority: 'eager' | 'lazy';
  /** Painted under the video, and used alone when there is no video. */
  fallbackGradient: string;
  /**
   * True once `scripts/pixverse/postprocess.mjs` has written this clip's files
   * into public/videos/. Until then the video element is not rendered at all,
   * so visitors do not request (and 404 on) files that do not exist.
   */
  generated: boolean;
}

function variants(name: string) {
  return {
    webm: `/videos/${name}.webm`,
    mp4: `/videos/${name}.mp4`,
    mobileWebm: `/videos/${name}-mobile.webm`,
    poster: `/videos/${name}-poster.jpg`,
  };
}

export const VIDEO_ASSETS: Record<VideoAssetKey, VideoAsset> = {
  // P2-01 — landing hero, the one asset worth loading up front.
  hero: {
    ...variants('hero'),
    priority: 'eager',
    generated: false,
    fallbackGradient:
      'radial-gradient(circle at 50% 35%, color-mix(in srgb, var(--primary) 16%, transparent), transparent 42%), var(--bg)',
  },
  // P2-02 — dashboard shell, behind the dot grid.
  dashboardAmbient: {
    ...variants('dashboard-ambient'),
    priority: 'lazy',
    generated: false,
    fallbackGradient:
      'radial-gradient(circle at 20% 15%, color-mix(in srgb, var(--accent) 10%, transparent), transparent 45%), radial-gradient(circle at 85% 80%, color-mix(in srgb, var(--gold) 8%, transparent), transparent 40%), var(--bg)',
  },
  // P2-03 — square celebration burst, only ever mounted for a few seconds.
  celebration: {
    ...variants('celebration'),
    priority: 'lazy',
    generated: false,
    fallbackGradient:
      'radial-gradient(circle at 50% 50%, color-mix(in srgb, var(--gold) 28%, transparent), color-mix(in srgb, var(--accent) 12%, transparent) 38%, transparent 60%)',
  },
  // P2-04 — AI coach ambient layer, mint and pink rather than landing violet.
  coachAmbient: {
    ...variants('coach-ambient'),
    priority: 'lazy',
    generated: false,
    fallbackGradient:
      'radial-gradient(circle at 25% 20%, color-mix(in srgb, var(--primary) 12%, transparent), transparent 45%), radial-gradient(circle at 80% 75%, color-mix(in srgb, var(--info) 10%, transparent), transparent 42%), var(--bg)',
  },
};
