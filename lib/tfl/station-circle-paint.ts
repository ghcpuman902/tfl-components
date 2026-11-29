/**
 * Tube interchange / station circle colours, matching TfL Go:
 * light mode is a white disc with a black ring; dark mode is a black disc
 * with a white ring. Geometry (radius and ring width) lives in
 * map-marker-geometry.ts and is unchanged.
 */
export const stationCircleColors = (dark: boolean) =>
  dark
    ? { fill: "#000000", stroke: "#ffffff" }
    : { fill: "#ffffff", stroke: "#000000" }
