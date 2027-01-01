import { expect, test, vi } from "vitest";
import { ClaimDesk } from "@/lib/server/channels";

const HOUR = 3_600_000;
const MARGIN = 15_000;
const TEN = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];

test("R1: unsigned requests from two IPs cannot block a third", () => {
  const desk = new ClaimDesk(TEN, 30);
  for (const ip of ["first", "second"]) {
    for (const key of ["1", "2", "3", "4", "5"]) desk.open(ip, `${ip}-${key}`, 100, 0);
  }
  expect(TEN).toContain(desk.open("third", "x", 100, 0).channel);
});

test("R1: requests spread over the channels, and avoid one that is submitting", async () => {
  const desk = new ClaimDesk(["A", "B"], 30);
  expect(desk.open("ip", "1", 100, 0).channel).toBe("A");
  expect(desk.open("ip", "2", 100, 0).channel).toBe("B");

  let finish = (_hash: string) => {};
  const sending = desk.submitAlone("A", "hash", () => new Promise((done) => (finish = done)));
  expect(desk.open("ip", "3", 100, 0).channel).toBe("B");
  expect(desk.open("ip", "4", 100, 0).channel).toBe("B");
  finish("hash");
  await sending;
  expect(desk.open("ip", "5", 100, 0).channel).toBe("A");
});

test("R1: when every channel is submitting, a request still gets one", () => {
  const desk = new ClaimDesk(["A"], 30);
  void desk.submitAlone("A", "hash", () => new Promise(() => {}));
  expect(desk.open("ip", "1", 100, 0).channel).toBe("A");
});

test("R1: one channel submits one transaction at a time, and a long wait ends with BUSY", async () => {
  const desk = new ClaimDesk(["A"], 30);
  const order: string[] = [];
  const slow = async (name: string) => {
    order.push(`${name} starts`);
    await new Promise((done) => setTimeout(done, 300));
    order.push(`${name} ends`);
    return name;
  };
  const first = desk.submitAlone("A", "one", () => slow("one"));
  await expect(desk.submitAlone("A", "three", () => slow("three"), 50)).rejects.toMatchObject({ code: "BUSY" });
  expect(await Promise.all([first, desk.submitAlone("A", "two", () => slow("two"))])).toEqual(["one", "two"]);
  expect(order).toEqual(["one starts", "one ends", "two starts", "two ends"]);
});

test("R1: a repeat during submission shares the result, so nobody is told to pay again", async () => {
  const desk = new ClaimDesk(["A"], 30);
  const submit = vi.fn(async () => "hash");
  const results = await Promise.all([desk.submitAlone("A", "hash", submit, 0), desk.submitAlone("A", "hash", submit, 0)]);
  expect(results).toEqual(["hash", "hash"]);
  expect(submit).toHaveBeenCalledTimes(1);
});

test("R1: a failed submission frees the channel", async () => {
  const desk = new ClaimDesk(["A"], 30);
  await expect(desk.submitAlone("A", "one", async () => Promise.reject(new Error("failed")))).rejects.toThrow("failed");
  expect(await desk.submitAlone("A", "two", async () => "two", 0)).toBe("two");
});

test("S.2: requests per IP per hour are limited, retries are free, other IPs are unaffected", () => {
  const desk = new ClaimDesk(TEN, 5);
  for (const key of ["1", "2", "3", "4", "5", "5"]) desk.open("ip", key, 10 - MARGIN, 0);
  expect(() => desk.open("ip", "6", 10, 10)).toThrow(/Too many/);
  expect(desk.open("other", "6", 10, 10)).toBeTruthy();
  expect(desk.open("ip", "7", HOUR + 10, HOUR)).toBeTruthy();
});

test("S.3: only the exact transaction we handed out is found, until it is closed or expires", () => {
  const desk = new ClaimDesk(TEN, 30);
  const request = desk.open("ip", "one", 100, 0);
  request.hash = "hash";
  expect(desk.findIssued("hash")).toBe(request);
  expect(desk.findIssued("edited")).toBeUndefined();
  desk.close(request);
  expect(desk.findIssued("hash")).toBeUndefined();

  desk.open("ip", "two", 100, 0).hash = "old";
  desk.open("ip", "three", HOUR, 100 + MARGIN);
  expect(desk.findIssued("old")).toBeUndefined();
});

test("S.3: an IP has five open requests, and asking again for the same payment uses no extra place", () => {
  const desk = new ClaimDesk(TEN, 30);
  const first = desk.open("ip", "1", 100, 0);
  for (const key of ["2", "3", "4", "5", "5"]) desk.open("ip", key, 100, 0);
  expect(() => desk.open("ip", "6", 100, 0)).toThrow(/unfinished/);
  desk.close(first);
  expect(desk.open("ip", "6", 100, 0)).toBeTruthy();
});

test("S.3: memory for unfinished requests is limited", () => {
  const desk = new ClaimDesk(TEN, 30);
  for (let count = 0; count < 5_000; count++) desk.open(`ip-${count}`, "1", 100, 0);
  expect(() => desk.open("one-more", "1", 100, 0)).toThrow(/Many people/);
});
