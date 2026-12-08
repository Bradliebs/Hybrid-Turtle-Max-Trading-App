---
title: HybridTurtle Work Log
description: Append-only record of substantial engineering decisions and verified outcomes.
ms.date: 2026-09-10
---

## Entry format

Append a dated section containing scope, changes, decisions, verification, and
remaining work. Supersede earlier decisions with a new entry; do not rewrite
historical entries. This log begins with the current task and does not reconstruct
work performed before September 10, 2026.

## 2026-09-10 Trade performance Phase 1

### Scope and changes

Started the approved read-only baseline phase of the performance-improvement
plan. Added a standalone SQLite reporting script and nine unit/integration tests.
Produced [the baseline report](../reports/trade-performance-review-2026-09-10.md).
No application behavior, sacred files, database data, broker orders, or scheduled
automation changed. Existing edits in ready-to-buy code/tests, VRP data and an
untracked PDF were left untouched.

### Decisions

Use descriptive stored-record results, not verified net-account performance.
The automated cohort has 13 closed positions, only 11 measured outcomes across
six entry days, and a stored GBP subtotal of -14.96. Two automated outcomes and
one synced outcome are missing; five linked exits have quantity mismatches.
CandidateOutcome has 81,999 rows but zero placed-trade links. Do not tune risk,
ranking, entries or stops based on this incomplete evidence.

The reporting path opens SQLite read-only with query-only enabled and reads core
evidence in one transaction. It avoids application Prisma initialization, schema
verifier scripts, history imports and live services. Explicitly preserve existing
trading risk limits and advisory-only boundaries.

### Verification

* `node --test scripts/trade-performance-baseline.test.mjs`: 9 passed.
* Scoped ESLint for the two reporting files: passed.
* `npm run typecheck`: passed.
* Local read-only report execution and fill/quantity spot checks: completed.
* SQLite fixture byte-preservation and deterministic fingerprint: passed.

### Remaining work

Reconcile missing/partial exits and establish exact candidate-to-trade identity
before strategy experiments. Any historical record repair requires its own
reviewed reconciliation proposal. Historical live/demo provenance, complete
fees/cash flows and full holding-window prices remain unverified. The baseline
report lists separate existing analytics issues without changing their code.

## 2026-09-10 Exit reconciliation continuation

### Scope and changes

Extended the read-only baseline with a per-position reconciliation queue and
three additional tests. Added the
[exit reconciliation proposal](../reports/trade-exit-reconciliation-2026-09-10.md).
No production files, database records, broker state or scheduled jobs changed.

### Decisions

The account-sync closure branch can mark positions CLOSED without outcomes;
the separate OPEN-only reconciler cannot revisit them. Latest-sell selection
does not prove full position quantity coverage, and its no-order entry-price
fallback can create an unverified zero. Local evidence does not justify a
historical correction for the nine exceptions. Require account-scoped fills.

Candidate backfill excludes TAKEN; widening its decision filter alone would
permit ambiguous ticker/date links and exit attribution. Do not run it as a
repair. Keep historical corrections and prospective production repairs separate
from the current reporting scope and from strategy tuning.

### Verification

* `node --test scripts/trade-performance-baseline.test.mjs`: 12 passed.
* Scoped ESLint and `npm run typecheck`: passed.
* Actual read-only queue: exactly nine expected exceptions, none repair-authorized.
* Selected baseline source fingerprint: unchanged from the Phase 1 report.

### Remaining work

Obtain complete ISA fill evidence for UNH, TKNO, GCBC, CLDX, HAYW, DSFIR.AS,
CCRN, PEBO and CRON before proposing replacement values. Scope and approve
production closure/linkage repairs separately. No strategy experiment has begun.

## 2026-09-10 Multi-fill evidence follow-up

### Scope and changes

Continued autonomously within the read-only boundary because no export or
explicit production-repair choice was available. Inspected local cache folders
and broker-history transformation. Added two mocked characterization cases to
the existing Trading212 client test file and refined the reconciliation proposal.
Production code, historical records, live services and user edits remain unchanged.

### Decisions

The history client emits individual fill records under a repeated order ID and
discards raw fill IDs. The closure selector can therefore select just the final
fill, not merely one partial sell order. Its one-page fetch can also omit earlier
fills. Future repair must preserve account-scoped fill identity and establish
history completeness before aggregation; an increased page limit alone is not
sufficient. The historical cause for each affected ticker is still unproven.

### Verification

* `npx vitest run src/lib/trading212.test.ts`: 31 passed, including two new cases.
* Synthetic 10-share sell: one page yields 2 shares/GBP 1; two yield 10 shares/GBP 5.
* No full order-history file found in the inspected local data/cache/report folders.

### Remaining work

Historical P&L replacement remains blocked on independent complete fill evidence.
The updated proposal names pagination, duplicate-fill and account-isolation tests
required before a separately authorized production fix. No parameter tuning or
live reconciliation changes were made.

## 2026-09-10 authorized closure-accounting repair

### Scope and changes

The user authorized the necessary production changes. Implemented the prospective
closure-accounting prerequisite to performance analysis, without changing strategy
parameters or historical records. Changed the Trading212 client and tests,
position sync and tests, account-sync route and tests, and added a pure closure
evidence helper and tests. Added an implementation section to the
[reconciliation report](../reports/trade-exit-reconciliation-2026-09-10.md).

### Decisions

Preserve fill IDs and GBP wallet currency, isolate history by account, and accept
only one full-size order with complete distinct fills inside the stored holding
window. Incomplete evidence closes the absent holding with null accounting and
a retryable pending marker. Record the current environment for those retries.
Do not reopen holdings, estimate missing P&L, widen pagination, or revisit legacy
historical closure reasons automatically. Preserve existing broker-fetch guards.

Position plus exit-log accounting is transactional, with errors propagated and
expected-state filters guarding stale writes. Null R is not an EV zero. Identical
Invest/ISA credentials use the existing Invest-primary convention for accounting.
No sacred files, live database records, broker orders or automation settings were
modified. Pre-existing ready-to-buy changes, VRP data and the PDF remain untouched.

### Verification

* Changed accounting slice: 71 Vitest tests passed across four files.
* Adjacent midday sync, sync merge and synced-risk suites: 31 tests passed.
* Read-only baseline: 12 Node tests passed.
* `npm run typecheck`, scoped ESLint and editor diagnostics passed.
* Application broker and database calls were mocked; no live closure was invoked.

Focused tests caught and resolved a local-time/UTC fixture mismatch and a patch
anchored to the wrong repeated `const now` statement. Use the owning function as
patch context for repeated statements. No outstanding test failures remain.

### Remaining work

Observe the next routine sync and compare outcomes with broker fill statements.
The full application suite and live concurrent database behavior were not tested.
One-page order coverage is not whole-lifecycle proof; multiple sells, partial
lifecycles, entry provenance, account replacement and raw-fill archival remain
outside this repair. Global TradeLog order-ID collisions fail visibly rather than
being silently accepted. Obtain independent evidence for the nine historical ISA
exceptions before a historical write proposal. Exact candidate-to-entry linkage
and strategy experiments are subsequent work, not part of this implementation.

## 2026-09-10 automated scan-to-entry attribution

### Scope and changes

Implemented prospective attribution in `src/cron/auto-trade.ts`,
`src/lib/persist-scan-snapshot.ts` and `src/lib/candidate-outcome.ts`.
Extended snapshot tests and added candidate-link and mocked execution tests.
Persist the fresh scan before live-price revalidation, preserving the execution
session's candidate inputs, grades and score context. Retain the full scan
universe for existing snapshot consumers. Other candidates keep normal grading.

Capture the actual ENTRY TradeLog ID and link only after the position transaction
commits. Validate user, ticker, entry decision, position presence, chronology and
fill; refuse conflicting links. Store scan identity in Position notes and exact
identifiers in the COMPLETE execution payload. Missing attribution produces an
ATTRIBUTION_PENDING execution log without undoing a filled, protected position.

### Historical evidence and decisions

Read-only SQLite inventory found 81,999 candidate rows across 76 scans from
May 16 through September 9, 2026. Of these, 11,337 have a 20-day forward return;
none is linked to a placed trade. These are repeated candidate observations,
not 81,999 independent trades. The 145 trade logs span January 15 through
September 10: 15 ENTRY, 106 EXIT and 24 STOP_HIT, all with decision TAKEN.
There are 30 positions and 208 execution logs.

None of the inspected execution payloads contains scanId or tradeLogId;
15 contain positionId. No Position notes mention a scan, and the non-null ENTRY
position IDs have no duplicates. This does not establish historical decision
identity. Do not use ticker/date proximity or invoke the legacy backfill.
No historical records, schema, strategy parameters, broker orders or scheduler
settings were changed. No sacred files were edited. New snapshot persistence
adds database work before fresh quotes and updates the latest visible scan.

### Verification

* Six affected Vitest suites: 133 tests passed.
* Final score-provenance and post-commit integration checks: 10 tests passed.
* Typecheck, scoped ESLint and touched-file editor diagnostics passed.
* Broker calls, database writes and polling timers were mocked in execution tests.

Typecheck caught an attempted write to a nonexistent TradeLog notes field;
the correction uses existing Position notes and ExecutionLog JSON instead.

### Remaining work and manual checks

During the next normal automated fill, inspect the COMPLETE payload for scanId,
tradeLogId and candidateLinked, then verify the matching CandidateOutcome row.
If attribution is pending, investigate the exact recorded IDs without guessing.
Manual/dashboard entries remain outside this slice. No live trading run, full
suite, persistence latency measurement or concurrent database test was performed.
Historical accounting exceptions still require complete broker fill evidence.
Next research step: audit forward-outcome coverage by date and ticker, then
define a chronological held-out, advisory-only experiment with overlap controls.

## 2026-09-10 outcome-coverage readiness check

### Scope and evidence

Completed the requested read-only coverage check and wrote the
[research readiness report](../reports/candidate-outcome-readiness-2026-09-10.md).
Added a standalone coverage script with four Node tests and three mocked
characterization tests beside enrichment. No production code, live data,
provider calls or broker actions changed in this slice.

At the September 10 UTC cutoff, 81,999 observations span 67 dates and 1,121
tickers, but the 11,337 stored twenty-day outcomes span only ten May-June dates.
Only eight A-grade observations across three dates have twenty-day outcomes.
There are 43,032 old missing outcomes using a conservative 42-calendar-day age
flag, including 7,227 partially enriched rows. Recent missing outcomes are not
automatically classified as immature. Exact scan/ticker grade joins were used.

The current Yahoo provider returns newest-first bars, whereas enrichment indexes
them chronologically without sorting. A controlled batch fixture confirms wrong
horizon returns. The enrichedAt=null selector also prevents incomplete horizons
from maturing. MFE includes rallies after a stop touch and is not captured profit.
These are verified current-code behaviors, not inferred causes for every legacy
record. Production repairs remain a separate step.

### Decision and verification

Do not tune using stored labels. Local DailyBar now contains 294,052 rows across
1,088 instruments, substantially more than earlier project inventories, but
session coverage, aliases and adjustment consistency still require validation.
Proposed first conditional experiment: same eligible slate and risk constraints,
current rankScore versus NCS ordering, with chronological purging and a verified
unexposed holdout. No ranking comparison was evaluated in this check.

Four read-only reporter tests and twelve enrichment tests passed. Typecheck,
scoped lint and diagnostics passed. The reporter's temporary SQLite fixture
remained byte-identical. No full application suite or live-provider test ran.
The report records the fixed cutoff, source fingerprint, limitations and gates.

### Next action

Implement a small research-only reconstruction pilot before changing enrichment
or bulk-writing outcomes. Validate full post-scan sessions, price units and
corporate-action basis. Historical fill reconciliation and normal automated
entry-link observation remain separate outstanding work.

## 2026-09-10 research reconstruction pilot

### Scope and implementation

Added a standalone read-only reconstruction script and ten focused tests.
The [pilot report](../reports/candidate-outcome-pilot-2026-09-10.md) links two
separate JSON evidence artifacts, retaining the original and corrected runs.
Frozen sampling selects earliest May/June rows by symbol and enrichment status
for AA, AAPL, ABBV, AAL.L, AIAI, AD.AS and ASML. Of 42 slots, 29 exist. Canonical
aliases, exact identity, currency units, bounded exchange calendars, individual
horizon completeness, scan baseline and adjustment consistency are checked.
No production code, database data, broker actions, schema, provider refreshes,
sacred files or scheduled automation were changed. Unrelated edits remain intact.

### Evidence and decisions

Version 1 rejected every row because raw/adjusted equality is too restrictive.
Version 2 uses the structural invariant that a constant adjustment factor cancels
in a return ratio. Synthetic scale tests prove this; changing factors still fail.
The two runs' sample, candidates, metadata and bars were asserted identical.
This is a mathematical correction, not return-based threshold optimization.

Eight rows pass all three horizons conditionally; 21 are rejected. The accepted
rows span three dates, with five stored five-session comparisons all on May 16.
All five differ in magnitude and sign; maximum absolute gap is 12.2455 percentage
points. No accepted ten/twenty-session result has a stored comparator. Reasons
overlap: 18 before the conservative post-close cutoff, 18 baseline mismatches,
four AIAI GBP/USD metadata conflicts, and two factor-changing windows. The
pilot does not establish the historical cause of stored-label discrepancies.

Selected version 2 source fingerprint:
`33186f7a20596470c86b86dc0761f9bbfbbe6fd5e4355bc30132a471c566032a`.
July candidate rows and August 3 onward holdout outcomes were not queried.
July bars were read only as required endpoints of May-June candidates.

### Verification and next work

Ten Node tests, scoped lint, typecheck and script diagnostics passed. SQLite
fixture bytes were preserved. Changing holdout rows/bars does not change pilot
evidence. Independent raw-SQL endpoint and arithmetic checks passed for all 24
accepted horizons. Calendar sources and raw-price spot checks are in the report.
The existing TS ticker-map import produces a nonfatal Node module-type warning.

Conditional labels are not executed trades, net profit, or sufficient evidence
for optimization. Source bars are normalized and revised, not immutable raw
archives. Next scope: prospective enrichment ordering, partial-horizon retries
and explicit data-quality gates; no bulk history rewrite. Intraday baseline,
corporate-action and historical metadata provenance need further evidence.
No ranking comparison, full application suite, live-provider or broker test ran.

## 2026-09-11 prospective outcome enrichment repair

### Scope and implementation

Changed [candidate enrichment](../src/lib/candidate-outcome-enrichment.ts) to
sort a copied provider window chronologically and retry missing 5/10/20-bar
returns even after initial enrichment. The fixed cohort starts September 11,
2026 UTC; earlier scan rows are excluded from this enrichment path. Existing
nonnull returns must match recalculation and are not overwritten. Expected-state
updates prevent stale writes when selected inputs or prior returns change.
Excursion and threshold fields are written only with a full twenty-bar window.

Added optional raw close, adjusted close and fetch timestamp evidence to the
[Yahoo adapter](../src/lib/market-data.ts). Existing scanner-facing close,
open/high/low, volume, newest-first ordering and cache behavior remain unchanged.
Enrichment requires a matching adjusted-close anchor and a constant positive
adjusted/raw factor across each accepted prefix. Raw highs/lows are converted
to the anchor's adjusted basis for excursions. A missing factor is not assumed
to be one. Prior cache entries and EODHD responses without evidence are skipped.

Dates, positive finite values, unique weekday rows, anchor recency and OHLC
range consistency are checked. Same-day anchors require a scan at or after
22:00 UTC. Each accepted bar must have been fetched on a later UTC date,
no later than the post-fetch observation time. Current-day bars are excluded.
The age cutoff remains fixed at batch start; the observation timestamp is
captured after fetching so fresh responses are not rejected as future data.

No database records, historical outcomes, broker state, strategy parameters,
schema, scheduler settings or sacred files were changed during verification.
No enrichment endpoint, research-refresh job, broker sync or live provider call
was invoked. Existing unrelated edits were preserved. The shared market-data
change is additive evidence only, not a scanner or risk calculation change.

### Verification

* `npx vitest run src/lib/candidate-outcome-coverage.test.ts src/lib/candidate-outcome-enrichment.test.ts src/lib/market-data.test.ts src/lib/market-data.trigger-window.test.ts src/lib/market-data.enrichment-evidence.test.ts`: 53 tests passed across five suites.
* `npm run typecheck`: passed.
* Scoped ESLint and editor diagnostics for the four changed code/test files: passed.
* Mocked provider and database checks cover retries, preserved zero returns,
	conflicting prior horizons, concurrent writes, invalid arguments and errors.
* The Yahoo boundary test checks unchanged existing fields and ordering, missing
	adjustment evidence, preserved cache evidence and one provider call.
* An advancing-clock test covers a provider fetch completing after batch start.

### Limits and next observation

These are conditional price outcomes, not trade activation, realized profit or
captured winner returns. Excursions still include moves after a stop touch.
Entry/stop currency and historical price-basis provenance are not independently
certified. A matching anchor alone does not verify instrument identity or units.
No experiment or holdout comparison has been run.

Weekdays are not exchange calendars. Missing holiday sessions conservatively
truncate windows; the global cutoff also rejects some legitimate intraday or
earlier regional-close scans. Rejected rows retain their existing enrichment
timestamp. Oldest rejected rows can occupy a full batch and delay later rows;
`BATCH_LIMIT_WITH_SKIPS` exposes this limitation but does not fix scheduling
fairness. No persistent retry state or schema migration was introduced.

The cohort date is a write boundary, not a durable algorithm-version marker.
Existing complete rows are not revisited, and existing excursion fields on a
partial cohort row can be replaced when its full window first completes.
Consumers must not interpret nonnull `enrichedAt` as complete or research-grade
coverage. This change does not remediate the separate legacy trade-link backfill.

Next, observe the already scheduled routine job after the cohort reaches the
eight-calendar-day minimum age. Check for successful horizon advances and
rejection reasons, especially batch-cap warnings; inspect records read-only.
Do not manually invoke the combined refresh or default analytics POST to test
this repair, because those paths also invoke legacy backfills. Live coverage,
real database concurrency, exchange calendars and fair retry scheduling remain
unverified or deferred. Historical repair needs a separate reviewed proposal.

## 2026-09-11 enrichment batch progress

### Scope and decision

Supersedes the oldest-rejected-row starvation limitation in the preceding entry.
[Candidate enrichment](../src/lib/candidate-outcome-enrichment.ts) now stores a
keyset cursor under `candidate-outcome-enrichment.cursor.v1` in the existing
AppSetting table. No schema migration is needed. Eligible rows are selected in
ascending ID order after that cursor, up to the existing per-call row limit.
An empty tail wraps to the start of the eligible cohort. A short final page is
not padded, so each run processes at most one bounded page.

Selection and cursor advancement commit in one short transaction before any
provider requests. Rejected rows, unchanged partial horizons and provider errors
therefore no longer keep selecting the same first page. The outcome write guards,
null-only return completion, prospective date boundary and data-quality rules
are unchanged. Removed the obsolete `BATCH_LIMIT_WITH_SKIPS` warning.

### Verification

* `npx vitest run src/lib/candidate-outcome-cursor.test.ts src/lib/candidate-outcome-coverage.test.ts src/lib/candidate-outcome-enrichment.test.ts`: 27 tests passed across three suites.
* `npm run typecheck`, scoped ESLint, editor diagnostics and scoped diff whitespace checks: passed.
* Five tests use real Prisma against a disposable SQLite database containing
	only the two required table projections; no production Prisma initialization
	or production database connection is used.
* Database tests cover persistence across reconnects, successful later-row
	outcome writes, historical and immature exclusions, deleted cursor rows,
	newly inserted earlier IDs, concurrent claims and cursor-write rollback.
* Mocked tests cover row limits, rejected and failed pages, wraparound, empty
	cohorts and stopping before provider work when cursor persistence fails.

### Risk and operational limits

This changes analytics scheduling order, not execution, ranking, risk limits,
broker state or sacred files. Production jobs were not invoked; the production
cursor will be created on a future eligible routine invocation. No live records,
historical outcomes, schema, scheduler settings or holdout evidence were changed.

Progress assumes recurring successful invocations and a backlog whose arrival
rate does not indefinitely outrun processing capacity. ID order is not age or
profit order. A process crash after claiming a page delays those rows until the
next sweep. SQLite contention may reject a claim loudly; it is not swallowed or
reported as successful. A full sweep may revisit an in-flight row, so the existing
expected-state outcome write guard remains necessary. This is not an exactly-once
queue or a per-row retry audit. The cursor version identifies traversal state,
not the version or quality of stored labels.

Next, observe cursor movement and outcome progression read-only after routine
batches become eligible. Do not invoke combined refresh/default analytics POST
for testing, because those paths also run separate legacy backfills. Production
throughput and provider coverage are unverified. Exchange calendars, price-unit
provenance and the historical reconciliation backlog remain separate work.

## 2026-09-11 entry-quality measurement

### Evidence and scope

Continued the authorized profit-improvement investigation with entry evidence,
not looser gates or increased exposure. Read-only SQLite inspection found fifteen
automated ENTRY logs across eight dates, with a mean planned-trigger-to-fill gap
of 1.6283% and 0.4658 planned-risk units. Seven exceeded 0.5 planned-risk units.
These include open positions and unresolved closures, not fifteen independently
verified realized outcomes. The [entry-quality review](../reports/entry-quality-review-2026-09-11.md)
records measurements, assumptions and next research steps. No candidate holdout
outcomes or ranking comparisons were queried.

### Implementation and verification

Fixed execution-drag's exclusion of TAKEN entries and added ENTRY-only selection.
Replaced dimensionally invalid model-R subtraction and unconverted per-share GBP
cost estimates with nulls. Explicit planned prices and actual fills are required
for measurements; missing values do not become zero. Added signed entry-gap R,
coverage counts, distinct dates and response caveats. Existing field names remain,
but shared summary types now correctly permit null. Timing is not inferred from
log-write dates. The separate execution-audit dashboard is unchanged.

Replaced copied-formula tests with production-module tests and added API route
serialization tests: 26 passed. Typecheck, scoped ESLint and diagnostics passed.
One recorded ATRC example verifies use of planned risk rather than fill-based
initialR. An initial patch was rejected without changes due to duplicate file
paths; an in-place replacement succeeded. A shell-quoted SQL attempt failed
before execution; the subsequent read-only query succeeded.

### Risk and next work

Changed only execution-drag, its tests, response types and research documentation.
No live orders, risk rules, sacred files, database writes or scheduler settings
changed. External API consumers must handle corrected null values. Price-unit
and adjustment provenance, spread and contemporaneous decision quotes remain
unverified. No recoverable GBP profit or live threshold is inferred.

Next, establish exact decision-quote-to-fill evidence and freeze one prospective
shadow entry challenger before evaluating it. Include missed fills and costs,
not only trades that execute. Winner-capture research still requires reconciled
exits and trustworthy holding-window prices. No strategy change has been proven
to increase profit by this work.

## 2026-09-11 prospective entry reference evidence

### Decision and implementation

Continued entry-quality work with observational capture, not a live challenger.
Auto-trade now retains the forced-refresh reference price, batch request window,
local evaluation time and exact decision identity for kept and skipped candidates.
Existing BUY_PLACED and BUY_FAILED JSON payloads carry the same reference and
local submission-start time. Broker request arguments are unchanged. The small
fetch wrapper preserves the original price object and empty-price error path;
it timestamps completion before any remaining technical-data wait.

Source is explicitly GET_BATCH_PRICES; price basis is UNVERIFIED and executable
quote status is false. Provider time, bid and ask remain null. The same exact
decision ID survives into successful or failed submissions. Missing capture stays
null, including callers outside this orchestration. No schema change is needed.

Checking direct log consumers found a necessary compatibility repair: watchdog
counted all log rows as buy attempts. New KEEP observations would mask its
zero-buy warning. Its count now accepts only BUY_PLACED and BUY_FAILED, retaining
the existing time window and warning conditions. No restart behavior changed.

### Verification and boundaries

Production-function tests cover submission success and rejection, unchanged buy
and stop arguments, missing capture, visible log persistence failure, forced
refresh and async observation timing. Existing anti-chase and stop retry suites
pass. Real Prisma queries against a disposable SQLite fixture prove observation
and stop logs do not suppress the watchdog alert and verify submission-window
boundaries. No production database or external service is used by those tests.

The first typecheck caught the KEEP union having no reason; its evidence now
records null and typecheck passes. No live trading or provider jobs ran. The
full scheduled loop is source-inspected, not tested end to end. A kept candidate
adds an awaited best-effort log write and possible database latency; failures
remain visible but leave incomplete research evidence. Sacred files, orders,
sizing, risk limits, stops, scheduler settings and historical records are unchanged.

Next, verify exact log linkage read-only after routine execution. Establish
executable quote and fill provenance before freezing an entry challenger; these
reference records alone cannot establish feasible limit fills or profit uplift.
The [entry-quality review](../reports/entry-quality-review-2026-09-11.md)
contains payload semantics and manual verification steps.

## 2026-09-11 fill provenance and collection check

### Evidence and change

Read-only SQLite inspection at 14:34:38.612Z found 208 ExecutionLog rows, zero
version-1 entryReference payloads and zero malformed request JSON values. No
live linkage could be verified and no trading job was invoked to create data.

The next local evidence gap was fill-price provenance: pending-order polling
can substitute planned entry for missing filled value, while history helpers
can apply their own fallbacks. Added fillEvidence to COMPLETE responseBody,
identifying pending value/quantity, planned-entry fallback, history helper or
timeout recovery. It captures local observation time before stop handling,
used price/quantity, user and decision ID. Broker execution time remains null
and price basis remains UNVERIFIED. No label certifies independent fills.

### Verification and limits

All four routes are exercised through production executeTrade with fake broker
responses and timers. Tests assert unchanged buy and stop arguments, cancellation
only on timeout, and observation time independent of later stop processing.
The focused attribution, stop-retry and timeout suites passed 47 tests; typecheck,
scoped lint and editor diagnostics passed. Live orchestration was not run.

This adds no provider calls or log rows and changes no trade values, acceptance
rules, stops, sizing, gates, schema or historical records. Failed completion
logging still leaves missing evidence. The existing dashboard does not consume
the new provenance; historical reported fills are not retrospectively certified.
Next, inspect routine capture read-only, then assess evidence sufficiency before
selecting a prospective entry challenger. Profit improvement remains unproven.

## 2026-09-11 provenance-aware execution-drag analytics

### Scope and behavior

Made the existing execution-drag API consume COMPLETE fillEvidence through exact
trade-log and position identities. Supported source payloads must agree with the
entry user, ticker, stored fill and shares; order ID and account label must be
present and valid. Known planned-price fallbacks no longer count as actual fills
or contribute a false zero to entry-gap averages. Invalid linked evidence and
duplicate completions are excluded. Legacy values remain explicitly unverified.

Added record source status and summary source counts to the shared types, with
production-calculator and API regressions. Unreadable trade IDs cannot be linked;
no nearby-date fallback is attempted. Source labels certify neither broker price
basis nor actual account reconciliation. Details and manual follow-up are in the
[entry-quality review](../reports/entry-quality-review-2026-09-11.md).

### Verification and remaining limits

The initial fallback check passed; five parameterized cases had an array-spreading
fixture defect, corrected before proceeding. The final focused run passed 50
tests across the calculator and API suites. Typecheck, scoped ESLint and editor
diagnostics passed. Prisma queries were mocked; no live endpoint or production
job was invoked. No schema, stored history, execution rules, sacred files or
automation changed. Existing unrelated edits remain untouched.

This corrects the read-only report, not the separate execution-quality dashboard.
Next, inspect evidence from routine execution read-only before selecting an entry
policy experiment. Profit improvement and executable-price evidence remain unproven.

## 2026-09-11 trading health blocker and sector preservation

### Observed operational blocker

Read-only SQLite inspection at 18:01:29.892Z found 208 execution logs, 15
completions, no version-1 entry references and no fillEvidence payloads. Scheduled
trading tasks had run successfully. The September 11 US logs reported BULLISH
with 7 READY candidates at 14:45 UK and 9 at 17:00 UK, then stopped at Health: RED.
These are pre-gate candidates, not established missed fills or lost profit.

The latest stored health report, September 10 at 20:06:47.775Z, had one RED check:
A7 Sector Coverage, with PRTS missing sector on one of two open positions. The
prior report also had a sleeve-limit breach, absent from the latest result.
PRTS has null Stock.sector but Consumer_Discretionary cluster and CONSUMER_DISC
super-cluster, consistent with checked-in planning maps. This identifies a
metadata gap, not permission to weaken health or concentration checks.

### Code change and verification

The HIGH_RISK seed path supplies null sector, and the stock upsert previously
wrote that null to existing rows. Changed only the update sector assignment to
omit the field when its source value is null. Explicit source classifications
still update; creation with an unknown sector remains null. This prevents future
reseeding from erasing populated sectors; it does not populate missing sectors.

Added production seed-module tests with mocked Prisma, planning files and password
hashing. They inspect actual upsert arguments for HIGH_RISK, ETF, HEDGE and CORE
rows, including PRTS identity/cluster preservation. An incorrect test import was
caught by typecheck, corrected, and all checks rerun. Final result: 60 tests across
four seed/health suites passed; typecheck, scoped lint and editor diagnostics passed.

### Live boundary and next action

Requested explicit approval for a targeted PRTS live metadata correction because
it can permit future automated entries. The user was unavailable, so only code
and tests were changed. No seed, health, broker or trading job was invoked; no
database records, gates, sacred files or task settings changed. Live health remains
unresolved. Do not run the full seed as a substitute for a one-row repair.

Next, approve and apply a guarded correction of PRTS's missing sector, supported
by its classification evidence, then let routine health recompute all checks.
Do not overwrite a populated sector, manually force GREEN, or assume other gates
will pass. Wider sector taxonomy inconsistencies were observed but not changed.

## 2026-09-11 approved PRTS metadata correction and combined verification

### Authorization and guarded repair

The user subsequently asked to complete the pending work autonomously while away.
Applied the previously described PRTS-only metadata correction under that request.
Immediately before repair, the latest routine health report at 20:04:23.781Z
still had only A7 RED, and PRTS's sector remained null.

Created a consistent SQLite backup before the write:
`prisma/backups/dev.db.before-prts-sector-2026-09-11T21-12-06-420Z.backup`.
Its quick_check returned ok. An immediate transaction required the exact PRTS ID,
null sector, Consumer_Discretionary cluster, CONSUMER_DISC super-cluster and the
previously inspected updatedAt value. A mismatch would abort rather than overwrite
concurrent changes. Updated exactly one Stock row at 21:12:10.133Z, changing sector
to CONSUMER DISCRETIONARY and updatedAt. Full-row comparison inside the transaction
confirmed that no other fields changed.

An independent read-only connection confirmed the committed value, sector coverage
for both open positions (ATRC and PRTS), and live SQLite quick_check = ok. The
stored health report remained RED and was not rewritten. The normal health process
must reassess all checks; this correction is not a promise that trading will pass
other gates. No seed, health, broker, trading or enrichment job was manually run,
and no task settings, positions, trade history or risk thresholds were changed.

### Combined verification and outstanding evidence

All 382 tests passed across 22 affected application suites, covering accounting,
attribution, enrichment, execution analytics, execution protections, watchdog,
health and seed behavior. All 26 Node research-tool tests and the project
typecheck passed. Existing nonblocking node-cron sourcemap and Node module-type
warnings remain; no dependency or module-system changes were made for them.

Implementation and the targeted metadata correction are verified. Remaining
milestones require observation or independently reconciled data: routine health
reassessment; prospective entry/fill capture and exact linkage; historical closure
exception reconciliation; executable price and missed-fill evidence; and a frozen
out-of-sample strategy comparison. No profit uplift is established. The separate
execution-quality dashboard and broader sector taxonomy are unchanged. Do not
invoke legacy approximate backfill or loosen safety gates to accelerate evidence.

## 2026-09-11 exact recovery and health reassessment

### Scope and implementation

Continued under the user's instruction to finish the remaining work. Replaced
the legacy ticker/date candidate backfill in
[candidate-outcome.ts](../src/lib/candidate-outcome.ts) with recovery from explicit
COMPLETE execution-log scan, trade and position identities. Both existing callers
(scheduled research refresh and analytics POST) now use this recovery path.
No combined research job or production attribution backfill was invoked.

Recovery validates the trade's user against the scan, ENTRY/TAKEN status, ticker,
position identity, positive stored fill and scan timing inside the transaction.
It rejects missing or duplicate completion identities, competing trades claiming
one candidate and existing conflicting links. It updates only unlinked rows and
counts zero on a repeat. A source label or exact link does not independently
certify a broker fill's price basis. Legacy entries remain unattributed.

Maintenance query/write failures propagate to callers; the live execution linker
retains its logged, best-effort failure behavior so attribution cannot interrupt
order protection. No strategy parameter, sacred file, schema or order logic changed.

### Operational result and side effects

A read-only preflight at 22:09:48Z confirmed PRTS's populated sector, the old RED
report and 208 execution logs with no version-1 entry/fill evidence or exact
completion identities. Ran the existing standalone health evaluator for the
account owning the latest report after verifying the database target. It appended
a computed report at 22:11:12.457Z: overall YELLOW, A7 GREEN, with both open
positions classified. No historical health report was overwritten or forced GREEN.

The remaining YELLOW checks are C3 position size, G2 cluster concentration and
G3 sector concentration. Allocation warnings were not suppressed and no holdings
were sold or resized. This supersedes the earlier pending health-reassessment
milestone and the earlier statement that no health run had been invoked.

Importing health-check also triggered market-data's existing delayed startup
historical pre-cache unexpectedly. It completed for 1,073 tickers, with zero
failures in 234.2 seconds. This was additional market-data work, not a broker or
trading job. Future bounded standalone checks must set
`HYBRIDTURTLE_SKIP_STARTUP_PRECACHE=true` before importing market-data dependants;
normal automation defaults remain unchanged. Independent read-back confirmed
the saved YELLOW report, unchanged 208 execution logs, 28 closed and two open
positions, and SQLite quick_check = ok.

### Verification and remaining evidence

The combined regression run passed 349 tests across 20 application suites before
the final competing-claim case was added. The subsequent focused run passed all
52 tests across exact-link unit tests, isolated SQLite/API recovery tests and
automated execution attribution. The 26 Node research-tool tests, typecheck,
scoped ESLint and editor diagnostics also passed before that final small addition.
The SQLite tests use the real Prisma queries and actual analytics POST, including
reconnect/retry persistence; no test uses the live database. The first fixture run
caught an integer ExecutionLog primary-key mismatch, corrected before passing.

Read-only reporting at 22:15Z still found all nine historical closure exceptions.
Coverage at 22:17Z was 84,116 candidate rows across 69 dates, with 11,462 twenty-day
labels across only ten dates and zero linked entries. Coverage is not evidence
that historical labels or prices are suitable for strategy selection. No held-out
return comparison, threshold tuning or profit uplift claim was made.

The [completion ledger](../reports/entry-quality-review-2026-09-11.md#completion-ledger)
records remaining prerequisites. Historical broker reconciliation needs missing
account-scoped fills. Historical/manual attribution cannot be reconstructed from
the current manual confirmation payload, which has no exact scan identity.
Prospective collection, enrichment throughput and out-of-sample validation still
need observations not present today. These milestones are not complete.

Final verification after the competing-claim guard passed 350 application tests
across 20 suites, project typecheck, scoped ESLint, editor diagnostics and
git diff --check (only the pre-existing unrelated VRP line-ending warning).
The 26 research-tool tests passed earlier in this continuation. Full-row hashes
against the retained pre-PRTS-repair backup matched for all 30 Position rows and
145 TradeLog rows, independently confirming unchanged accounting records.

## 2026-09-12 isolated trading simulation

### Scope and implementation

Started the simulation programme authorized by "Go for it". Corrected the
backtest-only stop fill to include adverse opening gaps and bounded stop
evaluation by the selected time exit. Removed post-exit close contamination
from close-based excursions. Stop thresholds and all live execution rules stay
unchanged; no sacred files or production data were edited.

Added an opt-in historical harness with a disposable SQLite backup, account-table
removal, August-onward exclusion, a query-only Prisma client, blocked network
access and before/after sandbox byte verification. Added a connected synthetic
exact-attribution, closure-evidence and analytics fixture. Its entry and closure
persistence are supplied by the fixture, not a full broker workflow.

### Results and decisions

The [simulation report](../reports/trading-simulation-2026-09-12.md) and
[JSON results](../reports/trading-simulation-2026-09-12.json) record the fixed
May-June development experiment: two existing modes, three cost assumptions,
with and without deterministic omitted entries. Nine funded trades across four
dates is not enough to select a strategy. FULL and CORE_LITE aggregates match.
Baseline modeled closed P&L is GBP184.19 at zero costs, GBP68.52 at 0.25%/side,
and -GBP51.56 at 0.5%/side. All-signal evidence remains INCONCLUSIVE/PARTIAL.
Do not raise risk or position limits, claim improvement, or tune against this
result. August data was excluded before evaluation; no holdout result was used.

### Verification and boundaries

The historical harness passed all six checks, including zero network calls,
rejected sandbox writes and identical pre/post sandbox SHA256. Default replay
and stress checks passed 45 tests, with the opt-in historical test skipped as
intended. The separate connected evidence fixture passed. Existing operational
scenarios passed 283 tests across 14 suites. No live broker or research job ran.

Simulation does not recover missing historical fills or certify executable
prices. Prospective manual attribution and dashboard integration remain software
work, not historical-data blockers. Alternative entry/exit strategies, policy
parity, data-basis validation, full scan-to-close integration and independent
holdout/shadow evaluation remain outside this first completed simulation phase.

Final project typecheck, scoped lint for all four touched code/test files,
editor diagnostics and git diff --check passed. The latter emitted only the
existing unrelated VRP line-ending warning. Report values were checked against
the generated JSON and local documentation links resolved. Verification totals
by distinct slice: 40 replay tests, six opted-in harness tests, one connected
evidence test, and 283 operational component tests. The full repository suite
was not run.

## 2026-09-12 documentation and repository handoff

Updated the completion ledger with the completed offline simulation, its
cost-sensitive results and the next priority: policy-aligned replay with explicit
price-basis and evidence-coverage checks. Manual attribution and dashboard
integration remain software tasks; missing broker records remain a separate
historical reconciliation requirement. No additional trading changes are part
of this documentation handoff.

The requested commit includes the accumulated accounting, attribution,
enrichment, execution-evidence and simulation work with tests and reports.
Exclude pre-existing ready-to-buy edits, runtime VRP data and the untracked PDF.

Publication checks passed 396 tests across 23 scoped Vitest suites, with the
opt-in historical database replay skipped as intended, plus 26 research-tool
tests. Documentation links and diagnostics passed. The staged-file exclusion
check and common credential-pattern scan passed. The required risk-sensitive
change-log entry records auto-trade evidence capture and preserved behaviour.
The full repository suite was not run for this publication step.

## 2026-09-12 trade lifecycle diagnosis

Investigated the user's losing trade-history chart in read-only mode. The
[trade-by-trade report](../reports/trade-lifecycle-review-2026-09-12.md)
reproduces 25 measured closures, nine wins, fifteen losses and one flat,
totaling -3.6912R. Eleven measured automated entries contribute -5.2892R
across six entry dates. Imported positions have different entry periods and
5%-of-entry stored risk distances, so the source split is not a strategy test.

Seven automated losers have sparse logged closing-price references below
+0.45R; CLDX lacks such a reference. Cached interior-session closes for
CLDX, HAYW and ETSY are all below entry. This supports investigating entry
follow-through without proving invalid entries or selecting new thresholds.
SCHW's cached exit-session open of 108.25 is below the logged 110.84 stop and
near the stored 108.21 fill, supporting gap risk over an assumed large
avoidable execution loss. Broker stop/fill sequence verification remains open.

Added a date-specific, read-only report verifier. It passed all 25 trade rows,
eleven entry gaps, eleven cached-coverage rows, SCHW exit-session prices,
the baseline total and local report links. Cached data has incomplete coverage;
SCHW has adjustment-basis variation. No historical outcomes were repaired,
no market or broker request was sent, and no live rule or risk gate changed.
Actual August/September held-position outcomes were inspected, but reserved
candidate forward labels and holdout policy comparisons were not. These
observed trade outcomes are development evidence, not an unseen validation set.

## 2026-09-12 entry policy resolution attempt

The user requested resolution of the lifecycle findings. Added a research-only
necessary-condition screen and integrated it with the existing isolated replay.
The [resolution report](../reports/entry-policy-resolution-2026-09-12.md)
and retained JSON distinguish observable rejections from incomplete eligibility.
Production classifier parity is tested; no live rule, sacred file or database
record changed. Existing unrelated edits remain untouched.

The replay's 1,224 May-June trigger crossings match exact ticker/timestamps.
At the existing 0.15 session-volume threshold, 921 fail observable necessary
conditions and 303 remain incomplete. Other existing execution thresholds
leave 291-296 incomplete candidates. The modeled subsets fund 9-10 trades on
4-5 dates and lose GBP 96.03-117.78 at 0.5% cost per side. This does not validate
a strategy change, prove historical rule violations or justify removing filters.
Snapshot defaults, recomputed scores and missing execution/portfolio evidence
prevent full policy parity. No reserved August candidate outcomes were used.

Final replay/screen tests passed 35/35; screen/classifier tests passed 64/64.
Typecheck and scoped lint passed. A duplicate report write was refused by the
existing exclusive-write guard; a clean rerun without report output passed.
The baseline fingerprint and nine reconciliation exceptions remain unchanged.
Full historical reconciliation requires account-scoped broker fills; SCHW also
requires stop amendment/acknowledgement history. No historical correction or
profit uplift is claimed. The report records the specific export requirements.

## 2026-09-12 broker evidence recovery and closure selector fixes

The user was unavailable and requested autonomous continuation. A GET-only
account-summary probe confirmed the existing live ISA identity and GBP currency.
A tested, explicitly opted-in collector retained raw and normalized broker
history in Git-ignored backups without printing credentials or raw account ID.
The initial eight-page archive was incomplete. A second bounded collection
exhausted history at 15 pages and 749 records. This supersedes the earlier
export-unavailable blocker; no manual export is needed for the nine proposals.

Complete archive SHA-256:
`0a41156bd2f757e48f531d8eca86ea7d4f3a9852e1c293cd0318abb772be2e1b`.
Across the successful probe and two collections there were 26 GET requests.
Initial TypeScript loader failures made no network calls; CommonJS with tsx
resolved them. Existing quota telemetry updates are expected.

The actual dry run exposed two false rejections in closure-evidence: cancelled
sells with zero execution totals and no fills, and later same-ticker lifecycles
included in an earlier closed position. Surgical fixes preserve all quantity,
fill-ID, conflict, GBP and holding-window requirements. Tests passed 43/43 for
closure/sync and 8/8 for the collector boundary. Typecheck and lint passed.

All 28 closed positions now yield closure candidates; 19 other GBP outcomes
match. The [broker-supported proposal](../reports/broker-closure-proposal-2026-09-12.md)
lists nine corrections, which would change the displayed subtotal to -4.905926R
and GBP -42.36 across 28 measured closures. No historical writes were made;
review and backup-backed expected-old-value application remain necessary.
SCHW's exact STOP order confirms stop 110.84, fill 108.21 and GBP -1 P&L.
No risk/entry/stop strategy change, broker order mutation, commit or push occurred.

## 2026-09-12 approved historical closure corrections applied

The user approved the nine broker-supported corrections with "Go for it" after
the explicit accounting approval request. Added a standalone, dry-run-default
repair pinned to the reviewed archive and nine position/order identities. It
checks account scope and approved outcomes, verifies a fresh SQLite backup,
records the exact intended changes and uses an atomic Prisma transaction with
full target-snapshot rechecks and postconditions. No broker client is invoked.

All 13 tests passed, including actual-copy backup fidelity, forced rollback,
scope preservation and byte-identical repeat application. Initial rehearsal
failures exposed Windows handle cleanup masking the actual assertion and tiny
Prisma float serialization differences; both were resolved before live writes.
Numeric postconditions use absolute tolerance 1e-10; identity, dates, archive
hash and stale snapshot checks stay exact. Typecheck and scoped lint passed.

Live application changed exactly nine closed positions, updated six exit logs
and created three missing exits. Independent backup comparison confirmed all
other positions/logs and stop history unchanged, with original risk, entry,
shares and stops preserved. Integrity is ok. Repeating apply returned zero
pending, nine already applied and zero writes. Final totals: 28 measured,
10 wins, 18 losses, -4.9059260508793R total and GBP -42.36. CCRN remains a market
exit, not a stop hit. These are corrected past results, not profit improvement.

Recovery directory: `prisma/backups/closure-corrections-2026-09-12-approved/`.
Backup SHA-256: `2f5e09a9733f8f3bc92b3ac2d2802b857af35828023eb898f2fdf443fb071cae`.
Backup, exact intent and receipt are Git-ignored. The
[application report](../reports/broker-closure-applied-2026-09-12.md) supersedes
the pending-approval status above. Reproduce the old lifecycle report or repair
rehearsal using this pre-repair backup, not the corrected live database.
Dashboard browser rendering remains a manual check. No commit/push, live
strategy change, broker request or automation change occurred in this step.

## 2026-09-13 automation repair pending administrator application

Read-only inspection found all 17 expected tasks present, but the watchdog ran
only at 10:05, all tasks had wake disabled and 15 used interactive-only logon.
Two recent nightly runs completed core work without delivering their summary;
the latest log showed Telegram rejecting unescaped HTML. The watchdog's text
audit parser also dropped task names containing spaces.

Escaped nightly summary fields and comparisons, made delivery failure visible
in step results, and added a separate watchdog notification check without
changing core trading-health semantics. Scheduler findings now use validated
JSON, and runtime inspection checks unattended settings and afternoon watchdog
coverage. Invalid audit output is reported as unknown health.

Added a preview-first PowerShell repair with original XML backups, stale-state
checks, post-registration verification and attempted rollback. It preserves
owners, actions, trading schedules and limits. Register-all now includes the
heartbeat, corrects the relevant time-limit defaults and ends with the repair.
The XML fixture and scheduler tests passed (74 tests), live preview passed for
17 tasks, and live read-only inspection correctly found the remaining drift.
Typecheck and scoped lint passed. No live task definition was changed.

Administrator application remains blocked in this non-elevated session. Follow
[the scheduler repair procedure](SCHEDULER-AUDIT.md#unattended-operation-repair),
then verify the audit, signed-out/sleep recovery and the next nightly delivery.
No trading job was manually run, no broker action or strategy change was made,
and no commit or push was requested for this repair.

## 2026-09-13 live scheduler verification and publication approval

After the user performed the administrator step and reported a clean audit,
an independent `node scripts/audit-scheduled-tasks.mjs --json` returned `[]`
with exit code 0. The prior administrator blocker is resolved: all 17 tasks
pass the configured checks, including unattended settings and watchdog timing.
The combined automation regression suite passed 114 tests; typecheck, scoped
lint and PowerShell syntax checks also passed.

The user authorized committing and pushing the automation repair. Publication
excludes the unrelated ready-to-buy changes, VRP telemetry, reference PDF and
private task/database backups. Signed-out execution, wake from sleep and the
next nightly Telegram delivery remain operational checks, not verified outcomes.

## 2026-09-22 Typesafe candidate-evidence pilot

Implemented the approved advisory-only background pilot after the user selected
minimal candidate evidence, weekday 15-minute checks, five candidates per scan
and 20 requests per London day. The feature remains disabled by default; no key
was inspected, live provider request sent or scheduled task registered.

The pinned Typesafe SDK/model use allowlisted technical claims and market facts,
strict input/output validation, no retries, redacted errors and fixed-origin
transport. A read-only SQLite reader selects exact scan-time provenance without
market/broker imports, future outcomes or mutable score backfills. A separate
fsynced ledger reserves quota before sending, deduplicates across restarts, caps
each scan even if its shortlist changes, and fails closed on corrupt accounting,
write failures, overlaps or clock rollback. Lock recovery is deliberately manual.

Added the one-shot worker, authenticated read-only endpoint and compact scan-page
advisory section. Existing scan responses/cache now retain optional scan IDs.
Old caches are still viewable but never matched by ticker alone. Browser results
are bound to exact scan identity; changed/stale evidence suppresses answers and
old in-flight responses cannot overwrite a newly selected scan.

Added only the optional pilot's batch launcher, task registrar and read-only audit.
The task definition uses S4U/limited privileges, IgnoreNew and a five-minute limit;
it is excluded from mandatory trading-health task manifests. SDK installation
and runtime SQLite dependency classification changed package metadata only.
No sacred files, schema, live trading records or existing task definitions were
edited. Pre-existing ready-to-buy changes, telemetry and reference PDF were left
untouched. Setup and recovery are in [TYPESAFE-INTEGRATION.md](TYPESAFE-INTEGRATION.md).

Verification: 229 focused tests passed; the full unit suite passed 2,261 tests
across 162 files with two existing opt-in tests skipped. Typecheck, scoped ESLint
and editor diagnostics passed. Four Pester 5.7.1 scheduler tests passed with mocked
registration, including quoted paths and child exit status. The real CLI returned
DISABLED and the compiled HTTP endpoint returned DISABLED without provider access.
Browser checks at 1440px and 375px passed for the new section's fit, keyboard
disclosure and old-response suppression using synthetic fetch responses. Preview
used a disposable database; initial route-interception misses produced missing
fixture-table errors, resolved for UI checks by stubbing fetch before page scripts.

Still unverified: live provider quality/key/billing/retention, real-snapshot
coverage, unattended S4U execution and first scheduled result. Upstream price-unit
correctness is not independently certified by this pilot. Installation reported
18 dependency vulnerabilities (3 low, 2 moderate, 9 high, 4 critical); no unrelated
dependency upgrade was attempted. Activation is a separate local credential and
operational check, not inferred from passing mocks. No commit or push performed.

## 2026-09-22 Typesafe controlled activation and health diagnosis

After implementation, the user configured the API key locally. Configuration
checks exposed only presence/validity flags, never the key. Initialized the
durable ledger and completed one authorized synthetic provider request with a
validated SUPPORTED response. This establishes authentication, not model quality,
billing or retention. Manual worker enablement was limited to child processes;
the saved configuration remains disabled and no pilot task was registered.

Ran the normal guarded dashboard scan using existing stored settings. The HTTP
client disconnected before completion; the scan continued and its saved snapshot
was verified before proceeding. No duplicate scan was submitted. The subsequent
real worker run returned INCOMPLETE_EVIDENCE and saved five exclusions without
additional paid requests. The ledger retained one total attempt and released its
lock. No order endpoint was invoked or trading setting changed.

Read-only diagnosis traced every shortlisted BLOCKED_DATA grade to RED system
health, caused by the CORE sleeve cap. Stored entry-value allocation reproduced
82.74% against the 80% limit; all open positions used USD. The health check uses
entry price times shares, not cash-inclusive equity or current market values.
Seven existing sleeve-limit tests passed. No health records, risk rules, holdings
or sacred files were changed to obtain a review.

Updated the integration guide with the verified activation state, worker versus
candidate status names and health-gate troubleshooting. A successful eligible
real-candidate assessment, its live deduplication check and unattended scheduling
remain pending. Preserve the ledger and existing safety policy when resuming.

## 2026-09-22 Publication readiness recovery

The initial push was stopped by the normal pre-push smoke check: system readiness
was BLOCKED with RED health, a 487-hour-old broker sync and no live price cache.
After the user requested recovery and publication, created a consistent local
SQLite backup before running the existing dashboard broker sync. It updated three
ISA holdings, created and closed none, and returned no account sync errors. No
broker orders were submitted. Avoided the separate package broker-sync command
because it can invoke protective-stop workflows.

Refreshed prices through the normal portfolio endpoint and verified three fresh
T212 cache entries and a current broker-sync timestamp. Readiness became WARNING;
no runtime code change or hook override was needed for those operational issues.
A fresh health assessment remained RED with CORE approximately 98% of invested
entry value against its 80% cap. The earlier 82.74% observation predates the broker
quantity refresh. Neither the portfolio allocation nor its risk policy was changed
to manufacture a passing health result.

Inspection also found that the health sleeve calculation uses invested entry value
while the entry gate uses at least account equity. This policy difference remains
unresolved and requires a separate decision, not a publication-driven rewrite.
The Typesafe pilot remains disabled and unscheduled, with real eligible-candidate
assessment and unattended activation still pending. Updated the integration guide
to distinguish operational readiness from trading health.

## 2026-09-22 Jev shadow picks and price calls

The user asked for Jev to pick trades and predict prices. The user was
unavailable to choose a control level, so this implements the repository
default: shadow mode only. Each paid review now also asks a TAKE/PASS choice
and a five-band 20-trading-day price score in the same request. Answers go to an
append-only, never-pruned JSONL file under the ignored pilot directory. Nothing
in grading, ranking, sizing, orders, stops or the dashboard reads them. The review
version was bumped to `candidate-evidence-v2` because the payload changed.

Shadow answers are validated separately; a malformed one leaves the evidence
answer intact and adds a flag. Fifty focused tests, typecheck and lint passed.
No live request was made for this change, so the real score response shape is
unverified until the first eligible review. The pilot remains disabled and
unscheduled. Scoring against `CandidateOutcome` is not yet built and needs
roughly 30 distinct signal days of recorded predictions.

## 2026-09-22 Health sleeve check aligned with risk-gate rule

With user approval, changed health check G1 (`checkSleeveLimits`) to the basis
documented in TRADING-LOGIC.md and used by risk-gates Gate 3: mark-to-market GBP
value over the larger of equity and non-HEDGE invested value. It previously
divided by invested entry value only, so a 56%-cash account with two CORE holdings
and one small HIGH_RISK holding read CORE 98% and stayed RED, blocking every
auto-trade session including buys that would diversify. Under the gate basis CORE
is about 43% of equity. Removed the single-sleeve exemption, which only existed
because the old basis always read 100%; a fully invested single-sleeve account
is now flagged. Caps, risk gates and sacred files are unchanged.

Full suite passed: 162 files, 2,265 tests, two opt-in skips; typecheck clean.
A fresh saved health check reads YELLOW (position size, cluster and sector
warnings remain). YELLOW does not block auto-trade, so scheduled sessions can
resume buying from the next UK session, still subject to every risk gate and the
two-attempt session cap.

## 2026-09-23 Jev shadow schedule activated

The user asked to start using Jev alongside auto-trades. The user was
unavailable to choose a control level, so it stays shadow-only: the pilot task
now scores each settled shortlist, and nothing in grading, sizing or orders
reads the results. The user registered `HybridTurtle-TypesafeReview` from an
administrator terminal after normal registration was denied. The first run
exited 0 with no recent snapshot and sent no request.

The audit falsely reported `PRINCIPAL_MISMATCH` because Task Scheduler stores
the bare local name. The audit now also compares SIDs; two Pester cases were
added and six passed. Every earlier shortlist was BLOCKED_DATA from RED health,
so tonight's scan should be the first real assessment. Scoring still needs about
30 signal days.

## 2026-09-23 Jev given an auto-trade veto

Performance was weak (29 trades, 34% win rate, -0.20 average R) and the user
explicitly asked for Jev in automated buys, within the guides. That overrides
the advisory-only default, before the planned 30-day record exists. Added
`src/lib/jev-entry-gate.ts`, called from auto-trade after grading and the
execution scan save, before the fresh live-price check. Jev can only remove an
A-grade buy: CONTRADICTED or MIXED evidence, or PASS probability at least 0.6.
It cannot add buys or change sizing, stops, gates or the session cap. It fails
open on any error, lock wait, budget or missing evidence, and shares the worker
ledger and 20-per-day budget. No sacred file was changed.

A code review caught the gate first placed after the live-price check, where
up to a minute of Jev waiting could let a stale price reach a market order. It
was moved before the check, with an ordering test. 163 files and 2,284 tests
passed; typecheck and lint were clean. A real-database smoke run sent no paid
request and released the lock. Enabled with `JEV_AUTO_TRADE_GATE=veto`. No real
veto decision has been observed yet. Compare 20-day returns of vetoed against
allowed candidates before keeping the rule.

## 2026-09-26 ETF-only auto-trading switch

The user asked for an option to trade only ETFs when needed. Added an
"ETF-only auto-trading" switch to Settings > Safety Controls, stored with the
existing kill switches, so no schema migration was needed. When on, scheduled
sessions still scan and grade everything but only buy ETF-sleeve candidates.
Skipped A-grade stocks appear as "ETF-only mode" in the Telegram summary. The
filter runs before the Jev gate and live-price check, so skipped stocks cost
nothing. Manual buys and existing positions are unaffected. Off by default.

The universe holds 58 active ETFs (9 with .L tickers, 49 without), including
leveraged or inverse funds such as SPXS and SQQQ. Several LSE-listed ETFs
without a .L suffix (for example EIMI, SGLN, CNDX) route to US sessions. That
is an existing routing quirk, noted for follow-up and not changed. The full
suite passed (2,291 tests), and an API toggle round-trip left the other
switches unchanged.

## 2026-09-23 Dependency security fix and Linux CI repair (recorded 2026-09-29)

CI had been failing at `npm audit --audit-level=high`: 18 advisories, including
Next.js remote-code-execution issues on Windows-hosted servers. Upgraded
`next` to 15.5.26 and overrode `@auth/core` (0.41.3; never loaded by next-auth
at runtime) and `deepmerge-ts` (8.0.2; Prisma CLI validated). `npm audit fix
--force` was rejected because it would downgrade Prisma. Once the audit passed,
five scheduler-audit tests failed on the Linux runner because Windows task paths
were joined with `/`. They now use `path.win32.join`. CI is green again.

## 2026-09-26 Beginner guide, desktop auth warning and Docker repair (recorded 2026-09-29)

Added `BEGINNER-GUIDE.md` with three paths: ideas only, Trading 212 with manual
buys, and fully automatic. A new user hit "Unauthorised", then "Too many
requests": their `.env` came from `.env.example`, where `DISABLE_API_AUTH` is
false. The rate limiter only runs with auth on. `start.bat` now warns about
this at startup.

The same user ran Docker, and the Docker path was broken in several ways:
- The image could not build, because `npm ci` ran `prisma generate` before the
  schema was copied in.
- `.env` and the live database were baked into the image.
- The app bound to 127.0.0.1 inside the container and was published on every
  interface.
- `BROKER_ADAPTER` defaulted to `mock`.
- A fresh container had no stock universe.

The fix adds `scripts/docker-start.mjs`, a loopback-only port, forced desktop
mode and first-run seeding. It was verified end to end as a new user: settings
saved, a full scan of 1,362 tickers ran, and the port could not be reached from
the LAN. Scheduled jobs remain Windows-only.

## 2026-09-29 Two-model review of this work (with Sonnet 5.5)

The user asked for a completeness review, cross-checked by Sonnet 5.5, with
every finding fixed. Findings, in priority order:

1. **Dashboard crash when paused.** The whole Dashboard crashed whenever a kill
   switch was on, or in Capital Preservation or Research mode. The Today card
   had no style for three decisions the API returns. Reproduced in the browser
   and fixed, with a safe default for unknown decisions.
2. **Jev veto effectively inert.** Six days of live data showed 6 reviewed
   buys, all allowed, and 12 answers, all `SUPPORTED`. `pick` tracked the
   scanner's own claim exactly. A claim-blind fourth question was tried and
   reverted the same day, because it did not stay in shadow mode:
   - Round 2 (Sonnet) asked for a live check first. The supervised
     `--synthetic` request invalidated every shadow answer.
   - It also flipped a synthetic evidence answer from SUPPORTED to MIXED, and
     MIXED is a live veto.

   The request is back to the proven three questions. The docs now state the
   evidence honestly. A proper claim-free test needs a separate request, which
   is a budget decision for the user.
3. **Native module on every auto-trade start.** Auto-trade loaded the native
   `better-sqlite3` module even with the veto off. The gate now loads lazily
   and fails open.
4. **Remaining fixes:**
   - Watchdog "zero trades" false alarms under ETF-only mode or vetoes.
   - The worker failed on lock contention and could be blocked by a dead holder.
     The lock is now reclaimed only when it is older than 10 minutes and its
     process no longer exists.
   - 12 beginner-guide inaccuracies, checked against the live UI.
   - Placeholder secret and Telegram values from `.env.example` are now caught
     at startup.
   - Warning against sharing a folder between Docker and the Windows install.
   - Auth-on mode could not scan, because progress polling was rate-limited.
     Reads are no longer limited.
   - An unguarded ledger save could discard vetoes already decided.
   - New `JEV_SKIPPED` audit phase.
   - Behavioural tests for both filters.
   - Accessible names and on/off state for the safety switches.
   - Validation-path diagnostics for `INVALID_PROVIDER_DATA`.
   - Misleading requirement text in `register-auto-trade.bat`.

Full suite 2,312 passed. Typecheck and lint are clean. The rebuilt dashboard
was re-tested in the browser.

## 2026-10-01 Stock selection and Jev assessment (with GPT-6.1 Sol)

The user asked whether the Jev integration and selection algorithms pick the
best stocks. The work ran as an independent-review loop with GPT-6.1 Sol. Full
findings are in
[the assessment](../reports/stock-selection-assessment-2026-10-01.md).

### Measurement had stopped
Outcome enrichment had enriched 0 of 28,952 cohort rows since 11 September: its
22:00 UTC same-day guard rejected every scheduled scan. Score backfill used the
latest score within plus or minus 2 days, so it could pick up a score computed
after the scan. Its fixed 500-row batch never reached the cohort either.

### Fixes
- **Enrichment guard:** now accepts pre-open, intraday and post-close scans
  only when the scan price is explained exactly. Intraday (inside the scan
  day's range) is checked before pre-open, after reviewer round 2. Pre-open also
  needs the scan clock to be before the listing's regular open (US or London
  only), after reviewer round 3.
- **Enrichment throughput:** each claimed page is expanded to all eligible rows
  of its tickers, so one fetch serves every scan of a ticker; 400 tickers a
  night.
- **Score backfill:** now point-in-time and matches all unscored rows.

A rehearsal on a database copy with real prices enriched 342 of 391 rows and
scored 47,291. UK rows were checked on real bars and all 64 were accepted. The
cause of the 49 rejections was not established.

The first live run (1 October, 23:00 UK) finished in 334 seconds: 47,291 rows
scored, 5,664 enriched (including 362 London rows), 0 errors. 653 rows were
rejected as `SCAN_PRICE_UNEXPLAINED` and 23 as `PRE_OPEN_UNPROVEN`. No
pre-cohort row was touched. NCPL labels (+122–166% in 5 sessions) look like an
unadjusted corporate action and were added to decision D8.

### Money-safety fix
Seven stocks (ASML, NVO, RIO, FCX, MP, REMX, PICK) priced from one listing were
mapped to a different broker listing, so stops would land in the wrong units.
Auto-trade and the manual Execute route now refuse such buys. None had been
bought by auto-trade or the Execute route; ASML has two imported January
trade-log records.

### Evidence
Development window, recomputed returns, grading-time scores, holdout untouched.
These are in-sample associations from one period, not proven skill:
- `rankScore`, the auto-trade buy order, shows no positive association.
- Grading-time FWS and NCS show a small, consistent positive association.
- A high volume ratio goes with worse 20-session returns.
- An early "A-grades lose money" result came from unadjusted corporate actions
  and was withdrawn. The 35% exclusion rule used instead was chosen after
  seeing those outliers, so it is a sensitivity check; with nothing excluded
  the A-grade proxy is negative again, so its sign is unresolved.

### Open decisions
Nine decisions are listed in the report, including the buy order, the
always-true relative-strength gate, the score-age limit, the demotion bypass,
mixed price bases, mapping corrections, Jev's role and historical relabelling.

### Verification
Full suite 2,332 passed (2 skipped); typecheck and lint clean. Reviewed over
four rounds with GPT-6.1 Sol, which judged further review diminishing-return
in round 4, subject to the live run (since verified).

## 2026-10-05 Jev and decision-quality review (with Claude Sonnet 5.5)

The user asked how to improve buy and sell decisions with Jev, what successful
automated systems do, and whether to combine day and long-term trading. The
work ran as an independent-review loop with Claude Sonnet 5.5. Full findings
are in [the review](../reports/jev-and-decision-review-2026-10-05.md).

### Findings
- **Jev is inert as a veto:** its pick matched the stored grade on 19 of 19
  graded candidates; highest PASS on an A-grade was 22% against a 60% threshold.
- **Entries, not exits, drive most losses:** 12 of 20 trades with local bars
  never closed above +0.5R (mean −0.81R). The stop level at exit is a path
  label, so an early "trailing exits lose" comparison was withdrawn after
  review.
- **Unlogged trail change:** commit `4280812` (26 April) lowered the trailing
  stop from 2.0 to 1.5 × ATR. Docs, the trailing-stop panel and the analyst
  prompt still said 2 × ATR; the backtests still use 2 × ATR.
- **Day trading:** not recommended (evidence, costs, daily-bar design).

### Changes
- Docs, `TrailingStopPanel.tsx` and the analyst prompt now state the live
  multiple (the prompt's `LOCK_08R` description was also wrong).
- Comment-only fix in `stop-manager.ts`; retrospective sacred-log entry.
- New read-only scripts: `scripts/research/jev_scorecard.py` (pre-registered)
  and `scripts/research/live_trade_review.py`.

No live buying or selling behaviour changed. Open decisions N1–N8 are in the
review.

### Decisions applied (same day)
The owner approved the review's recommendations for every open item. Applied
after checking each against data:
- **Live, block-only:** relative strength must be at least level with SPY (the
  threshold was 0 on a 0–100 scale); scores older than 36 hours and earnings
  soon (confirmed in 3–5 days, or unconfirmed within 2) block A-grade; US
  sessions take US listings only.
- **Kept advisory:** the low-efficiency demotion. It would have removed 17 of 30
  recent A-grades, and demoted A-grades did no worse.
- **Not changed after measurement:** the trailing stop (a development smoke run
  found 2.0 × ATR, trail-after-+1R and Chandelier all worse), the price basis
  (90% of instruments unaffected) and the 7 blocked listings.
- **Research:** historical outcome scores re-scored point-in-time after a
  database backup (62,598 changed; 2,311 rows from 17 May to 14 September had
  no score from within 2 days before the scan and are now unscored, as the
  no-look-ahead rule requires); backtests use the live trailing multiple; new
  pre-registered `scripts/research/prospective_shadow_tests.py` (signals from 6
  October; intervals corrected for six tests; expect 6–12 months before most
  gates can be met).
- **Jev:** kept as is.
- **Found:** the local `DailyBar` table stops at 2 September (not refreshed
  nightly); the shadow tests fetch prices at run time instead.

### CI audit (same day)
CI had failed since 3 October on two new advisories. esbuild (dev server file
read on Windows) is fixed by updating `tsx` within its existing range (esbuild
0.28.2). braces (GHSA-vfj7-8cjw-p6xm) has no patched version, and npm's only fix
is a breaking Tailwind v4 migration. It is reached only through build-time
globbing of our own config, so it is allowlisted in the new
`scripts/ci-audit.mjs`. CI fails again after 2027-01-05 so the exception is
reviewed. Any other high or critical advisory still fails CI.

## 2026-10-08 Trade logic efficiency review (with Claude Sonnet 5.5)

The user asked whether the trading logic is working and efficient, judged from
trade history, and what successful traders do. Two review rounds with Claude
Sonnet 5.5. Full findings are in
[the review](../reports/trade-logic-efficiency-review-2026-10-08.md).

- **Results:** auto-trade buys average −0.40R (n=19). Their interval just
  excludes zero; pooled with manual trades it does not.
- **Losses:** most are breakouts that fail within days. Acting on the existing
  failed-breakout flag would have helped 7 of 8 faithful real trades (+0.33R),
  but scored −0.08R in the development simulation. It is now a frozen forward
  test (`FAILX`); the earliest conclusion is about February 2027.
- **Entry timing:** a replay of the real buys explains little of the gap;
  next-open entries helped 9 of 21.
- **Sizing:** the 20% notional cap binds, so risk per trade is 0.6–2.0% and
  grows with volatility.
- **Equity:** July–August falls look like withdrawals [unverified]. They keep
  the nightly drawdown alert, the CRITICAL drawdown alert and the evidence
  verdict permanently on.
- **Research tools:** `yahoo_daily.py` (the app's listing mapping),
  `shadow_sim.py` (shared exit engine), `live_entry_replay.py` and
  `failed_breakout_exit_review.py`. `prospective_shadow_tests.py` priced mapped
  tickers from the wrong listing; that is fixed.

No live behaviour changed. Decisions N1–N5 are in the review.

### Decisions applied (same day, owner approved all recommendations)
- **Nine-month view:** the trade log (139 sells since 15 January) shows −£42
  realised. AutoInvest liquidation was in January, API trades from March to
  May made +£48, everything since June −£73. Lifetime of the account: £1,023
  deposited, £744.28 withdrawn, about −£68.
- **Withdrawals confirmed** with a read-only Trading 212 cash-history fetch
  (2 requests; new `scripts/collect-cash-transactions.ts`, guarded like the
  reconciliation collector). They are stored in `AppSetting` `capital-events.v1`
  after a database backup.
- **New `src/lib/capital-adjusted-drawdown.ts`** (time-weighted index) feeds
  the nightly alert, the alerts page, the equity-curve card and the evidence
  verdict.
  - Trading drawdown is about 13%, not 79%, so the alert is now a WARNING.
  - The card shows trading change and withdrawals separately.
  - A 5%+ one-step fall with no recorded cash movement prompts a refresh.
  - Every drawdown consumer starts at the first broker snapshot (seed-row guard).
  - Refresh the events after any deposit or withdrawal.
- **Sizing:** tested, not changed (stop width does not predict R).
- **`ready-to-buy.ts`:** the weekday-hours change is kept; it is manual-panel
  only.
- **Restart check** added to `prospective_shadow_tests.py`: LIVE alone, one entry per ticker per 56 days, at least 30 candidates on 15 dates and 15 tickers, 95% lower bound above zero.
- **New recommendation, needs owner decision:** pause new buys with
  CAPITAL_PRESERVATION until the restart check passes.

## 2026-10-08 One-time holdout test

The owner asked whether the history could show where the rules go wrong. Five
hypotheses were frozen in `scripts/research/holdout_test.py` (commit
`5cd374f`) and run once on the untouched August–September holdout. Only H5,
selling automatically on the failed-breakout flag, passed (+0.13R per trade,
interval +0.03 to +0.23, 531 trades). NCS ordering, FWS (reversed sign) and
"breakouts underperform" did not hold. Every filter-passing candidate lost 3.2%
on average in that period. The holdout is now seen. Decisions are in
[the report](../reports/holdout-test-2026-10-08.md).

### Failed-breakout auto-exit (same day, owner approved)
The one change that passed the holdout is live: an auto-trade position whose
breakout fails (a close back below the trigger within 5 days, under +0.5R) is
sold at the first session after the nightly flag.
- It only runs during regular hours, sells only the position's own shares,
  confirms the sale, and restores the stop if the sale isn't confirmed.
- New `src/lib/failed-breakout-exit.ts` and `Trading212Client.sellAtMarket` /
  `heldQuantity`; Step 0 in `src/cron/auto-trade.ts`.
- The nightly detector no longer flags a position without a live price.
- Two review rounds with Claude Sonnet 5.5: the three P1s were fixed before
  release, and the second round said "Safe to ship: YES".
- The other holdout ideas (NCS ordering, FWS, waiting for pullbacks) were not
  adopted, because they didn't hold on untouched data.

## 2026-10-08 Simplification: prediction engine, AI analyst and research pages removed

The owner asked whether the app should be simpler, then said "go with your
recommendation" (S1–S4 in
[the simplification report](../reports/simplification-inventory-2026-10-08.md)).
- **Removed:** about 139 files and 28,900 lines.
  - **S1:** the prediction/ML engine, its API and UI panels, Kelly sizing in the
    manual Buy dialog, the RL badge, the Danger and TDA badges, and nightly
    Steps 7b–7f.
  - **S2:** the AI analyst and seven Telegram commands.
  - **S3:** 11 research and audit pages, plus the libraries only they used.
  - All of it is recoverable from git history.
- **Corrections:** the inventory had said prediction was "not reached by
  trading"; nightly did retrain it, though auto-trade never imported it.
  TRADING-LOGIC.md had claimed the prediction layers could block Auto-Yes, which
  did not match the code.
- **Kept:** the news fetcher (moved to `src/lib/news-fetcher.ts` for the
  earnings gate), `GET /api/backtest` (Telegram `/backtest`), packages/model
  (the Settings "Model Layer" toggle), VPIN and sentiment panels, and the module
  system.
- **One behaviour change:** manual buys no longer get Kelly-reduced sizes
  (the setting was on). Auto-trade never used Kelly.
- **S4:** `prospective_shadow_tests.py` was amended before any forward outcome
  existed. It compares a simple CORE rule (bullish, above MA200, ADX > 20,
  triggered without chasing more than 0.8 ATR, FAILX exits) with the A-grade
  selection. Bonferroni is now over eight comparisons; switch only on CORE NOT
  WORSE. A June smoke run (not evidence) showed CORE +0.08R (n=196) and A-grade
  +0.08R (n=27).
- **Follow-ups:**
  - six modules that were unused before this work;
  - the Plan page's live-price request returns 400 (likely more than 50 tickers);
  - system-status reports "T212 Sync 385h ago";
  - every stored Scan has regime BULLISH.

### Follow-up fixes (same evening)
- **T212 Sync warning (385h):** a false alarm. The scheduled syncs read
  holdings successfully, but only the manual sync button recorded the time.
  `syncClosedPositions` now records it for each account read successfully.
- **Plan page live prices:** the page sent 61 tickers to a 50-ticker endpoint
  and got a 400. New `src/lib/live-prices-client.ts` sends batches of 50, one
  after another; used by the Plan and Scan pages.
- **Plan briefing card:** it read fields `/api/modules` doesn't return, so it
  always showed "Regime UNKNOWN", "0/0", "buying blocked" and "Risk budget
  full". It now uses today-directive (regime and health) and `/api/risk`
  (budget). Held tickers are left out of its READY chips.
- **Plan "You have a trade today":** it could suggest a stock already held
  (PLTR). TodayPanel now leaves held tickers out.
- **Every scan BULLISH:** checked, not a bug. Recomputed from Yahoo SPY and
  VWRL.L, all 111 trading days since May were BULLISH (SPY never closer than
  4.3% above its 200-day average).
- Removed the six components and hooks that were already unused.
- Not changed:
  - `/api/scan` returns 404 when the cache is stale (by design);
  - the midday sync reports "PRTS: closure accounting pending -
    MULTIPLE_SELL_ORDERS" on each run.

## 2026-10-09 Would ETF-only trading be better? (review loop with Claude Sonnet 5.5)

Answer: no, not by moving the breakout system to ETFs. Buy-and-hold index ETFs
beat the account by 16–17 points from 17 May to 8 Oct (VUAG +7.2%, VWRL +6.3%;
account time-weighted −9.7%).

- **Breakout evidence:** ETF breakouts were not better than stock breakouts,
  but with 21 signals on 9 dates the result is inconclusive.
- **Recommendation:** core and satellite, with the core held outside the
  connected account. The sync adopts every ISA holding, and nightly trails
  stops on all open positions. CNDX was stopped out this way.

Found and handled:
- **ETF-only mode would buy nothing.** The 4 "buyable" ETFs map to broker
  tickers Trading 212 doesn't have, and the 8 other ISA-eligible ETFs aren't
  mapped. No UK instrument (0 of 50) has a valid broker ticker.
- **Likely invalid broker tickers:** about 190 of 1,002 are absent from the
  T212 instrument list (legacy codes, e.g. META = FB_US_EQ). VTRS was rejected
  with a 404 on 28 Sep.
- **Fixed:** every buy path (auto-trade, manual execute, nightly pyramid adds)
  treated UK prices as pence. London ETFs quoted in GBP or USD (VUAG, CNDX)
  would have been ordered at about 100× size. New
  `ukLineUnitsIssue` / `getT212LineCurrency` block any UK line not quoted in
  GBX; missing data blocks too (fail closed). No change today.
- **Follow-ups:**
  - valuation of held GBP/USD London lines;
  - the snapshot is re-read on every call;
  - owner decisions D1–D4 in
    [the report](../reports/etf-only-assessment-2026-10-09.md).

### Owner approved D1–D4 (same day)
- **Instrument list:** refreshed from Trading 212 (one read-only call, 18,481
  instruments).
- **Repair script:** gained `--include-unknown`, plus a rule that each
  stock's broker line must be in the same market (US/non-US) as its price
  listing.
- **Data fixes:** 136 broker tickers repaired; 90 US currencies filled from
  the broker list. EQQQ.L and HMWO.L mapped to their pence-quoted lines.
  Database backed up first (`prisma/backups/dev-pre-ticker-repair-2026-10-09.db`).
- **Buyable now:** 449 CORE, 359 HIGH_RISK and 2 ETFs. UK shares are buyable
  by auto-trade for the first time.
- **INRG and SGLN left unmapped:** bare London tickers would be routed to US
  sessions. Needs a sacred-file change to `isStockForSession`.
- **D1:** steps for the owner in the report; nothing traded.
- **D4:** not needed.

### Untradable instruments removed from the active universe (same day)
- **The 242 rows with non-existent broker codes:** none had a correct
  Trading 212 match. They are US ETFs UK retail investors can't buy,
  leveraged/inverse products, partnerships and preference shares, and
  micro-caps T212 doesn't list.
- **Fix:** the 62 active ones were deactivated, and all 242 invalid codes were
  cleared. Undo file:
  `prisma/backups/untradable-instruments-undo-2026-10-09.json`.
- **Active universe:** CORE 627, HIGH_RISK 378, ETF 18.
- **Buyable in the ISA:** 529 CORE, 369 HIGH_RISK, 2 ETFs.
- **Still open:** 82 active instruments are unmapped; 37 are not ISA-tagged.
- The Watchdog auto-restart was also re-enabled (stale failure budget from 24
  June cleared, owner approved).

## 2026-10-14 Could Needle (cactus-compute/needle) help auto-trading? (review with Claude Sonnet 5.5)

Answer: no, not for buy or sell decisions.
- **What Needle is:** a small on-device model for tool calling, text
  extraction, embeddings and speech. It does nothing for numeric or
  time-series prediction.
- **The only language-model step on the trading path is Jev,** and it hasn't
  changed a trade: 20 allows, 0 vetoes. Only 32 of its 70 ledger reviews
  reached the model.
- **Jev's check is close to circular:** a claim the app wrote from its own
  scan data, checked against that same data. Its one MIXED verdict (ACVA)
  became SUPPORTED on the next scan, 30 minutes later.
- **The only natural fit is plain-English Telegram commands.** That improves
  no trade, and Needle's own docs say the base model can invent argument
  values, which is a risk on a live account.
- **No code changes.** [Report](../reports/needle-assessment-2026-10-14.md).
  The Jev keep-or-remove decision in late October remains the relevant lever.

## 2026-10-14 How to turn HybridTurtle into a money-making machine (review with Claude Sonnet 5.5)

- **Scale & expectancy math (`M1`):** At `£219.51` ISA equity (`SMALL_ACCOUNT`
  20% `CORE` notional cap → ~£44 position → `1R` ≈ £2.20 on a 5% stop), even a
  +0.25R to +0.30R edge over 80 trades/yr earns £44–£53/yr before FX. Across 37
  closed positions (`E[R] = -0.20R`, −£45.84; 22 auto-trades at 18.2% win rate,
  `E[R] = -0.38R`, −£42.14; estimated 0.15%/side USD FX drag ~£15.82 = 35% of
  loss), the buy signal is unproven while passive zero-FX UK index ETFs (`VUAG`
  +7.2%, `VWRL` +6.3%) beat the account's −8.76% TWR (17 May – 13 Oct) by 15–16
  points. The £219 ISA is a live testbed to prove positive R-expectancy before
  scaling capital.
- **What is working:** Failed-breakout auto-exit (`FAILX`, live since 8 Oct)
  has already executed 2 live exits (`NTAP` at −0.45R / −£1.03 on 9 Oct; `LCUT`
  at −0.25R / −£0.56 on 13 Oct), cutting both losses well before −1.0R. `PLTR`
  stop is ratcheted above entry (+0.84R locked in).
- **Fixed (`M3a`):** `TypesafeReviewSource.latest()` in
  `src/lib/typesafe-review-source.ts` now filters for `stock.t212Ticker IS NOT
  NULL AND stock.t212Ticker != '' AND stock.isaEligible = 1` (14 of 32 answered
  Jev reviews in `ledger.json` had been spent on unmapped/non-ISA stocks like
  `OCDO.L`, `SHEL`, `PSON.L`, `COLO-B.CO`).
- **Fixed (`M3b`, dry-run):** `scripts/repair-t212-tickers-from-instruments.ts`
  gained `--include-unmapped`, restricted `.L` currency matching to `GBX`/`GBp`
  (rejecting GBP-line ETFs like `VUSA` and `VUAG.L`), and refused to auto-map
  bare non-US tickers or EU/AU listings without a trading session. Dry-run
  identifies 29 of 33 unmapped `.L` stocks ready to map.
- **Owner decisions (`D1`–`D4`):** documented in
  [the report](../reports/money-making-machine-plan-2026-10-14.md) and backed by
  `scripts/research/money_machine_audit.py`.

### Owner approved D1–D4 (same day)
- **Backup:** `prisma/backups/dev-pre-d1-d4-2026-10-14.db` and
  `prisma/backups/d3-universe-hygiene-undo-2026-10-14.json`.
- **D1 (`CAPITAL_PRESERVATION`):** `User.operatingMode` set to
  `CAPITAL_PRESERVATION`. New auto-buys are paused; Step 0 failed-breakout
  auto-exits, nightly stop ratcheting, midday sync, and evening scans keep
  running so the forward tests continue to collect evidence.
- **D2 (29 FTSE `.L` stocks mapped):** Applied `--include-unmapped --apply`,
  mapping 29 pence-quoted FTSE stocks (`OCDO.L`, `PSON.L`, `LLOY.L`, `RR.L`,
  `GLEN.L`, `BATS.L`, `SHEL.L`, `REL.L`, etc.).
- **D3 (93 non-buyable / misrouted rows deactivated):** Deactivated the 31
  EU/AU rows, 21 bare UK rows (including `SHEL`, `RIO`, `REL`), 34 non-ISA US
  rows, and 7 non-GBX/unmapped ETFs. Active universe is now **926 rows (`CORE`
  556, `HIGH_RISK` 368, `ETF` 2), 100% buyable (0 misrouted)**.
- **D4 (`us-close` paused):** `auto-trade-task.bat` skips `us-close` (`exit /b
  0`) unless `PAUSE_US_CLOSE=0`.

## 2026-10-14 Efficiency audit & comparison with systematic trend-following systems (review with Claude Sonnet 5.5)

- **Comparison with successful automated systems:** Documented in
  [reports/efficiency-and-benchmark-comparison-2026-10-14.md](../reports/efficiency-and-benchmark-comparison-2026-10-14.md)
  across six dimensions: (1) decoupling daily indicator computation from
  intraday execution (`O1` optional sacred-file proposal to filter `runFullScan`
  by session market so UK sessions scan 41 `.L` stocks instead of 926), (2)
  resting stop-limit entry orders vs market-on-poll, (3) cross-sectional
  relative-strength ranking vs overfitted composite scores (`S4` forward test),
  (4) volatility-parity sizing vs the 20% notional cap (`O2`), (5) asymmetric
  exits (`FAILX` live + `LATE`/`CHAND` in `E1` forward test), and (6) keeping
  cost-to-risk under 2% of `1R`.
- **Fixed (`E1` — `src/lib/health-check.ts`):** `checkPositionSizes` (`C3`),
  `checkClusterConcentration` (`G2`), and `checkSectorConcentration` (`G3`)
  previously divided by invested-only `totalValue` (and `G2`/`G3` used raw
  un-normalised entry prices), guaranteeing a false `YELLOW` health check on any
  4-position `SMALL_ACCOUNT` book ($1/4 = 25\% > 20\%$ cap). They now use
  mark-to-market GBP prices over `Math.max(equity, nonHedgeInvested)`, matching
  `risk-gates.ts` and `G1`.
- **Fixed (`E2` — `src/lib/position-sync.ts`, `src/cron/midday-sync.ts`,
  `src/cron/nightly.ts`):** `syncClosedPositions()` already fetched
  `getAccountSummary()` via `dualClient.fetchBothAccounts()`, and `midday-sync`
  immediately called `refreshUserEquityFromBroker()`, hitting `GET
  /equity/account/summary` twice within 1 second and tripping an HTTP 429
  rate-limit retry on every run. `syncClosedPositions()` now persists
  `User.equity` from the already-fetched summary when all configured accounts
  succeeded, and `midday-sync`/`nightly` reuse `result.equityRefreshed`.
- **Fixed (`E3` — `src/lib/position-sync.ts`,
  `src/app/api/system-status/route.ts`):** `rehydrateT212PriceCache()` now
  merges newer on-disk prices from `prisma/cache/t212-prices.json` (throttled to
  once per 30s) even when the in-memory map already has entries, and
  `/api/system-status` allows up to 90 minutes (`5400s`) to match the hourly
  background cron cadence.

### Owner approved O1 & O2 (same day)
- **O1 (`src/lib/scan-engine.ts`, `src/cron/auto-trade.ts`):** Added optional
  `universeFilter` to `runFullScan`; trading sessions filter by
  `isStockForSession` before fetching Yahoo bars (cutting UK session scans from
  926 stocks to 41 `.L` stocks), while the 20:00 `scan` session and `/api/scan`
  still scan all 926 stocks.
- **O2 (`src/types/index.ts`, `src/lib/allocation-score.ts`):** Lowered
  `SMALL_ACCOUNT` `riskPerTrade` from `2.0%` to `1.0%` to align with the 20%
  `CORE` notional cap and equalise pound risk across 5%–10%+ stop distances.
- Logged in `docs/SACRED_FILE_CHANGES.md`.

## 2026-10-15 Algorithm audit: look-ahead and self-inclusion fixes (review with Claude Sonnet 5.5)

- **Overnight live verification:**
  - `PLTR` closed at a profit on 14 Oct 19:18 UTC via its ratcheted trailing
    stop (`$200.05` fill vs `$190.61` entry = **+0.83R / +£2.45**).
  - `V` (entered 13 Oct @ `$393.42`, trigger `$392.84`) closed below its trigger
    and was flagged by the nightly breakout-failure detector; scheduled for
    automatic `FAILX` exit at the 14:45 UK (`us` open) session today.
- **Fixed (`A1` — `chasingLastN` tautology in `src/lib/snapshot-sync.ts`):**
  `chasingLastN(data, 20, 5)` included today's bar (`data[0]`) in both the
  20-day high and the 5-day check (`i = 0..4`), causing **26 of 26 (100%)**
  triggered breakouts in last night's `Snapshot` to be flagged `chasing20Last5 =
  1` and suffer an automatic +5 to +10 FWS extension penalty. It now inspects
  `data.slice(1, breakoutPeriod + 1)` so fresh Day-1 breakouts are not
  penalised as "chasing".
- **Fixed (`A2` — self-diluted `volumeRatio` in `src/lib/snapshot-sync.ts`):**
  `volumeRatio` averaged over `data.slice(0, 20)` (including today's surge bar
  in the denominator), whereas `market-data.ts` used `dailyData.slice(1, 21)`.
  Aligned `snapshot-sync.ts` to `data.slice(1, 21)`.
- **Fixed (`A3` — look-ahead bias in `failedBreakoutAt` in
  `src/lib/market-data.ts`):** `getTechnicalData` checked `dailyData[i].high >=
  twentyDayHigh` (`i = 7..3`), where `twentyDayHigh` (`max(high[0..19])`)
  included future bars relative to day `i` and missed days `1..2`. It now walks
  `i = 1..5` newest-to-oldest against the causal rolling prior-20-day high at
  bar `i` (`getPriorNDayHigh(dailyData.slice(i), 20)`).
- **Fixed (`A4` — 3.5-minute CLI hang from startup pre-cache in
  `src/lib/market-data.ts`):** In this morning's `08:20` `uk` auto-trade run,
  Gate 3a (`CAPITAL_PRESERVATION`) exited in 7ms, but importing `market-data.ts`
  armed the 3s `autoPreCache()` timer, keeping the process alive for 205.6s to
  fetch 926 tickers. `shouldSkipStartupPreCache` now automatically skips when
  `process.argv[1]` is under `src/cron/` or `scripts/`. Also truncated raw HTML
  Yahoo error dumps in `getDailyPrices` to 160 chars.
- **Fixed (`A5` — mark-to-market drift tolerance in `checkPositionSizes` `C3`
  in `src/lib/health-check.ts`):** Added `POSITION_SIZE_DRIFT_TOLERANCE = 1.10`
  (10% relative drift above the entry cap, i.e. 22% on a 20% cap) so a +1%
  mark-to-market gain (`VEEV` at 20.47% of equity) does not flip `HealthCheck`
  to `YELLOW`.

## 2026-11-03 — Broker-sync silent-failure hardening + FX-drag evidence

- **Problem:** every midday sync since ~29 Oct hit the zero-positions guard in
  `src/lib/position-sync.ts` silently (phantom OPEN `VEEV`). Equity and
  `lastSync` went stale while HealthCheck stayed GREEN.
- **Fixed:** the zero-positions guard now alerts (`BROKER_SYNC_FAILURE`,
  24h throttle) and proceeds only when the account summary confirms the
  account is flat (`isBrokerFlatConfirmedBySummary`).
- **Added:** H6 broker-sync freshness check (per account, YELLOW only, 72h).
  Nightly YELLOW Telegram now lists the non-green checks
  (`describeHealthIssues`).
- **Added:** midday-sync alert when position sync fails closed on all accounts
  (`findBrokerUnreachableErrors`). The heartbeat stays `OK` because drift
  detection depends on it.
- **Evidence (read-only):** 40 of 41 closed trades are non-GBP. Estimated
  round-trip FX (0.15%/side) averages 0.074R (max 0.60R).
  `realisedPnlR` is gross price-R, so the true net expectancy is about
  -0.21R, not -0.135R. No gate added; an advisory FX-in-R display is pending a
  user decision.
- Reviewed independently (claude-sonnet-5.5, 2 rounds). Tests: 305/305, tsc
  and lint clean.

## 2026-11-30 - Stripped-down OpenRouter Intelligent Investing & Trading reset

- Rebuilt the user-facing application around the operator's "Intelligent
  Investing & Trading" framework powered by OpenRouter while preserving all
  load-bearing safety infrastructure (broker sync, database backups, scheduled
  tasks, sacred risk files, and `CAPITAL_PRESERVATION` buy lock).
- Added core advisor modules under `src/lib/advisor/` (`system-prompt.ts`,
  `sizing.ts`, `store.ts`, `openrouter-client.ts`, `market-context.ts`) with
  encrypted-at-rest OpenRouter API key storage via `AppSetting` + `crypto.ts`
  (no Prisma schema migration), verified Yahoo Finance GBp/GBP/USD quote
  grounding (filtering LSE zero-volume NAV glitches and flagging USD-on-LSE
  FX hazards), a GBP risk-first position sizing calculator, and a persistent
  Decision Journal.
- Added `/api/advisor/{context,chat,settings,journal}` routes and stripped the
  top-level navigation (`src/types/index.ts`, `Navbar.tsx`, `src/app/page.tsx`)
  down to 4 clean tabs: Advisor (`/advisor` with 9 one-click Operating
  Commands), Portfolio & Sizing (`/advisor/portfolio`), Decision Journal
  (`/advisor/journal`), and Settings (`/advisor/settings`). The OpenRouter
  analyst is strictly advisory-only; the user retains final authority over all
  Trading 212 orders.
- Verification: `npx vitest run src/lib/advisor/advisor.test.ts` (12/12 passed),
  `npm run typecheck` (passed), scoped ESLint (passed), `npm run build`
  (compiled cleanly, 38 static pages), and read-only SQLite check confirmed
  `operatingMode=CAPITAL_PRESERVATION`. Supports both OpenRouter (with live
  catalog picker + custom slug) and local Ollama (`/api/tags` auto-detection
  + `/api/chat`).

## 2026-12-02 - 100x AI Advisor Desk upgrade (Phases 1-3)

- Phase 1 (Grounding, Visual Scorecard & Spend Guard): added best-effort
  Yahoo Finance fundamentals and next earnings date (`yahoo-finance2`
  `quoteSummary`, 1h cache) plus verified `ATR14` and `10d/20d` swing lows in
  `src/lib/advisor/market-context.ts`; added OpenRouter `:online` web-search
  toggle + citation extraction in `src/lib/advisor/openrouter-client.ts`;
  added monthly USD/GBP AI spend ledger and warning cap in
  `src/lib/advisor/store.ts`; added structured 100-Point Scorecard parser
  (`src/lib/advisor/scorecard.ts`) and pure React `AdvisorMarkdown.tsx` +
  `ScorecardCard.tsx` components.
- Phase 2 (Adversarial Multi-Model Committee): added
  `POST /api/advisor/committee` running Lead Analyst (Bull/Base + Scorecard)
  against a configurable distinct-family Devil's Advocate model (Bear/Risk
  Verdict) with side-by-side rendering and 2-click confirmed Trading 212
  execution cards (`BUY / SELL / SET_STOP`).
- Phase 3 (Briefings & Closed-Loop Autopsy): added `POST /api/advisor/briefing`
  for one-click Evening and Weekly Telegram briefings (stop-ratchet check +
  earnings radar + plain-English verdict) and
  `POST /api/advisor/journal/autopsy` to fetch live prices against logged
  Decision Journal entries and benchmark against `VWRL.L`.
- Verification: `npx vitest run src/lib/advisor/advisor.test.ts` (17/17 passed),
  scoped ESLint, `npm run build`, and `npm run typecheck` all passed. Zero
  sacred files modified; `CAPITAL_PRESERVATION` remains active.

## 2026-12-02 - Rule-Bound AI Portfolio Autopilot

- Extracted shared deterministic Trading 212 executor `src/lib/advisor/executor.ts`
  and added `src/lib/advisor/autopilot.ts` + `/api/advisor/autopilot` +
  `scripts/run-advisor-autopilot.ts` (`npm run advisor:autopilot`) +
  `AutopilotPanel.tsx` on `/advisor/settings` and `/advisor/portfolio`.
- Supports three explicit modes stored in `AppSetting` (`ADVISORY` default,
  `STOPS_ONLY`, and `FULL_AUTOPILOT`) with deterministic server-side guardrails
  the LLM cannot override: monotonic stops only, `CORE` holdings kept stop-free,
  no leverage/cash-capped buys, 2.0% hard risk ceiling, configurable max orders
  and GBP buy budget per cycle, minimum 100-point scorecard gate for buys,
  BEARISH regime buy block, optional 2nd-model Devil's Advocate Critic veto,
  full ExecutionLog + Decision Journal persistence, and Telegram run summaries.
- Verification: `npx vitest run src/lib/advisor/advisor.test.ts` (19/19 passed),
  scoped ESLint, `npm run build`, `npm run typecheck`, clean client bundle
  check, and live dry-run on port 3005. Zero sacred files modified.

## 2026-12-02 - Autopilot hardening and scheduled unattended execution

- Closed all critical and high gaps from the system audit:
  1. Fail-closed live Trading 212 broker gate in `src/lib/advisor/autopilot.ts`
     (aborts and alerts Telegram rather than trading on stale DB fallback).
  2. Concurrency mutex (`advisor.autopilot.lock.v1`, 5-minute TTL) and rolling
     24-hour executed order & GBP spend caps across repeated runs.
  3. Regular exchange market-hours gate (`isExchangeOpenForBuy`: LSE
     08:05-16:25 London, US 09:35-15:55 New York) for autonomous `BUY` orders,
     minimum 1.5% anti-whipsaw stop distance (`MIN_STOP_DISTANCE_PCT`), and
     automatic GTC stop-restoration rollback if a `SELL` order fails after
     cancelling existing stops (`src/lib/advisor/executor.ts`,
     `src/lib/advisor/trade-proposal.ts`).
  4. Hard monthly OpenRouter spend-cap circuit breaker (`overCap` pauses
     autonomous calls and notifies Telegram) and clarified legacy scanner
     `CAPITAL_PRESERVATION` wording in `formatLiveContextForPrompt`.
  5. Registered two Windows Scheduled Tasks via
     `scripts/register-advisor-autopilot-task.ps1` +
     `scripts/run-advisor-autopilot.bat`: `HybridTurtle-AdvisorAutopilot-Midday`
     (Mon-Fri 15:30) and `HybridTurtle-AdvisorAutopilot-Evening` (Mon-Fri 20:15).
- Verification: `npx vitest run src/lib/advisor/advisor.test.ts` (21/21 passed),
  scoped ESLint, `npm run build`, `npm run typecheck`, zero client-bundle env
  leaks, and both Windows Scheduled Tasks verified `Ready`. Zero sacred files
  modified.

## 2026-12-03 - Telegram volume reduction

- Legacy `ORPHAN_T212_FILL` and `TRADE_TRIGGER` alerts are now stored in the
  database only (`MUTED_LEGACY_TELEGRAM_TYPES` in `src/lib/alert-service.ts`).
- Autopilot quiet mode (`shouldSendAutopilotTelegram`): runs with no outcomes
  before 19:00 UK send no Telegram; the evening run always reports.
- Verification: 27/27 advisor + alert-service tests, build, typecheck.

## 2026-12-08 - Full application audit and port-drift fixes

- Audit report: `reports/APP-AUDIT-2026-12-08.md` (functions, settings,
  scheduler, install path, docs).
- Live bug fixed: the legacy watchdog, recovery poller, start-up smoke test,
  `sanity:live`, and `update.bat` all targeted port 3000 after start.bat moved
  to 3005. The watchdog had exhausted its restart budget and was raising false
  "Dashboard down" alerts. New `src/lib/dashboard-url.ts` resolves the port from
  `DASHBOARD_PORT`, then `.dashboard-port` (written by start.bat, gitignored),
  then 3005. Cleared `.watchdog-restart-state.json`.
- Advisor home Execution Guard card now shows the real Autopilot mode instead of
  always saying "Advisory Only".
- install.bat: 3005 URL, first-time AI setup steps, optional AI Autopilot
  schedule step (default ADVISORY), legacy auto-trade step labelled not
  recommended. `.env.example` NEXTAUTH_URL set to 3005.
- Docs: new `GETTING-STARTED.md` beginner guide for the AI Advisor; README
  points to it; legacy guides carry a "Legacy guide" banner.
- Open items (user decision): commit the uncommitted advisor work; disable the
  seven legacy trade/scan/typesafe tasks; missed-Autopilot-run alert; log
  rotation.
- Verification: typecheck, lint (0/0), vitest 163 files / 2,174 passed, smoke
  test 4/4 on port 3005. Zero sacred files modified.

## 2026-12-08 - Audit follow-up: commit, legacy task pause, alerts, log rotation

- Committed and pushed the AI Advisor + audit work as `4e3ea68`; other
  sessions' in-progress work (politician overlay, day-trader, research
  scripts) stays uncommitted for separate review.
- Scheduler manifest: the six legacy scan/trade tasks are `pausable` (disabled
  is a clean state) and the two Autopilot tasks are known optional tasks.
  `scripts/pause-legacy-trade-tasks.ps1` disables them (admin; `-Restore`
  re-enables). Chose `pausable` over removing them from the manifest so the
  complexity guard on protected scheduled tasks stays intact.
- Watchdog: Check 6 alerts on a missed 15:30/20:15 Autopilot slot; the
  zero-buys-on-bullish-day check is skipped when the legacy operating mode
  blocks buying (it was a false-alert source under CAPITAL_PRESERVATION).
- `scripts/rotate-logs.mjs` runs from nightly-task.bat (5 MB, keeps `.log.1`).
- Husky pre-push smoke probe, ngrok hint, install text and local `.env`
  NEXTAUTH_URL moved off port 3000.
- Verification: typecheck, lint, full vitest, scheduler audit `[]`,
  complexity budget PASS, staged snapshot built and tested in isolation.
