# EthOS NZB Engine

Private **NNTP** engine for the EthOS Download Manager — fetches the raw
article bodies (yEnc segments) of NZB downloads from news servers over a
loopback HTTP API. Same split as [`ethos-download-engine`](../ethos-download-engine)
and [`ethos-torrent-engine`](../ethos-torrent-engine): the package owns a
private virtualenv, the EthOS core talks to it over loopback via
`package_client`; the core is the only caller.

- **Runtime:** `venv` (Python 3.14), entry `server/engine.py`, port **8110**
- **Dependency:** none — pure standard library. `nntplib` was removed from
  the stdlib in Python 3.13 (PEP 594), so the engine implements the small
  slice of NNTP it needs directly on `socket` (greeting → AUTHINFO USER/PASS
  → MODE READER → BODY, with dot-stuffing undone). No wheels, no pins.
- **Loopback only:** binds `127.0.0.1`, runs as the `ethos-nas` service user;
  the core owns NZB parsing, news-server configuration and SSRF/destination
  validation — host/port/credentials are passed per request by the core.

## API contract

All endpoints are JSON on `127.0.0.1:8110`. Client errors (bad params) answer
**400**, auth rejection **401**, missing article **404**; connect/server
failures answer **502**, timeouts **504**. Errors carry `{"error": "…"}` and
are logged to the package supervisor log. Credentials never appear in logs.

### `GET /health`

`{"ok": true, "version": "<engine version>"}` — the Package Center healthcheck.

### `POST /fetch`

Fetch one article body by message-id.

```json
{"host": "news.example.net", "port": 119, "username": "***",
 "password": "***", "message_id": "<…@news.example.net>", "timeout": 30}
```

`port` defaults to 119, `timeout` (seconds, 1–300) to 30; `username`/
`password` are optional. Response:

```json
{"message_id": "<…>", "size": 748213, "body_b64": "<base64 of the raw body>"}
```

Body lines are returned joined with CRLF (NNTP wire format) after
dot-stuffing has been undone. `message_id` must be printable ASCII without
whitespace — anything else is rejected before a connection is made, so a
malicious id cannot inject NNTP commands.

### `POST /decode-yenc`

Decode one yEnc segment (spec 1.x: `O = (I+42) % 256`, critical encoded
values escaped as `=` + `(O+64) % 256`).

```json
{"body_b64": "<base64 of the raw yEnc body from /fetch>"}
```

Response:

```json
{"size": 745152, "crc32": "1f2e3d4c", "name": "file.bin",
 "part_begin": 1, "part_end": 745152, "crc_verified": true,
 "body_b64": "<base64 of the decoded bytes>"}
```

`=ybegin`/`=ypart` headers are parsed for name/size/crc32/part range. The
decoded length must match the part range (or the header size when there is no
`=ypart`), and the header CRC32 is verified when it covers the whole decoded
range — mismatches answer **400** so the core can retry that segment.
`crc_verified` is `null` when the CRC does not cover the range (partial
multi-part segments).

## Scope / follow-ups

This engine deliberately stops at *fetch + single-segment decode*. NZB XML
parsing, news-server configuration in the Download Manager, and multi-segment
reassembly with progress live in the EthOS core wiring (separate ticket).

## Tests

```bash
python3 -m unittest discover -s ethos-nzb-engine/tests -v
```

21 tests, no network needed: a reference yEnc encoder builds fixtures (every
escape class, CRC/size verification, partial parts), and a fake NNTP server
on a localhost socket exercises the client and the HTTP API end to end —
including auth rejection, dot-stuffing, 404/502 mapping and message-id
command-injection rejection.