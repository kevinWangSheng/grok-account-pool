# M05-T01 durable session recovery evidence

- Result: `executed` locally; M05-V01 assembled acceptance pending.
- Implementation: interrupted-turn recovery, recovery records, usage/migration links, and structural history.
- Crash fixture: `scripts/m05-session-crash.mjs`.

SIGKILL after conversation creation, identity mappings, and turn creation rolls the whole transaction back.
SIGKILL immediately after commit preserves a running turn; restart changes it to `failed` with
`process-interrupted`, never `completed`. Repeated recovery is idempotent. Usage and migration links validate
conversation ownership, deduplicate, survive restart/backup, and remain after structural cleanup. No prompt,
response, tool body, or raw upstream identity is stored.
