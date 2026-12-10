/**
 * Stroke widths shared by line icons drawn on a 24-unit viewBox, so inline
 * SVG icons and Lucide icons keep one weight. The house lint rule
 * `stroke-width-token` asks for a named width like these.
 */

/** Lucide's default weight. */
export const ICON_STROKE = 2

/** Small check, cross and similar marks that need to read at 14px. */
export const ICON_STROKE_BOLD = 3
