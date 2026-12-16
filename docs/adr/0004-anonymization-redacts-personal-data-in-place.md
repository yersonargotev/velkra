# Anonymizing a Customer redacts their personal data in place

Business Events are insert-only (ADR 0002), but a Customer who asks to be removed must lose their personal data (Law 1581), not only have it hidden. So personal data is the one thing a stored event ever changes: anonymizing a Customer appends a `CustomerAnonymized` event, then replaces the payload of every `CustomerRecorded` and `CustomerEdited` event for that Customer with a copy whose details are `null`. The events, their provenance, and the Customer's id remain, so the change history keeps who changed what and when, and Sales that point at the Customer are kept. Turso Sync replicates the rewritten payloads to the Store's database and every Device.

A redaction never conflicts in a way that matters: the only write to an event after its insert is the redaction, and every redaction of one event writes the same value. An edit recorded offline before its Device learned of the anonymization still arrives with details, so each Device erases such leftovers after every pull, and the next push carries the redaction to the others.

## Considered Options

- **Hide personal data in the read model only**: rejected, because the data would stay in every Device's database and the Store's, which is not a removal.
- **A separate, deletable table for personal data**: rejected, because a new table is a schema migration every Device applies and Turso Sync replicates, and a Customer record would count as two records not yet sent.
- **Encrypt personal data with a per-Customer key and delete the key**: rejected, because the keys must sync too, so it needs the same mutable table with more machinery.

## Consequences

- `EventStore.redact` exists only for this. Any other correction is still a new, linked event.
- The count of records not yet sent includes one per event an anonymization redacts.
- Turso Sync's change log on each Device keeps a row's earlier values until that Device's next pull, which follows every push; `packages/db/test/customers.test.ts` proves nothing remains on either Device after both sync.
- Daily backups made before an anonymization still hold the data until they expire after 90 days, and so does Turso Cloud's point-in-time restore history for its retention window.
