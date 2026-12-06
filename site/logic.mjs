export function predictForest(forest, features) {
  let total = 0;
  for (const tree of forest) {
    let node = 0;
    while (tree.left[node] !== -1) {
      node = features[tree.feature[node]] <= tree.threshold[node]
        ? tree.left[node]
        : tree.right[node];
    }
    total += tree.value[node];
  }
  return total / forest.length;
}

export function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

export const INDIA_LOCATIONS = [
  { name: "All India demo", region: "National demo", temperatureOffset: 0 },
  { name: "Andhra Pradesh", region: "South", temperatureOffset: 1.1 },
  { name: "Arunachal Pradesh", region: "Northeast", temperatureOffset: -1.4 },
  { name: "Assam", region: "Northeast", temperatureOffset: -0.8 },
  { name: "Bihar", region: "East", temperatureOffset: 0.8 },
  { name: "Chhattisgarh", region: "Central", temperatureOffset: 1.2 },
  { name: "Goa", region: "West", temperatureOffset: 1.5 },
  { name: "Gujarat", region: "West", temperatureOffset: 1.8 },
  { name: "Haryana", region: "North", temperatureOffset: -0.6 },
  { name: "Himachal Pradesh", region: "North", temperatureOffset: -2 },
  { name: "Jharkhand", region: "East", temperatureOffset: 0.4 },
  { name: "Karnataka", region: "South", temperatureOffset: 0.4 },
  { name: "Kerala", region: "South", temperatureOffset: 1.3 },
  { name: "Madhya Pradesh", region: "Central", temperatureOffset: 0.7 },
  { name: "Maharashtra", region: "West", temperatureOffset: 1.2 },
  { name: "Manipur", region: "Northeast", temperatureOffset: -1.2 },
  { name: "Meghalaya", region: "Northeast", temperatureOffset: -1.7 },
  { name: "Mizoram", region: "Northeast", temperatureOffset: -0.6 },
  { name: "Nagaland", region: "Northeast", temperatureOffset: -1.1 },
  { name: "Odisha", region: "East", temperatureOffset: 1.1 },
  { name: "Punjab", region: "North", temperatureOffset: -0.4 },
  { name: "Rajasthan", region: "North", temperatureOffset: 1.6 },
  { name: "Sikkim", region: "Northeast", temperatureOffset: -2.2 },
  { name: "Tamil Nadu", region: "South", temperatureOffset: 1.6 },
  { name: "Telangana", region: "South", temperatureOffset: 1 },
  { name: "Tripura", region: "Northeast", temperatureOffset: 0.2 },
  { name: "Uttar Pradesh", region: "North", temperatureOffset: 0.2 },
  { name: "Uttarakhand", region: "North", temperatureOffset: -1.8 },
  { name: "West Bengal", region: "East", temperatureOffset: 0.9 },
  { name: "Andaman and Nicobar Islands", region: "Island territories", temperatureOffset: 2 },
  { name: "Chandigarh", region: "North", temperatureOffset: -0.4 },
  { name: "Dadra and Nagar Haveli and Daman and Diu", region: "West", temperatureOffset: 1.6 },
  { name: "Delhi", region: "North", temperatureOffset: 0.5 },
  { name: "Jammu and Kashmir", region: "North", temperatureOffset: -2.4 },
  { name: "Ladakh", region: "North", temperatureOffset: -4 },
  { name: "Lakshadweep", region: "Island territories", temperatureOffset: 2.2 },
  { name: "Puducherry", region: "South", temperatureOffset: 1.5 },
];

export function indiaLocation(name) {
  return INDIA_LOCATIONS.find((location) => location.name === name) ?? INDIA_LOCATIONS[0];
}

export function forecast(data, { horizon, fluIndex, localEvent, indiaLocation: locationName }) {
  const rows = [...data.history];
  const history = data.history;
  const location = indiaLocation(locationName);
  const series = history.map((row) => row.emergency_admissions);
  const lastDate = new Date(`${history.at(-1).date}T00:00:00Z`);
  const output = [];

  for (let step = 1; step <= horizon; step += 1) {
    const date = new Date(lastDate);
    date.setUTCDate(date.getUTCDate() + step);
    const dayOfWeek = date.getUTCDay() === 0 ? 6 : date.getUTCDay() - 1;
    const month = date.getUTCMonth() + 1;
    const monthRows = rows.filter((row) => row.month === month);
    const seasonalRows = monthRows.length ? monthRows : rows;
    const mean = (field) => seasonalRows.reduce((sum, row) => sum + row[field], 0) / seasonalRows.length;
    const staffRows = rows.slice(-30);
    const staff = Math.round(staffRows.reduce((sum, row) => sum + row.staff_on_duty, 0) / staffRows.length);
    const lastSeven = series.slice(-7);
    const featureValues = {
      day_of_week: dayOfWeek,
      month,
      is_weekend: Number(dayOfWeek >= 5),
      temperature_c: mean("temperature_c") + location.temperatureOffset,
      flu_index: fluIndex,
      local_event: Number(localEvent),
      staff_on_duty: staff,
      adm_lag1: series.at(-1),
      adm_lag7: series.at(-7),
      adm_roll7: lastSeven.reduce((sum, value) => sum + value, 0) / lastSeven.length,
    };
    const prediction = predictForest(
      data.forest,
      data.features.map((feature) => featureValues[feature]),
    );
    series.push(prediction);
    output.push({
      date: date.toISOString().slice(0, 10),
      predicted_admissions: prediction,
      lower: prediction + data.residual_band[0],
      upper: prediction + data.residual_band[1],
    });
  }
  return output;
}

export function analyzeCapacity(forecastRows, totalBeds, occupiedNow, admitRate, dischargeRate) {
  let occupied = occupiedNow;
  return forecastRows.map((row) => {
    const demand = row.predicted_admissions * admitRate;
    occupied = occupied * (1 - dischargeRate) + demand;
    const free = totalBeds - occupied;
    return {
      date: row.date,
      predicted_bed_demand: demand,
      projected_occupied: occupied,
      projected_free_beds: free,
      shortage: Math.max(0, -free),
      status: free <= 0 ? "SHORTAGE" : free <= 15 ? "TIGHT" : "OK",
    };
  });
}

export function scorePatient(patient) {
  const band = (value, rules) => rules.find((rule) => rule.test(value))?.points ?? 0;
  const contributions = {
    Age: band(patient.age, [
      { test: (value) => value >= 75, points: 2 },
      { test: (value) => value >= 60, points: 1 },
    ]),
    "Heart rate": band(patient.heartRate, [
      { test: (value) => value >= 130 || value <= 40, points: 3 },
      { test: (value) => value >= 110 || value <= 50, points: 2 },
      { test: (value) => value >= 100, points: 1 },
    ]),
    "Respiratory rate": band(patient.respRate, [
      { test: (value) => value >= 26 || value <= 8, points: 3 },
      { test: (value) => value >= 21, points: 2 },
      { test: (value) => value >= 18, points: 1 },
    ]),
    "Systolic BP": band(patient.systolicBp, [
      { test: (value) => value <= 90, points: 3 },
      { test: (value) => value <= 100, points: 2 },
      { test: (value) => value <= 110, points: 1 },
    ]),
    SpO2: band(patient.spo2, [
      { test: (value) => value <= 91, points: 3 },
      { test: (value) => value <= 93, points: 2 },
      { test: (value) => value <= 95, points: 1 },
    ]),
    Temperature: band(patient.temperature, [
      { test: (value) => value >= 39.1 || value <= 35, points: 2 },
      { test: (value) => value >= 38.1, points: 1 },
    ]),
    Consciousness: { Alert: 0, Voice: 2, Pain: 3, Unresponsive: 3 }[patient.consciousness],
  };
  const score = Object.values(contributions).reduce((sum, value) => sum + value, 0);
  return {
    score,
    band: score <= 3 ? "Low" : score <= 7 ? "Medium" : score <= 11 ? "High" : "Critical",
    contributions,
  };
}

export function allocateStaff(pool, expectedInpatient) {
  const departments = [
    { name: "Emergency", share: 0.55, patientsPerStaff: 4, unitCost: 1, penalty: 30, cap: 30 },
    { name: "ICU", share: 0.1, patientsPerStaff: 1.5, unitCost: 1.6, penalty: 80, cap: 20 },
    { name: "Wards", share: 0.35, patientsPerStaff: 6, unitCost: 0.8, penalty: 15, cap: 30 },
  ].map((department) => ({
    ...department,
    need: expectedInpatient * department.share / department.patientsPerStaff,
    allocated: 0,
  }));
  let remaining = pool;
  const priority = [...departments].sort((a, b) => (b.penalty + b.unitCost) - (a.penalty + a.unitCost));
  for (const department of priority) {
    department.allocated = Math.min(department.need, department.cap, remaining);
    remaining -= department.allocated;
  }
  return departments.map((department) => ({
    department: department.name,
    staff_needed: department.need,
    allocated: department.allocated,
    unmet: Math.max(0, department.need - department.allocated),
    coverage_pct: department.need ? 100 * department.allocated / department.need : 100,
  }));
}
