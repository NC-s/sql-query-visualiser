# Architecture

## From settings to evidence

1. `src/scenarios.js` defines the supported filters, distributions, guided steps and URL format. Query parameters must match a finite set of accepted values.
2. `src/engine.js` generates the synthetic heap and caches sorted arrays for each key and coverage combination. Changing the dataset discards the previous cache.
3. Each query scans the heap once, then executes both indexed alternatives independently. A pinned design adds one reference run using the current data and predicates. Each index run removes matching IDs from its own copy of the scan result set. Both duplicates and omissions fail equivalence.
4. `src/app.js` presents the comparison, plan, page maps, result table and maintenance estimate. It synchronises the locale, scenario, selected view and pin in the URL, without local storage or network requests.
5. `src/sql.js` emits a self-contained SQL Server batch. Its public entry point checks every parameter again before interpolation.

`scripts/build.cjs` combines these sources with `src/layout.html` and `src/styles.css` to produce a standalone `index.html`. The same builder writes `sql/verify.sql` from the default query. The generated files contain no machine-specific paths or timestamps.

## Data and access paths

The seed is 20261225. Each order uses two integer draws from a 32-bit linear congruential generator. The first chooses among six branches. The second picks a total from HK$1 to HK$999. The SQL batch reproduces the steps with bigint arithmetic. The six weights of the retail profile are 30, 24, 17, 14, 10 and 5 percent. The busy profile places about 70 percent in Mong Kok. Uniform weighting gives each branch an equal chance.

Each page holds 128 entries. A binary search locates the lower bound when the leftmost key has a usable condition. A leading branch equality can extend into a total range. A total range at the front ends the searchable prefix. A subsequent branch check can still remove entries.

A covering design carries both filters and the projected order ID. A key-only design first evaluates available predicates, then visits the heap to retrieve missing fields. The plan displays rejected rows at the stage that discarded them. These invariants are checked in tests.

- Candidate entries equal rows removed before lookup, rows removed after lookup and returned rows combined.
- For a key-only index, lookups equal returned rows plus post-lookup removals.
- Total distinct index-path pages equal the number of different index pages plus the number of different heap pages. Repeated reads of one page within a plan count once.
- A page visited only to locate a boundary appears as a probe. A later range hit replaces the probe colour.

## Verification

The model tests cover the three dataset sizes, three distribution profiles, four key arrangements, seven branch settings and three minimums, totalling 756 combinations. Each combination verifies both index variants against the independent scan. Additional cases cover guided presets, pinning, maintenance, SQL content and integer arithmetic.

The browser suite launches Chromium against the local standalone file. It checks seeded totals, the missing-filter regression, both locales, sharing, copy fallback, keyboard inspection, reduced motion, paginated results, dataset controls, write costs, and overflow at twelve widths from 320 to 1,440 pixels. Any external browser request fails the run.
