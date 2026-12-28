import { expect, test } from "vitest";
import { ClaimDesk } from "@/lib/server/channels";

const HOUR = 3_600_000;

test("S.1: open claims get different channels, a repeated request keeps its own", () => {
  const desk = new ClaimDesk(["A", "B"], 5);
  expect(desk.open("ip", "one", 100, 0)).toBe("A");
  expect(desk.open("ip", "two", 100, 0)).toBe("B");
  expect(desk.open("ip", "one", 100, 0)).toBe("A");
  expect(() => desk.open("ip", "three", 100, 0)).toThrow(/Many people/);
});

test("S.1: a channel is free again after closing or expiring", () => {
  const desk = new ClaimDesk(["A"], 5);
  desk.open("ip", "one", 100, 0);
  desk.close("one");
  expect(desk.holds("one", "A")).toBe(false);
  expect(desk.open("ip", "two", 100, 0)).toBe("A");
  expect(desk.open("ip", "three", 300, 100)).toBe("A");
});

test("S.2: five claims per IP per hour, retries are free, other IPs are unaffected", () => {
  const desk = new ClaimDesk(["A", "B", "C", "D", "E", "F", "G"], 5);
  for (const id of ["1", "2", "3", "4", "5", "5"]) desk.open("ip", id, 10, 0);
  expect(() => desk.open("ip", "6", 10, 1)).toThrow(/Too many/);
  expect(desk.open("other", "6", 10, 1)).toBeTruthy();
  expect(desk.open("ip", "7", HOUR + 10, HOUR)).toBeTruthy();
});

test("S.3: the desk remembers the exact transaction it handed out", () => {
  const desk = new ClaimDesk(["A"], 5);
  desk.open("ip", "one", 100, 0);
  desk.recordIssued("one", "hash");
  expect(desk.findByChannel("A")).toMatchObject({ key: "one", issuedHash: "hash" });
  desk.close("one");
  expect(desk.findByChannel("A")).toBeUndefined();
});

test("S.3: one IP cannot reserve every channel, and finishing a request frees its place", () => {
  const desk = new ClaimDesk(["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"], 30);
  for (const id of ["1", "2", "3", "4", "5"]) desk.open("ip", id, 100, 0);
  expect(() => desk.open("ip", "6", 100, 0)).toThrow(/unfinished/);
  expect(desk.open("ip", "5", 100, 0)).toBe("E");
  desk.close("1");
  expect(desk.open("ip", "6", 100, 0)).toBe("A");

  // The known limit in the README: a second IP can take the rest.
  for (const id of ["a", "b", "c", "d", "e"]) desk.open("second", id, 100, 0);
  expect(() => desk.open("third", "x", 100, 0)).toThrow(/Many people/);
});
