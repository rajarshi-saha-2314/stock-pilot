import { expect, it } from "vitest";
import { createForecastClient } from "../src/forecast-client.js";

it("says so when the forecast service is down", async () => {
  const getForecast = createForecastClient("http://127.0.0.1:1"); // nothing listens on port 1
  await expect(getForecast([1], "2017-09-30")).rejects.toThrow("not reachable");
});
