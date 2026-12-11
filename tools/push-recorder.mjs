// Test-only push transport. Writes every payload it is asked to deliver into
// the file named by PUSH_RECORD_FILE, one JSON line each, so a test can read
// back exactly who was addressed and what the words were.
import { appendFileSync } from "node:fs";

export default async function record(sub, body) {
  appendFileSync(process.env.PUSH_RECORD_FILE, JSON.stringify({
    endpoint: sub.endpoint,
    payload: JSON.parse(body),
  }) + "\n");
}
