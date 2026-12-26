# Convene fixtures

Everything here is fabricated. No file comes from a real account, log, or server reply. The IDs are repeated digits, the item names start with `Fake`, and the dates are in January 2000.

| File | Content |
| --- | --- |
| `client_log.txt` | A log in plain text with two history URLs. The second one, with the `record_id` of fours, is the newest. |
| `client_log_obfuscated.bin` | The same lines the way trackers say the game stores `Client.log`: a UTF-8 byte order mark and CRLF line ends, then each byte XORed. An even plain byte uses `0xA5`, an odd one `0xEF`. |
| `response_success.json` | One reply for pool type 1, newest first: a single pull, a ten-pull with repeated items and one shared time, and an older single pull. |
| `response_expired.json` | The error reply that one tracker recorded. That tracker was not sure that it only means an expired URL. |

The field names and types come from public trackers, as listed in [the guide](../../../../docs/backend/sync.md#contract-check). The text around the URLs in the log is made up.

The live query of DESK-01 must still confirm:

- the URL parameter names, and that `Client.log` is obfuscated this way
- the fields `code`, `message`, and `data`, and their types
- the fields of a pull: `cardPoolType` (string), `resourceId`, `qualityLevel`, and `count` (numbers), `resourceType`, `name`, and `time` (strings)
- the time format `YYYY-MM-DD HH:mm:ss` and the newest-first order
- the HTTP status, `code`, and `data` for an expired URL

Update these files if the live query shows something else.
