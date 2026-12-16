/**
 * How fast table animations run. They follow the bot speed setting:
 * Slow plays them a little slower, Fast quicker, and Instant turns them off.
 */
export function speedFactor(botDelayMs: number): number {
  if (botDelayMs <= 0) return 0;
  if (botDelayMs >= 1400) return 1.3;
  if (botDelayMs <= 350) return 0.6;
  return 1;
}

/** Called whenever the bot speed changes. CSS reads data-anim / --anim, JS reads animFactor(). */
export function applyAnimSpeed(botDelayMs: number) {
  const f = speedFactor(botDelayMs);
  const html = document.documentElement;
  html.dataset.anim = String(f);
  html.style.setProperty('--anim', String(f || 0.001));
}

export function animFactor(): number {
  const v = Number(document.documentElement.dataset.anim);
  return Number.isFinite(v) && document.documentElement.dataset.anim !== undefined ? v : 1;
}

/** Ms scaled by the current speed (0 when animations are off). */
export const ms = (base: number) => Math.round(base * animFactor());
