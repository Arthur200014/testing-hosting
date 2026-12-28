# Read-only provenance audit on the primary TAS

The existing Platform.Api operator can export the current mathematical tasks explicitly marked `bank-not-verified`, historical bank evidence and official variant pins, and OGE linked-family integrity. The command performs two fixed parameterized SELECT queries in one PostgreSQL repeatable-read read-only transaction; it does not start the HTTP app, migrate, import, write, contact S3 or read/download provider files. It does not expose task statements, answers, solutions, media or student records. Historical content equality is calculated inside PostgreSQL as a boolean. URL references containing credentials are rejected. The output is private JSONL and capped at 50,000 rows, 32 MiB total, 256 KiB per row.

On the existing primary application runtime only, obtain the configured workspace UUID from the approved operator context (never guess or use another workspace). Run exactly one command with the existing configured database connection, not a pasted password or a second database:

```sh
umask 077
dotnet /app/Platform.Api.dll --practice-audit-bank-provenance '<verified-workspace-uuid>' > tas-bank-provenance-audit.jsonl
```

Adjust the DLL path to the running application if needed. Optional third argument is one exact approved math track: `ОГЭ`, `ЕГЭ (профильный уровень)`, `ЕГЭ (базовый уровень)`, `ЕГЭ (профильный уровень, сборник Ященко 2027)`. Omitting it audits all four tracks (including exact taxonomy aliases), not МЦКО. OGE linked integrity is always checked. Production binding requires the exact primary hosted origin, no staging origin, configured workspace equality, and an active workspace. No arbitrary SQL or alternate connection argument is accepted.

The first summary includes current counts, candidates with earlier known membership and same-content flag, official variant evidence and exact-current-revision pin count. The OGE summary lists group completeness; exact provider/stimulus and number/position/revision are retained, and bank coverage counts reveal incomplete bank membership across the five-task family. The final row must be `{"kind":"complete","audit":"practiceBankAudit",...}`. If this row is absent or exit status nonzero, discard the output; never apply partial results. The command reports fixed failure codes on stderr without printing connection details. No task is automatically reclassified.

Alternatively an authorized primary workspace owner may open **Практика → Импорт материалов → Скачать аудит источников**. This read-only download reuses the same fixed query and validates the current owner session; it does not offer a database selector or modify the bank. The JSONL file should remain private. Any later metadata correction requires independent exact evidence and a separately reviewed immutable reclassification operation; variant references are not proof of the original bank.
