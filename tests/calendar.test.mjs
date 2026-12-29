import assert from "node:assert/strict";
import { test } from "node:test";

import { calendarFile, calendarResponse } from "../src/lib/calendar.ts";

const when = new Date("2026-12-29T12:34:56.123Z");
const workout = {
  id: "demo-9",
  title: "Тренировка",
  startsAt: new Date("2027-01-01T02:45:00+03:00"),
  durationMinutes: 45,
};
const unfold = (data) => data.replaceAll("\r\n ", "");
const uid = (data) => unfold(data).match(/^UID:(.+)$/m)?.[1];

test("one UTC event crosses midnight, month and year boundaries", () => {
  const data = calendarFile(workout, when);
  assert.ok(data.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
  assert.ok(data.endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n"));
  assert.doesNotMatch(data.replaceAll("\r\n", ""), /[\r\n]/);
  assert.match(data, /DTSTAMP:20261229T123456Z\r\n/);
  assert.match(data, /DTSTART:20261231T234500Z\r\n/);
  assert.match(data, /DTEND:20270101T003000Z\r\n/);
  assert.match(data, /SUMMARY:Тренировка\r\n/);
  assert.equal((data.match(/BEGIN:VEVENT/g) ?? []).length, 1);
});

test("one stable opaque event ID per workout with no account fields", () => {
  const first = calendarFile({ ...workout, userId: "private-name", phone: "private-phone" }, when);
  const next = calendarFile({ ...workout, title: "Другое название" }, new Date(when.getTime()+1000));
  const other = calendarFile({ ...workout, id: "demo-10" }, when);
  assert.ok(uid(first));
  assert.equal(uid(first), uid(next));
  assert.notEqual(uid(first), uid(other));
  assert.doesNotMatch(first, /private|demo-9|ATTENDEE|ORGANIZER|VALARM/i);
});

test("escape punctuation and line breaks inside a title, including CR-only text", () => {
  const title = "Зал, А; Б\\В\r\nLOCATION:Новая строка\rBEGIN:VEVENT\nabc\u0007";
  const data = unfold(calendarFile({ ...workout, title }, when));
  assert.equal(data.split("\r\n").filter((line) => line === "BEGIN:VEVENT").length, 1);
  assert.equal(data.split("\r\n").find((line) => line.startsWith("SUMMARY:")),
    "SUMMARY:Зал\\, А\\; Б\\\\В\\nLOCATION:Новая строка\\nBEGIN:VEVENT\\nabc");
  assert.doesNotMatch(data, /\r\nLOCATION:/);
});

test("fold UTF-8 by byte length, count continuation spaces and preserve all text", () => {
  const title = "Я".repeat(33) + "🏃" + "Растяжка🟢".repeat(9);
  const data = calendarFile({ ...workout, title }, when);
  assert.ok(data.includes("\r\n "));
  for (const line of data.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
  const saved = new TextDecoder("utf-8", { fatal: true }).decode(new TextEncoder().encode(data));
  assert.ok(unfold(saved).includes(`SUMMARY:${title}\r\n`));
});

test("invalid dates and non-positive or fractional durations produce no export", () => {
  for (const durationMinutes of [0, -1, 0.5, Number.NaN]) {
    assert.throws(() => calendarFile({ ...workout, durationMinutes }, when));
  }
  assert.throws(() => calendarFile({ ...workout, startsAt: new Date(NaN) }, when));
});

test("login and a valid class identifier are required before looking up a booking", async () => {
  const never = { workout: { findFirst: () => assert.fail("unexpected database read") } };
  const anonymous = await calendarResponse(never, null, workout.id, when);
  assert.equal(anonymous.status, 401);
  assert.match(anonymous.headers.get("cache-control"), /no-store/);
  for (const id of [null, "", "../", "a".repeat(65)]) {
    const response = await calendarResponse(never, "member", id, when);
    assert.equal(response.status, 404);
    assert.equal(await response.text(), "");
  }
});
