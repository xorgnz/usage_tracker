## Tasks

- [ ] 1 - Project canonical accounting into analytics inputs
  - [ ] 1.1 - Identify one published revision and own usage per session
  - [ ] 1.2 - Carry exact amounts, project and model identity, timestamps, and missing inputs
  - [ ] 1.3 - Check parent, subagent, and retained revision accounting

- [ ] 2 - Aggregate time trends and contributor summaries
  - [ ] 2.1 - Implement preset and custom UTC date windows
  - [ ] 2.2 - Build hourly, daily, Monday-start weekly, and monthly buckets
  - [ ] 2.3 - Aggregate overall, project, and model totals with coverage indicators
  - [ ] 2.4 - Report activity with unknown timestamps outside the time series
  - [ ] 2.5 - Check date boundaries, totals, and partial data with disposable inputs

- [ ] 3 - Serve dashboard and selected-session turn data
  - [ ] 3.1 - Project existing turn estimates in conversation order
  - [ ] 3.2 - Define compact chart-ready view models
  - [ ] 3.3 - Validate route inputs and obtain one shared snapshot per request
  - [ ] 3.4 - Check route responses for valid, empty, and unavailable selections

- [ ] 4 - Build the analytics dashboard
  - [ ] 4.1 - Connect range and bucket controls to the overall trend
  - [ ] 4.2 - Render ranked project and model summaries for the same range
  - [ ] 4.3 - Add the independent live and historical session selector and per-turn charts
  - [ ] 4.4 - Render Chart.js charts and accessible data equivalents
  - [ ] 4.5 - Show empty, partial, and unavailable data states
  - [ ] 4.6 - Check rendered controls and views with synthetic data

- [ ] 5 - Validate Historical Analytics end to end
  - [ ] 5.1 - Run the existing type check and regression suite
  - [ ] 5.2 - Compare trends and rankings with known fixture totals
  - [ ] 5.3 - Verify range, bucket, and per-turn controls in the browser
  - [ ] 5.4 - Record results and coverage limits

- [ ] 6 - Author and run Historical Analytics regression tests
  - [ ] 6.1 - Cover date boundaries, accounting reconciliation, and missing inputs
  - [ ] 6.2 - Cover route validation, snapshot coherence, and per-turn ordering
  - [ ] 6.3 - Cover dashboard controls, uncertainty, and accessible equivalents
  - [ ] 6.4 - Run the new and existing suites and record browser coverage

## Task Details

<!-- task:1:start -->
### 1 - Project canonical accounting into analytics inputs

**Outcome:** Analytics can consume dated usage and estimated cost without duplicating conversation, pricing, or accounting rules.

**Scope:** Add an analytics projection at the server boundary over the published Monitoring snapshot and canonical accounting and estimation data.

**Dependencies:** Feature 08 supplies the shared live and historical session snapshot.

**Acceptance criteria:**
- Use one published revision per session and each session's own usage once, including subagents. Preserve accounting's reconciliation of repeated observations and its handling of measured and shared amounts.
- Carry exact known subtotals and missing inputs. Preserve unknown timestamps and models explicitly. Check parent and subagent totals and exclusion of superseded revisions with synthetic data.
<!-- task:1:end -->

<!-- task:2:start -->
### 2 - Aggregate time trends and contributor summaries

**Outcome:** The same selected range produces a time trend and comparable summaries by project and model.

**Scope:** Put UTC calendar boundaries, aggregation, and coverage handling in the server-side analytics service. Use the same eligible accounting inputs for the trend and both summaries.

**Dependencies:** Task 1.

**Acceptance criteria:**
- Support 7-day, 30-day, 90-day, all-time, and custom ranges, with 30 days as the default. Bucket by UTC hour, day, Monday-start week, or month.
- Present known usage and cost with missing inputs. Report unknown timestamps outside the time series. Distinguish an empty bucket from an incomplete amount and preserve an unknown model group where needed. Check boundary timestamps and reconcile summaries with the dated totals.
<!-- task:2:end -->

<!-- task:3:start -->
### 3 - Serve dashboard and selected-session turn data

**Outcome:** The UI can request aggregate trends and select a session for turn-level charts.

**Scope:** Add thin SvelteKit transport handlers and explicit serializable analytics view models. Keep bucketing and amount evaluation in the server-side analytics and accounting boundaries.

**Dependencies:** Task 2.

**Acceptance criteria:**
- Each request uses one coherent snapshot. Validate date ranges, bucket selections, and session keys. Return chart-ready values and coverage information without transcripts, database rows, or internal file paths.
- Use existing turn-level estimates for the selected live or historical session and preserve conversation order. The dashboard date and bucket controls do not limit the turn series. Check valid, empty, partial, and unavailable responses.
<!-- task:3:end -->

<!-- task:4:start -->
### 4 - Build the analytics dashboard

**Outcome:** Users can compare usage and estimated cost over time, see which projects and models contribute, and view a selected session by turn.

**Scope:** Extend the existing Analysis entry point with focused Svelte components. Use the approved TC6 Chart.js choice for presentation.

**Dependencies:** Task 3.

**Acceptance criteria:**
- Keep the overall trend visible beside project and model summaries for the selected range. Let users rank both summaries by token usage or estimated cost. Provide an independent session selector and per-turn charts.
- Give charts accessible text or table equivalents. Present zero, missing inputs, and unavailable or stale data clearly. Check rendered controls and chart data states with synthetic inputs.
<!-- task:4:end -->

<!-- task:5:start -->
### 5 - Validate Historical Analytics end to end

**Outcome:** The dashboard agrees with existing accounting and works through the normal browser entry point.

**Scope:** Run existing validation and verify the aggregate and per-turn experience with disposable live and historical sessions.

**Dependencies:** Task 4.

**Acceptance criteria:**
- Compare dashboard totals and rankings with known accounting values across projects and models. Check mixed live and historical data, subagents, superseded revisions, and unknown usage, pricing, and timestamps.
- Verify custom and preset ranges, all four granularities, the accessible data equivalent, and per-turn selection independent of the date controls. Record commands, runtime, browser results, and coverage limits.
<!-- task:5:end -->

<!-- task:6:start -->
### 6 - Author and run Historical Analytics regression tests

**Outcome:** Repeatable tests protect aggregation, transport, and chart presentation behavior.

**Scope:** Add focused tests using the existing runner and synthetic sessions after implementation and end-to-end validation.

**Dependencies:** Task 5.

**Acceptance criteria:**
- Cover UTC hour, day, week, and month boundaries, date ranges, reconciliation without double counting, unknown metadata, and partial amounts.
- Cover request validation, snapshot coherence, per-turn order and independence, and accessible rendered output. Run the new and existing suites and record which browser behavior was verified in Task 5.
<!-- task:6:end -->

## Feature Context

- Follow the [Historical Analytics PRD](09-historical-analytics-prd.md), the approved aggregation and delivery decision in the [architecture record](00-architecture.md), and TC6 in the [master tech stack](00-master-techstack.md).
- Use on-demand aggregation without persistent analytics rollups. Spike investigation, chart links to contributing sessions, alarms, and export are outside this feature.

## Implementation Placement and Relevant Files

- `MonitoringCoordinator.ts` owns refresh and publishes `MonitoringSnapshot.ts`. Keep analytics projection and aggregation in a server-side analytics module. Reuse `UsageEstimation.ts` and the accounting and calculation types for amounts and uncertainty.
- `src/routes/analysis/+page.svelte` is the existing Analysis entry point. Use thin route handlers and focused browser components for data loading, controls, charts, and accessible equivalents.
- Existing test patterns include `tests/usage-service.test.ts`, `tests/monitoring-snapshot.test.ts`, and `tests/session-search-browser.test.ts`.
