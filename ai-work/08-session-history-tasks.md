## Tasks

- [ ] 1 - Build the durable Session History repository
  - [ ] 1.1 - Configure and initialize the local history database
  - [ ] 1.2 - Store source, session, revision, and relationship identity
  - [ ] 1.3 - Store original complete JSON records, diagnostics, and ingestion progress
  - [ ] 1.4 - Implement transactional capture and recovery reads
  - [ ] 1.5 - Check round-trip recovery and rollback with disposable databases

- [ ] 2 - Capture observed sessions during shared refresh
  - [ ] 2.1 - Carry validated append and rebuild outcomes from file access into history capture
  - [ ] 2.2 - Load retained history on the first refresh after startup
  - [ ] 2.3 - Persist initial reads, verified appends, and replacement revisions
  - [ ] 2.4 - Expose storage failures and retry from committed progress
  - [ ] 2.5 - Check repeated refresh, restart, and capture failure with disposable data

- [ ] 3 - Publish one live or historical entry per session
  - [ ] 3.1 - Reconcile live discovery and retained history within the configured source
  - [ ] 3.2 - Distinguish confirmed removal from failed source access
  - [ ] 3.3 - Rebuild parent and subagent views from the selected revisions
  - [ ] 3.4 - Reuse existing parsing and estimation for retained records
  - [ ] 3.5 - Check unified identities and accounting after append, replacement, and removal

- [ ] 4 - Show history in Monitoring and Search
  - [ ] 4.1 - Project live and historical status into Monitoring rows and search groups
  - [ ] 4.2 - Display the status and make capture failures visible
  - [ ] 4.3 - Keep search results fixed until resubmission
  - [ ] 4.4 - Check historical search hits and rendered session states

- [ ] 5 - Inspect retained sessions and superseded revisions
  - [ ] 5.1 - Open historical sessions through the existing Inspection entry points
  - [ ] 5.2 - List and select retained revisions inside Inspection
  - [ ] 5.3 - Resolve source records against the named revision and conversation family
  - [ ] 5.4 - Keep the selected revision stable during refresh
  - [ ] 5.5 - Check revision navigation, source retrieval, and unavailable references

- [ ] 6 - Validate Session History on Windows and WSL
  - [ ] 6.1 - Run the existing type check and regression suite
  - [ ] 6.2 - Check local SQLite capture and restart recovery on Windows and WSL
  - [ ] 6.3 - Verify live and historical Monitoring, Search, and Inspection with disposable data
  - [ ] 6.4 - Verify superseded revisions, failure reporting, and recovery
  - [ ] 6.5 - Record commands, results, and coverage limits

- [ ] 7 - Author and run Session History regression tests
  - [ ] 7.1 - Cover atomic capture, restart recovery, and source isolation
  - [ ] 7.2 - Cover append, rewrite, removal, and failed discovery
  - [ ] 7.3 - Cover parent and subagent continuity and revision-safe accounting
  - [ ] 7.4 - Cover historical presentation, search, and revision-bound source access
  - [ ] 7.5 - Run the new and existing suites and record browser coverage

## Task Details

<!-- task:1:start -->
### 1 - Build the durable Session History repository

**Outcome:** The server can store and recover a complete, committed revision for each observed session.

**Scope:** Add the file-backed SQLite repository under the approved TC5 choice. Keep database initialization, transactions, and rows within the persistence boundary. Bound synchronous work during refresh.

**Acceptance criteria:**
- Store exact complete JSON records, including unrecognized content, and diagnostics separately. Preserve full source and session identity, revision provenance, parent and subagent relationships, and ingestion progress.
- Interrupted or failed writes leave the previous committed state intact. Reopening the database recovers committed state scoped to the configured source. Check Unicode, original source text, and rollback with a disposable database.
<!-- task:1:end -->

<!-- task:2:start -->
### 2 - Capture observed sessions during shared refresh

**Outcome:** The existing request-driven refresh flow durably captures observed sessions and can resume after restart.

**Scope:** Connect the existing monitoring coordinator, incremental reader, and history repository. Keep validation of append, rewrite, and unfinished tails with file access.

**Dependencies:** Task 1.

**Acceptance criteria:**
- The first refresh recovers retained history and captures newly observed data. Unchanged or retried reads do not duplicate records. Verified appends extend the current revision. Rewrites and replacements retain the superseded revision.
- Unfinished trailing records remain deferred. Capture failure leaves committed history intact, lets live monitoring continue, and surfaces the failure. Retry continues from committed progress. Check restart and failure recovery with disposable data.
<!-- task:2:end -->

<!-- task:3:start -->
### 3 - Publish one live or historical entry per session

**Outcome:** The shared snapshot represents each session once and uses one revision for normal usage and search.

**Scope:** Reconcile live and retained sessions in the monitoring boundary. Reuse the existing parser, family linker, and estimator for recovered records.

**Dependencies:** Task 2.

**Acceptance criteria:**
- Confirmed removal keeps the latest retained revision available as historical. Failed or partial discovery alone cannot confirm removal. Reappearance of the same session identity does not create a second row.
- Parent and subagent relationships survive recovery and mixed live and historical states. Aggregates count only the published revision for each session. Normal search uses the same published records. Check replacement and removal without duplicate usage or hits.
<!-- task:3:end -->

<!-- task:4:start -->
### 4 - Show history in Monitoring and Search

**Outcome:** Users see and find live and historical sessions through the existing UI.

**Scope:** Extend explicit Monitoring and Search view models and their existing presentation components. Keep database access in the server-side repository.

**Dependencies:** Task 3.

**Acceptance criteria:**
- Monitoring lists live and historical sessions together with visible labels and a visible capture failure state. Search includes historical records, identifies status in results, and links to Inspection.
- Search results remain fixed across monitoring refresh. Monitoring and Search keep their existing payload boundaries. Check live, historical, and capture failure render states.
<!-- task:4:end -->

<!-- task:5:start -->
### 5 - Inspect retained sessions and superseded revisions

**Outcome:** Users can inspect collected content after removal and open older revisions after a rewrite.

**Scope:** Extend existing Inspection routes and view models to select retained revisions and resolve on-demand source records. Use canonical snapshots for the default view.

**Dependencies:** Task 3.

**Acceptance criteria:**
- Historical sessions open through Monitoring and Search. Inspection exposes superseded revisions within the same session and preserves a selected revision until the user changes it.
- A source request resolves only within the selected family and the named revision. Return original JSON on demand. An unavailable reference shows a clear message without opening unrelated content. Check revision navigation and cross-family rejection.
<!-- task:5:end -->

<!-- task:6:start -->
### 6 - Validate Session History on Windows and WSL

**Outcome:** Existing checks and end-to-end verification establish that retained history works with the supported runtimes and UI entry points.

**Scope:** Run existing checks and verify the feature with disposable source files and databases. Record the operating system, runtime, commands, and observed behavior.

**Dependencies:** Tasks 4 and 5.

**Acceptance criteria:**
- Verify capture, app restart, source removal, retained search and inspection, and superseded revision recovery. Check SQLite on native Windows and WSL.
- Confirm one session row and one contribution per published revision, including after retry. Verify visible capture failure and retained history recovery. Record browser observations and coverage limits.
<!-- task:6:end -->

<!-- task:7:start -->
### 7 - Author and run Session History regression tests

**Outcome:** Automated regressions protect durable storage and the shared live and historical experience.

**Scope:** Add targeted tests using the existing runner, synthetic conversations, and disposable databases and files.

**Dependencies:** Task 6.

**Acceptance criteria:**
- Cover atomic rollback, idempotent retry, restart, source isolation, append versus replacement, confirmed removal versus failed discovery, and family accounting across revisions.
- Cover Monitoring and Search status, historical selection, superseded revision source access, and browser payload boundaries. Run the new and existing checks. Record which browser behavior was verified in Task 6.
<!-- task:7:end -->

## Feature Context

- Follow the [Session History PRD](08-session-history-prd.md), the approved Session History decisions in the [architecture record](00-architecture.md), and TC5 in the [master tech stack](00-master-techstack.md).
- Historical analytics, alarms, export, and retention controls are outside this feature.

## Implementation Placement and Relevant Files

- Keep database access in the Session History repository. Use the existing configuration boundary for the local database setting and the existing file-access boundary for incremental validation.
- `src/lib/server/monitoring/MonitoringCoordinator.ts` owns refresh and publishes `MonitoringSnapshot.ts`. Keep revision retention and transactions in the repository. Reuse the conversation parser, family estimator, and usage accounting.
- Extend Monitoring and Search projections and their components. Keep revision selection and source retrieval in the Inspection boundary. Relevant modules include `MonitoringSnapshotProjection.ts`, `SearchActivityProjection.ts`, `InspectionProjection.ts`, and `InspectionSourceResolver.ts`.
- Existing checks include `tests/incremental-sessions.test.ts`, `tests/monitoring-snapshot.test.ts`, `tests/inspection-route.test.ts`, and `tests/session-search.test.ts`.
