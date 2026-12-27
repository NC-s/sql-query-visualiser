# Architecture

## From settings to evidence

1. `src/scenarios.js` defines the supported filters, distributions, guided steps and URL format. Query parameters must match a finite set of accepted values.
2. `src/engine.js` generates the synthetic heap and caches sorted arrays for each key and coverage combination. Changing the dataset discards the previous cache.
3. Each query scans the heap once, then executes both indexed alternatives independently. A pinned design adds one reference run using the current data and predicates. Each index run removes matching IDs from its own copy of the scan result set. Both duplicates and omissions fail equivalence.
4. `src/app.js` presents the comparison, plan, page maps, result table and maintenance estimate. It synchronises the locale, scenario, selected view and pin in the URL, without local storage or network requests.
5. `src/plans.js` matches built-in captures, parses local plans and compares two operator trees. Each side maintains its own statement selection and an independent built-in fallback.
6. `src/companion.js` operates existing controls for the timed tour, keyboard help and notes.
7. `src/sql.js` emits a self-contained SQL Server batch. Its public entry point checks every parameter again before interpolation.

`scripts/build.cjs` combines these sources with `src/layout.html` and the stylesheets `src/styles.css` and `src/companion.css` to produce a standalone `index.html`. The same builder generates `sql/verify.sql` for the default HK$500 query and `sql/verify-910.sql` for the featured experiment. The comparison view can export a four-statement batch for any of the three built-in thresholds. The export takes its inputs from the selected recording and never serialises an imported plan. The generated files contain no machine-specific paths or timestamps.

The separate HK$910 control uses `src/control.json` and `sql/verify-910-control.sql`. Its extra statement, identified by `@keychoice`, runs after creating `ix_keys` and before creating `ix_covered`. Each statement recompiles. The optimiser can choose the heap or the key-only index at this point. The comparison keeps the four original plan selectors per threshold. The five-statement table supplies its own source counts and SQL download. At HK$910, `control=1` expands this table in Compare or SQL Server Results.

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

## Selectivity and local plan inspection

`src/engine.js` caches one curve per branch and key inside the current dataset. A single pass buckets matching rows, lookup eligibility and the highest qualifying minimum per heap page. Reverse cumulative counts give distinct heap pages for all 101 minima. The shared binary search supplies probe pages. A contiguous index range plus probes outside that range gives the total index pages. The curve uses the same boundary rules as the full execution. Moving the minimum reuses the curve. `src/curve.js` aligns a native range input to the SVG so mouse, touch and keyboard users can select the same points.

`src/plans.js` decodes UTF-8 and UTF-16 ShowPlan XML locally. It rejects DTDs, entity declarations and processing instructions other than the XML declaration before parsing. The file limit is 8 MiB, with at most 2,000 operators and 192 nested levels below a QueryPlan. A detached document is traversed in source order. Only numeric fields, allow-listed operator names, generated structural references and one of five recognised lab targets survive parsing. Raw SQL, object names, filenames and arbitrary attributes are never added to the page or URL. Unknown operators retain their place. Their label becomes “Other operator”.

Lab identification relies on the recognised INSERT target and heap name. It cannot verify that the imported run used the current filters. QueryTimeStats supplies statement timing when present. Direct RunTimeCountersPerThread children of each operator's runtime block supply rows, executions, logical reads and CPU summed across threads, plus the maximum thread elapsed time. A missing counter on any participating thread gives a dash. Operator times may overlap. Statement time stays separate. Logical reads can count repeated visits to a page.

All files in `tests/fixtures` are synthetic parser inputs. Their values are invented for testing. The browser tests check multiple statements, parallel counters, absent values, recorded zeroes, UTF-16, unsafe inputs, local clearing and bilingual mobile layouts. They provide no SQL Server performance evidence.


## Linking a recording to the simulator

The predicate for a match is the 32,768-row retail dataset with branch 2, key order `bt` and one of the three recorded minimum amounts. Coverage chooses the corresponding index plan. Scans and the optimiser’s choice remain available for inspection. When settings diverge, the two-unit table disappears and threshold changes affect the recording alone until the user loads a preset. Changing a setting never modifies `src/measurements.json`.

The URL accepts `section=recorded` or `section=compare` and the known lab IDs for `plan`, `planA` and `planB`. A separate `capture` minimum is kept for unmatched simulations. Local import cursors and metrics never enter the serialiser. Each import has a version counter so a late read cannot replace a newer selection or repopulate a cleared slot. When the inspector shows a built-in recording, the previous local import remains available through **Restore import** until cleared or replaced.

The simulator also checks its result count against the recorded count and requires its own ID checks to pass before linking. Each navigation label names the path being reported. Source read differences use the two captured IO totals. An imported plan only supplies operator counters, so the comparison suppresses this difference and warns when the two root row counts disagree. Matching counts alone cannot establish equivalent results.

When `view=results`, the optional `page` parameter selects a one-based page of six orders. An unavailable page falls back to page one. The `zoom=1` flag is honoured when the selected total falls within the crossover window and the current curve has a crossover.

## Comparing estimates

The comparison counts known operator names on each side. Ordinal positions identify parents within a tree and have no cross-plan meaning. For serial operators the estimate is rows per execution. An observed mean needs complete actual rows and a positive integer execution count. The larger value divided by the smaller gives the discrepancy factor. Equal zeroes match, while a single zero receives a warning without division. Two or more thread counters suppress the factor because worker executions may be parts of the same logical invocation. The browser regression exercises both private slots, local clearing, links, mobile layouts and a complete tour.
