import { expect, it, vi } from "vitest";
import { getStatus } from "../../src/index.js";
import { makeEnv } from "../helpers/kit.js";

it("reads status in six queries and keeps counts separate by workspace and source", async () => {
  const e = await makeEnv();
  try {
    const op = await e.applyOnce({ lead_score: 71 });
    const comp = await e.compensateOnce(op.id);
    expect((await getStatus(e.kit, e.viewer)).compensations_unknown).toBe(0);
    const pending = await e.planAndApprove({ lead_score: 73 }, { record_ref: "contact-0002" });
    // Seed overlapping state names with distinct counts in the scratch database.
    await e.kit.db.query("UPDATE compensations SET state = 'unknown' WHERE id = $1", [comp.compensation_id]);
    await e.kit.db.query("UPDATE operations SET state = 'failed' WHERE id = $1", [op.id]);
    await e.kit.db.query("UPDATE jobs SET state = 'failed' WHERE operation_id = $1", [op.id]);
    await e.kit.db.query("UPDATE jobs SET state = 'leased' WHERE id = $1", [pending.job_id]);

    const query = vi.spyOn(e.kit.db, "query");
    const status = await getStatus(e.kit, e.viewer);
    const populatedCalls = query.mock.calls.length;
    query.mockClear();
    const empty = await getStatus(e.kit, e.operatorB);
    expect(status.jobs).toEqual({ queued: 0, running: 1, failed: 2 });
    expect(status.operations).toMatchObject({ approved: 1, failed: 1, unknown: 0 });
    expect(status.compensations_unknown).toBe(1);
    expect(status.attention.map((a) => a.state)).toEqual(["compensation_unknown", "failed", "job_failed", "job_failed"]);
    expect(empty.jobs).toEqual({ queued: 0, running: 0, failed: 0 });
    expect(Object.values(empty.operations).every((n) => n === 0)).toBe(true);
    expect(empty.compensations_unknown).toBe(0);
    expect(empty.attention).toEqual([]);
    expect([populatedCalls, query.mock.calls.length]).toEqual([6, 6]);
  } finally {
    await e.close();
  }
});
