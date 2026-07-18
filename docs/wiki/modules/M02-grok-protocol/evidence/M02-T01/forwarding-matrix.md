# M02-T01 forwarding and mutation matrix

| Field class | Production adapter action |
|---|---|
| client authorization/cookie/proxy authorization/token marker | remove |
| wrapper identity headers | consume before adapter; never send upstream |
| selected account authorization and fixed marker | inject after all removals |
| host/connection/length/transfer/upgrade request fields | remove; transport owns framing |
| known content/trace/model/request headers | forward |
| task-declared safe extension | forward |
| undeclared extension | reject |
| credential-like unknown extension | reject with class-only diagnostic |
| response connection/encoding/length/cookie/auth fields | remove; transport reframes |
| safe response fields, status, and non-stream body | preserve |
| prompt/response/tool payload/direct account fields in events | reject |
