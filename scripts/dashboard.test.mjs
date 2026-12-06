import test from "node:test";
import assert from "node:assert/strict";

import {
  allocateStaff,
  analyzeCapacity,
  forecast,
  INDIA_LOCATIONS,
  predictForest,
  percentile,
  scorePatient,
} from "../site/logic.mjs";

test("forest inference follows thresholds and averages estimator outputs", () => {
  const forest = [
    { left: [1, -1, -1], right: [2, -1, -1], feature: [0, -2, -2], threshold: [5, -2, -2], value: [0, 3, 7] },
    { left: [1, -1, -1], right: [2, -1, -1], feature: [0, -2, -2], threshold: [5, -2, -2], value: [0, 5, 9] },
  ];
  assert.equal(predictForest(forest, [4]), 4);
  assert.equal(predictForest(forest, [6]), 8);
});

test("percentile uses linear interpolation like the Python export", () => {
  assert.equal(percentile([1, 3, 9, 11], 0.5), 6);
});

test("India explorer includes all states and union territories with a distinct national demo", () => {
  assert.equal(INDIA_LOCATIONS.length, 37);
  assert.equal(INDIA_LOCATIONS[0].name, "All India demo");
  assert.equal(new Set(INDIA_LOCATIONS.slice(1).map((location) => location.name)).size, 36);
});

test("India location changes only the synthetic model temperature scenario", () => {
  const history = Array.from({ length: 7 }, (_, index) => ({
    date: `2024-01-0${index + 1}`,
    month: 1,
    temperature_c: 20,
    flu_index: 0.5,
    staff_on_duty: 30,
    emergency_admissions: 10,
  }));
  const data = {
    history,
    residual_band: [0, 0],
    features: [
      "day_of_week", "month", "is_weekend", "temperature_c", "flu_index",
      "local_event", "staff_on_duty", "adm_lag1", "adm_lag7", "adm_roll7",
    ],
    forest: [{
      left: [1, -1, -1],
      right: [2, -1, -1],
      feature: [3, -2, -2],
      threshold: [20.25, -2, -2],
      value: [0, 10, 50],
    }],
  };
  const baseline = forecast(data, { horizon: 1, fluIndex: 0.5, localEvent: false });
  const delhi = forecast(data, {
    horizon: 1, fluIndex: 0.5, localEvent: false, indiaLocation: "Delhi",
  });
  assert.equal(baseline[0].predicted_admissions, 10);
  assert.equal(delhi[0].predicted_admissions, 50);
});

test("capacity analysis applies discharge and demand assumptions per day", () => {
  const result = analyzeCapacity(
    [{ date: "2026-01-01", predicted_admissions: 100 }],
    100,
    90,
    0.25,
    0.2,
  );
  assert.equal(result[0].projected_occupied, 97);
  assert.equal(result[0].projected_free_beds, 3);
  assert.equal(result[0].status, "TIGHT");
});

test("triage rules preserve the educational score and band thresholds", () => {
  const low = scorePatient({
    age: 30, heartRate: 72, respRate: 14, systolicBp: 120,
    spo2: 98, temperature: 36.8, consciousness: "Alert",
  });
  const critical = scorePatient({
    age: 80, heartRate: 135, respRate: 28, systolicBp: 85,
    spo2: 89, temperature: 39.5, consciousness: "Pain",
  });
  assert.equal(low.band, "Low");
  assert.equal(critical.band, "Critical");
});

test("staff allocator prioritizes ICU under a constrained pool", () => {
  const allocation = allocateStaff(12, 100);
  const byDepartment = Object.fromEntries(allocation.map((row) => [row.department, row]));
  assert.equal(allocation.reduce((sum, row) => sum + row.allocated, 0), 12);
  assert.ok(byDepartment.ICU.unmet < byDepartment.Wards.unmet);
});
