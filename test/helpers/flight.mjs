// Builds pages shaped like OnTheSnow's: a Next.js "flight" payload split
// across self.__next_f.push([1, "..."]) script calls.

export function page(payload, chunkSize = 50) {
  let scripts = '<script>self.__next_f.push([0])</script>';
  for (let i = 0; i < payload.length; i += chunkSize) {
    scripts += `<script>self.__next_f.push([1,${JSON.stringify(payload.slice(i, i + chunkSize))}])</script>`;
  }
  return `<html><body>${scripts}</body></html>`;
}

export const row = (id, value) => `${id}:${JSON.stringify(value)}\n`;
export const textRow = (id, text) => `${id}:T${Buffer.byteLength(text).toString(16)},${text}`;

export const report = (overrides = {}) => ({
  snowconeUuid: 'uuid',
  slug: 'snowbird',
  updatedAt: '2026-12-20T13:00:00Z',
  snow: { base: 100, middle: null, summit: 254, last24: 0, last48: 5.08, last72: 12.7 },
  lifts: { open: 8, total: 10 },
  runs: { open: 90, total: 140 },
  status: { openFlag: 1, openingDate: '2026-11-27', closingDate: '2027-05-25' },
  recent: [{ date: '2026-12-20', snow: 25.4 }, { date: '2026-12-19', snow: null }],
  ...overrides,
});
