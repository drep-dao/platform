// Shared meeting-time helpers. The recurring meeting's HH:MM is a wall-clock time in a named IANA
// timezone (e.g. Europe/Prague), so turning it into an absolute instant must go through that zone —
// never the viewer's local zone — or a viewer elsewhere sees the wrong hour. Used by the landing
// countdown and the calendar so both surfaces show the same real moment.

// Offset (ms) of an IANA timezone relative to UTC at a given instant — the standard
// "format in the zone, reparse as local, take the difference" trick (no tz library).
export function tzOffsetMs(tz: string, at: Date): number {
  const utc = new Date(at.toLocaleString('en-US', { timeZone: 'UTC' }));
  const loc = new Date(at.toLocaleString('en-US', { timeZone: tz }));
  return loc.getTime() - utc.getTime();
}

// UTC epoch (ms) of the instant whose wall-clock time in `tz` is y-mo(0-based)-d h:mi.
export function zonedToUtc(y: number, mo: number, d: number, h: number, mi: number, tz: string): number {
  const guess = Date.UTC(y, mo, d, h, mi, 0);
  const off = tzOffsetMs(tz, new Date(guess));
  // One refinement so occurrences right at a DST boundary land on the correct instant.
  return guess - tzOffsetMs(tz, new Date(guess - off));
}
