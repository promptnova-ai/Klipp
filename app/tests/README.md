# Klipp app utility regression tests

These tests use Deno so the small, dependency-free utilities can be exercised without adding a test framework to the Expo runtime.

Run from the repository root:

```bash
deno test --allow-read=app/src/global.css app/tests/geo_test.ts app/tests/format_test.ts app/tests/brand_test.ts
```

Coverage:
- GeoJSON, WKT, WKB and EWKB point parsing, including malformed and out-of-range coordinates.
- DOP formatting and business date formatting in the Santo Domingo time zone.
- WCAG AA contrast for role accents and semantic status text.
- Minimum interactive target size.
- Consistency between canonical TypeScript brand tokens and the web CSS variables.

The tests are intentionally outside `app/src` and excluded from the Expo TypeScript app compilation; GitHub Actions executes them in the Deno job.
