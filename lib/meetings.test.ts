import { test } from "node:test";
import assert from "node:assert/strict";
import { itemMotionText, noticeCheck, quorumCheck } from "./meetings.ts";

test("notice needs two weeks before the meeting", () => {
  const meets = "2027-02-20T18:00:00Z";
  assert.equal(noticeCheck(meets, "2027-02-06T18:00:00Z").ok, true);
  assert.equal(noticeCheck(meets, "2027-02-10T18:00:00Z").late, true);
  const notSent = noticeCheck(meets, null, new Date("2027-02-01T00:00:00Z"));
  assert.equal(notSent.sent, false);
  assert.equal(notSent.late, false);
  assert.equal(noticeCheck(meets, null, new Date("2027-02-15T00:00:00Z")).late, true);
});

test("quorum and the remote limit", () => {
  const q = quorumCheck([{ remote: true }, { remote: true }, { remote: false }], 3, 2);
  assert.equal(q.hasQuorum, true);
  assert.equal(q.overRemoteCap, false);
  const allRemote = quorumCheck([{ remote: true }, { remote: true }, { remote: true }], 3, 2);
  assert.equal(allRemote.overRemoteCap, true);
  assert.equal(quorumCheck([{ remote: false }], 3, 2).hasQuorum, false);
});

test("motion wording", () => {
  assert.equal(itemMotionText("Windward (USA 1)", 180, true), "Rate Windward (USA 1) at 180P");
  assert.equal(itemMotionText("Fees", null, false), "Approve: Fees");
});
