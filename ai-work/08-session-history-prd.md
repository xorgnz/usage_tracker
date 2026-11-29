# PRD: Session History

## Overview

Persist Claude Code sessions observed in the configured local source so users can find and inspect collected conversations after their original files disappear.

## Goals

- Preserve source records and the context needed to inspect them and recalculate usage estimates.
- Show live and historical sessions together in the existing Monitoring, Search, and Inspection flow.

## Scope Boundaries

In scope are persistent collection through the existing discovery and refresh flow, recovery of retained history after an application restart, and access to that history through the existing UI. Historical analytics, alarms, export, and retention controls are outside this feature. Keep collected history by default.

## Requirements

1. Persist complete JSON records as the app discovers or refreshes sessions from the configured source. Preserve unrecognized fields and record types.
2. Keep diagnostics for malformed or unreadable records. Defer unfinished trailing records until they become complete.
3. Retain original source records, session identity, parent and subagent relationships, provenance, and recorded usage evidence needed to recalculate estimates.
4. Keep previously collected records accessible after the original files disappear and after an application restart.
5. List live and historical sessions together in Monitoring with visible status labels. A session that transitions to history appears once. Search and Inspection support both statuses through the existing flow.

## Constraints and Considerations

Build on Feature 3's conversation parsing and Feature 5's incremental discovery and refresh. The [architecture record](00-architecture.md) tracks durable recovery and how to handle source rewrites and deletions while preserving observed content and preventing duplicate accounting.
