# Evaluation results

Filled in by the evaluation scripts.

<!-- forecast:start -->

## Demand forecast: baselines vs LightGBM

Validation window 2017-07-01 to 2017-09-30, 32,200 forecasts (50 items, horizons of 1 to 7 days). Cells show WAPE, with MAE in units in brackets. Lower is better.

| Overall | moving_average_7 | seasonal_naive | lightgbm |
|---|---:|---:|---:|
| All items | 15.4% (1.90) | 14.6% (1.81) | 10.9% (1.35) |

| Category | moving_average_7 | seasonal_naive | lightgbm |
|---|---:|---:|---:|
| bakery | 15.3% (2.16) | 14.7% (2.08) | 10.9% (1.54) |
| beverages | 15.6% (1.79) | 14.9% (1.72) | 10.7% (1.22) |
| dairy | 14.6% (1.95) | 14.3% (1.91) | 10.7% (1.42) |
| household | 17.2% (1.40) | 18.1% (1.47) | 13.7% (1.12) |
| personal care | 17.4% (1.47) | 17.4% (1.46) | 12.6% (1.06) |
| produce | 14.8% (2.10) | 13.4% (1.90) | 10.1% (1.43) |
| snacks | 14.3% (2.54) | 12.6% (2.24) | 9.7% (1.72) |
| staples | 16.6% (1.68) | 15.9% (1.60) | 11.9% (1.20) |

| Days ahead | moving_average_7 | seasonal_naive | lightgbm |
|---|---:|---:|---:|
| 1 | 15.2% (1.88) | 14.6% (1.81) | 10.9% (1.34) |
| 2 | 15.3% (1.89) | 14.6% (1.81) | 10.9% (1.35) |
| 3 | 15.4% (1.90) | 14.6% (1.81) | 10.9% (1.35) |
| 4 | 15.4% (1.91) | 14.6% (1.81) | 10.9% (1.34) |
| 5 | 15.5% (1.91) | 14.6% (1.81) | 10.9% (1.35) |
| 6 | 15.6% (1.92) | 14.6% (1.81) | 10.9% (1.34) |
| 7 | 15.6% (1.93) | 14.6% (1.81) | 10.9% (1.35) |

<!-- forecast:end -->
