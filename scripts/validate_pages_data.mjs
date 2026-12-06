import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { forecast } from "../site/logic.mjs";

const data = JSON.parse(await readFile(new URL("../site/data.json", import.meta.url), "utf8"));
assert.equal(data.history.length, 730);
assert.equal(data.test.length, data.metrics.test_days);
assert.equal(data.forest.length, 300);
assert.equal(data.reference_forecast.length, 14);

const browserForecast = forecast(data, { horizon: 14, fluIndex: 0.5, localEvent: false });
for (let index = 0; index < browserForecast.length; index += 1) {
  for (const key of ["date", "predicted_admissions", "lower", "upper"]) {
    const actual = browserForecast[index][key];
    const expected = data.reference_forecast[index][key];
    if (typeof expected === "number") {
      assert.ok(Math.abs(actual - expected) < 1e-8, `${key} differs on forecast day ${index + 1}`);
    } else {
      assert.equal(actual, expected);
    }
  }
}

console.log("Generated dashboard data matches the original Python forecast.");
