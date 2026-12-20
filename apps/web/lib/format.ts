const whole = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});
const withPaise = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

/** Indian digit grouping: ₹1,20,000. Paise appear only when there are any. */
export const formatRupees = (amount: number) =>
  (Number.isInteger(amount) ? whole : withPaise).format(amount);

export const formatNumber = (value: number) => value.toLocaleString("en-IN");

/** A simulated day such as "2017-10-01". It has no time zone, so none is applied. */
export const formatDay = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

/** A real moment, shown in Indian time wherever the server runs. */
export const formatTime = (moment: Date) =>
  moment.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
