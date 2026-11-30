# Import acceptance
Expected records: subjects 46,942; sections 15,639; schedules 15,497; enrollments 526,928 (total 605,006). No student identifiers committed to GitLab.
```sql
SELECT count(*) FROM catalog.subjects;
SELECT count(*) FROM catalog.sections;
SELECT count(*) FROM catalog.schedules;
SELECT count(*) FROM restricted.enrollments_raw;
SELECT sha256,completed_at,academic_term FROM ingestion.batches;
```
Unlabeled term: cannot infer current enrollment. A section's total_registered is a snapshot, not live availability. Public AI can only use catalog.* with approved read-only service account. Protect restricted schema, deploy privately, obtain university data owner approval.
