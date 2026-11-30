# Scheduling data governance and mapping

This migration introduces a proposed normalized schedule schema alongside existing imported `catalog.subjects_raw`, `catalog.sections_raw`, `catalog.schedules_raw`, and `restricted.enrollments_raw`. Existing raw import tables are not altered.

## Raw data caveats
Raw imported `schedules_raw` contains mon..sun flags and text `time_from`/`time_to`, without verified semester/year mapping, room/building or lecturer relationships. Do **not** assume these columns are real appointment times until the source data dictionary is verified. Neither real grades nor lecturer schedules can be inferred from those tables.

## Approved ingestion
Import a versioned official feed with provenance, term and campus; validate time-zone Asia/Bangkok and time precision; deduplicate sections by (term, source_section_id); reject unknown users, overlapping instructor/room allocations and invalid dates; review changes before publishing. Use idempotent batch SHA and staging tables, then atomic publish with rollback. Keep `restricted.schedule_enrollments` private; no public SELECT grants.

## Conflict/availability semantics
Check recurrence dates, odd/even week patterns, semester breaks, ad hoc moved/cancelled classes, co-teaching, real classroom occupancy and exam conflicts. A same-day adjacent class is not overlapping; room travel time should be separately flagged. Never treat schedule availability as confirmed seat availability.
