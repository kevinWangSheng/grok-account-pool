# Version fixtures

Planning snapshot: 2026-07-17

| Component | Planned first fixture | Role |
|---|---|---|
| macOS | 26.1 | current local execution environment |
| Node.js | v24.18.0 | current local execution environment |
| Grok CLI | 0.2.93 (`f00f96316d4b`, stable) | first observed compatibility row |

The first fixture is not the final support boundary. M02-E01 records behavior for this installed version;
additional versions become separate compatibility rows before the product claims support for them. Every
row is observation-dated, and version changes trigger the accepted compatibility probe rather than
silently inheriting an older result.

