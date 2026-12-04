import { sectorCenterToEwkt } from "../src/lib/geo.ts";

function assertEquals(actual: unknown, expected: unknown, message: string) {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${String(expected)}, received ${String(actual)}`);
  }
}

function pointWkb(longitude: number, latitude: number, withSrid = false) {
  const bytes = new Uint8Array(withSrid ? 25 : 21);
  const view = new DataView(bytes.buffer);
  bytes[0] = 1;
  view.setUint32(1, withSrid ? 0x20000001 : 1, true);
  let offset = 5;
  if (withSrid) {
    view.setUint32(offset, 4326, true);
    offset += 4;
  }
  view.setFloat64(offset, longitude, true);
  view.setFloat64(offset + 8, latitude, true);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.test("converts GeoJSON Point coordinates in longitude/latitude order", () => {
  assertEquals(
    sectorCenterToEwkt({ type: "Point", coordinates: [-69.9312, 18.4861] }),
    "SRID=4326;POINT(-69.9312 18.4861)",
    "GeoJSON point",
  );
});

Deno.test("converts EWKT and case-insensitive WKT Point strings", () => {
  assertEquals(
    sectorCenterToEwkt("SRID=4326;POINT(-69.9312 18.4861)"),
    "SRID=4326;POINT(-69.9312 18.4861)",
    "EWKT point",
  );
  assertEquals(
    sectorCenterToEwkt(" point ( -69.9 18.4 ) "),
    "SRID=4326;POINT(-69.9 18.4)",
    "WKT point",
  );
});

Deno.test("converts little-endian WKB and EWKB with SRID 4326", () => {
  assertEquals(
    sectorCenterToEwkt(pointWkb(-69.9312, 18.4861)),
    "SRID=4326;POINT(-69.9312 18.4861)",
    "WKB point",
  );
  assertEquals(
    sectorCenterToEwkt(`\\x${pointWkb(-69.9312, 18.4861, true)}`),
    "SRID=4326;POINT(-69.9312 18.4861)",
    "EWKB point",
  );
});

Deno.test("rejects malformed, unsupported and out-of-range coordinates", () => {
  for (const value of [
    null,
    42,
    {},
    { type: "LineString", coordinates: [[0, 0], [1, 1]] },
    { type: "Point", coordinates: [181, 0] },
    { type: "Point", coordinates: [-69, 91] },
    "POINT(181 0)",
    "not-a-geometry",
    "0101000000",
    `\\x${pointWkb(-69, 18, true).slice(0, 42)}`,
  ]) {
    assertEquals(sectorCenterToEwkt(value), null, `invalid geometry ${String(value)}`);
  }
});

Deno.test("rejects EWKB with an unexpected SRID", () => {
  const bytes = new Uint8Array(25);
  const view = new DataView(bytes.buffer);
  bytes[0] = 1;
  view.setUint32(1, 0x20000001, true);
  view.setUint32(5, 3857, true);
  view.setFloat64(9, -69.9, true);
  view.setFloat64(17, 18.4, true);
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  assertEquals(sectorCenterToEwkt(hex), null, "unexpected SRID");
});
