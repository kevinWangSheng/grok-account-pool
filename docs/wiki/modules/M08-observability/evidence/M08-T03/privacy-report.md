# Privacy and redaction result

The task-owned privacy test serializes every `1d`, `7d` and `30d` summary and runs the repository content-free
validator. It additionally rejects the synthetic direct account UUID and scans for prompt, response-body,
credential, bearer and email markers. No prohibited key, value or direct account identity is present.

The result exposes only normalized error classes, counts, timings, token categories, UTC timestamps, fixed
state-definition strings and source-retention bounds. It contains no prompt/response/tool content, raw path,
authorization material, account label, upstream identity or pseudonym.

The measurement report retains aggregate counts and machine/runtime metadata only. It does not retain the
temporary SQLite database or synthetic row identifiers.
