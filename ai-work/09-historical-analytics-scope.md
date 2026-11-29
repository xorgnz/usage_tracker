# Project Scope for 09 Historical Analytics

## Overview

Give the project owner a way to see how token usage and estimated costs change over time, and which projects and models contribute to those totals.

## Problem Statement

The project owner needs to see usage and cost trends across sessions and understand the contributions of individual projects and models.

## Target Users

The project owner reviewing Claude Code usage and estimated costs.

## Core Objectives

1. Show overall token usage and estimated cost trends.
2. Show breakdowns by project and model.
3. Preserve the distinction between known totals and missing usage or pricing data.

## In Scope

- Chart usage and estimated costs across live and historical sessions using the existing accounting and pricing rules.
- Use one published revision per session so retained revisions do not inflate totals.

## Explicitly Out of Scope

- Spike investigation, links to contributing sessions, alarms, and export.

## Assumptions and Constraints

- Use the published live and historical session data and existing accounting and pricing rules.
- The architecture record tracks how Historical Analytics should aggregate usage over time as retained history grows.
