import { describe, expect, it } from "vitest";
import { addDays, startOfWeek } from "../src/dates.js";

describe("dates", () => {
  it("adds and subtracts days across month and year ends", () => {
    expect(addDays("2017-12-31", 1)).toBe("2018-01-01");
    expect(addDays("2017-10-01", -1)).toBe("2017-09-30");
  });

  it("starts the week on Monday, including for a Sunday", () => {
    expect(startOfWeek("2017-10-02")).toBe("2017-10-02"); // Monday
    expect(startOfWeek("2017-10-04")).toBe("2017-10-02");
    expect(startOfWeek("2017-10-01")).toBe("2017-09-25"); // Sunday
  });
});
