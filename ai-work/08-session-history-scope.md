# Project Scope: Session History

## Overview

Persist the full history of Claude Code sessions observed in the configured local source. Retain original source records, including unrecognized content, along with the session identity, parent and subagent relationships, and provenance needed to inspect them after the original files are gone.

## Problem Statement

Session data currently depends on the continued availability of the original files. Previously observed conversations and usage evidence need to remain accessible when those files change or disappear.

## Target Users

The project owner reviewing their own Claude Code session history.

## Core Objectives

1. Retain original source records and preserve session identity, relationships, and provenance.
2. Keep collected conversations available for inspection after the source files are gone.
3. Preserve recorded usage and its source evidence so estimates can be recalculated.

## In Scope

- Collect and retain observed records from the configured local source, including unrecognized content.
- Preserve parent and subagent relationships and the provenance needed for later inspection.
- Build on Feature 3's conversation parsing and the existing incremental file access.

## Explicitly Out of Scope

- Historical analytics, alarms, export, and retention controls.

## Assumptions and Constraints

- Retain collected history by default so a later retention policy can decide what to discard.
- The architecture record tracks open questions about ingestion triggers and recovery, and how history represents source rewrites and deletions while preventing duplicate accounting.
