import { env } from "@stockpilot/db";
import { z } from "zod";

const forecastResponseSchema = z.object({
  model_version: z.string(),
  as_of_date: z.string(),
  forecasts: z.array(
    z.object({
      item_id: z.int(),
      daily: z.array(z.object({ date: z.string(), qty: z.number().nonnegative() })),
      total: z.number().nonnegative(),
    }),
  ),
});

export type ForecastResponse = z.infer<typeof forecastResponseSchema>;

/** Seven days of demand per item, as known at the end of asOfDate. Tests pass in a fake one. */
export type GetForecast = (itemIds: number[], asOfDate: string) => Promise<ForecastResponse>;

const TIMEOUT_MS = 10_000;

export function createForecastClient(
  baseUrl = env("FORECAST_URL", "http://127.0.0.1:8000"),
): GetForecast {
  return async (itemIds, asOfDate) => {
    const response = await fetch(new URL("/forecast", baseUrl), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ item_ids: itemIds, as_of_date: asOfDate }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch((error: Error) => {
      // Node only says "fetch failed", which helps neither the agent nor the owner
      throw new Error(`The forecast service is not reachable (${error.message})`);
    });
    if (!response.ok) {
      throw new Error(`Forecast service answered ${response.status}: ${await response.text()}`);
    }
    return forecastResponseSchema.parse(await response.json());
  };
}
