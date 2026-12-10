import { describe, expect, it } from "vitest";
import { MOVE_RULES, moveProblem } from "@/lib/move-rules";

const from = { lat: 53.5, lng: -113.5 };
const ok = { from, to: { lat: 53.51, lng: -113.5 }, myRecentMoves: 0, movedByOtherRecently: false };

describe("moveProblem", () => {
  it("allows a normal correction", () => {
    expect(moveProblem(ok)).toBeNull();
  });
  it("rejects spots outside Alberta", () => {
    expect(moveProblem({ ...ok, to: { lat: 50, lng: -122 } })).toMatch(/inside Alberta/);
  });
  it("rejects a move to the same spot", () => {
    expect(moveProblem({ ...ok, to: { lat: 53.50005, lng: -113.5 } })).toMatch(/same spot/);
  });
  it("rejects moves further than the limit", () => {
    // ~1 degree of latitude is ~111 km
    expect(moveProblem({ ...ok, to: { lat: 54.5, lng: -113.5 } })).toMatch(/more than 50 km/);
  });
  it("blocks others right after someone moved it", () => {
    expect(moveProblem({ ...ok, movedByOtherRecently: true })).toMatch(/just adjusted/);
  });
  it("caps moves per person per hour", () => {
    expect(moveProblem({ ...ok, myRecentMoves: MOVE_RULES.perPersonPerHour - 1 })).toBeNull();
    expect(moveProblem({ ...ok, myRecentMoves: MOVE_RULES.perPersonPerHour })).toMatch(/last hour/);
  });
});
