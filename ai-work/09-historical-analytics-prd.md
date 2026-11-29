# PRD for 09 Historical Analytics

## Overview

Show how token usage and estimated costs change over time across live and historical sessions, which projects and models contribute to the totals, and how usage varies from turn to turn within a selected session.

## Goals

- Show overall usage and cost trends.
- Show how projects and models contribute.
- Visualize usage and estimated cost per turn in a selected session.

## Scope Boundaries

In scope are time-bucket charts, project and model summaries, and per-turn charts for selected live or historical sessions. Spike investigation workflows, links from chart points to contributing sessions, alarms, and export are outside this feature.

## Requirements

1. Default to the last 30 days and support 7-day, 90-day, all-time, and custom ranges. Let users choose hourly, daily, weekly, or monthly buckets. Use UTC boundaries and Monday-start weeks for the first release.
2. Show overall token usage and estimated cost over time. Keep the overall trend visible alongside separate project and model summaries for the same range. Let users rank those summaries by token usage or estimated cost.
3. Let users select a live or historical session and chart its turns in conversation order. Show token usage and estimated cost per turn independently of the time-bucket controls.
4. Reuse the existing accounting and dated pricing rules. Count one published revision per session. Show known subtotals, flag missing usage or pricing data, and report activity with unknown timestamps separately from the time series.

## Constraints and Considerations

Use the live and retained data published by the shared session flow. The [architecture record](00-architecture.md) tracks how analytics should aggregate usage as retained history grows.
