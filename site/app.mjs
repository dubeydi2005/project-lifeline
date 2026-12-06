import { allocateStaff, analyzeCapacity, forecast, scorePatient } from "./logic.mjs";

const $ = (selector) => document.querySelector(selector);
const byId = (id) => document.getElementById(id);
let modelData;
let currentForecast = [];
let currentCapacity = [];

function number(id) {
  return Number(byId(id).value);
}

function setText(id, value) {
  byId(id).textContent = value;
}

function fmt(value, digits = 0) {
  return Number(value).toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function svgLineChart(series, { height = 270, labels = true } = {}) {
  const width = 900;
  const pad = { top: 16, right: 18, bottom: labels ? 38 : 14, left: 48 };
  const values = series.flatMap((item) => item.values.map((point) => point.y));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pointCount = Math.max(...series.map((item) => (item.offset ?? 0) + item.values.length));
  const x = (index) => pad.left + index * (width - pad.left - pad.right) / Math.max(pointCount - 1, 1);
  const y = (value) => height - pad.bottom - (value - min) * (height - pad.top - pad.bottom) / span;
  const paths = series.map((item) => {
    const points = item.values.map((point, index) => `${index ? "L" : "M"}${x(index + (item.offset ?? 0)).toFixed(1)},${y(point.y).toFixed(1)}`).join(" ");
    return `<path d="${points}" fill="none" stroke="${item.color}" stroke-width="3" ${item.dash ? 'stroke-dasharray="7 5"' : ""}/>`;
  }).join("");
  const tickValues = [min, min + span / 2, max];
  const ticks = tickValues.map((value) => `<text x="${pad.left - 8}" y="${y(value) + 4}" text-anchor="end">${fmt(value, 0)}</text>`).join("");
  const grid = tickValues.map((value) => `<line x1="${pad.left}" x2="${width - pad.right}" y1="${y(value)}" y2="${y(value)}"/>`).join("");
  const pointsByPosition = new Map();
  for (const item of series) {
    item.values.forEach((point, index) => pointsByPosition.set(index + (item.offset ?? 0), point));
  }
  const dateLabels = labels && pointsByPosition.size
    ? [pointsByPosition.get(0), pointsByPosition.get(Math.floor((pointCount - 1) / 2)), pointsByPosition.get(pointCount - 1)]
      .map((point, index) => `<text x="${[pad.left, width / 2, width - pad.right][index]}" y="${height - 8}" text-anchor="${["start", "middle", "end"][index]}">${point?.label ?? ""}</text>`)
      .join("")
    : "";
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Line chart">
    <g class="grid">${grid}</g><g class="axis-labels">${ticks}${dateLabels}</g>${paths}</svg>`;
}

function svgBars(rows, labelKey, valueKey, color = "#22D3EE") {
  const width = 900;
  const rowHeight = 32;
  const height = Math.max(140, rows.length * rowHeight + 20);
  const max = Math.max(...rows.map((row) => row[valueKey]), 1);
  const labelWidth = 160;
  const valueWidth = 70;
  const bars = rows.map((row, index) => {
    const y = 12 + index * rowHeight;
    const barWidth = (width - labelWidth - valueWidth - 24) * row[valueKey] / max;
    return `<text x="8" y="${y + 18}">${row[labelKey]}</text>
      <rect x="${labelWidth}" y="${y + 4}" width="${barWidth}" height="16" rx="5" fill="${color}"/>
      <text x="${Math.min(labelWidth + barWidth + 8, width - valueWidth)}" y="${y + 18}">${fmt(row[valueKey] * 100, 1)}%</text>`;
  }).join("");
  return `<svg class="chart bars" viewBox="0 0 ${width} ${height}" role="img" aria-label="Horizontal bar chart">${bars}</svg>`;
}

function table(headers, rows, { maxRows = 200 } = {}) {
  const head = headers.map((header) => `<th scope="col">${header}</th>`).join("");
  const body = rows.slice(0, maxRows).map((row) =>
    `<tr>${row.map((cell) => `<td>${String(cell ?? "")}</td>`).join("")}</tr>`).join("");
  return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function renderForecast() {
  const horizon = number("horizon");
  currentForecast = forecast(modelData, {
    horizon,
    fluIndex: number("flu"),
    localEvent: byId("event").checked,
  });
  const last = modelData.history.at(-1);
  const delta = currentForecast[0].predicted_admissions - last.emergency_admissions;
  setText("next-admissions", fmt(currentForecast[0].predicted_admissions));
  setText("next-change", `${delta >= 0 ? "+" : ""}${fmt(delta)} vs last day`);
  setText("current-beds", fmt(number("beds") - last.beds_occupied));
  setText("model-r2", fmt(modelData.metrics.r2, 2));
  setText("model-mae", `MAE ${fmt(modelData.metrics.mae, 1)}`);

  const observed = modelData.history.slice(-60).map((row) => ({
    label: row.date.slice(5), y: row.emergency_admissions,
  }));
  const forecastPoints = [{
    label: modelData.history.at(-1).date.slice(5),
    y: modelData.history.at(-1).emergency_admissions,
  }, ...currentForecast.map((row) => ({
    label: row.date.slice(5), y: row.predicted_admissions,
  }))];
  $("#forecast-chart").innerHTML = svgLineChart([
    { name: "Observed", color: "#9BE7FF", values: observed },
    { name: "Forecast", color: "#2DD4BF", values: forecastPoints, offset: observed.length - 1, dash: true },
  ]);
  setText("forecast-legend", `Observed • ${horizon}-day forecast • approximate 90% band from held-out residuals`);
  $("#forecast-table").innerHTML = table(
    ["Date", "Predicted admissions", "Lower band", "Upper band"],
    currentForecast.map((row) => [
      row.date, fmt(row.predicted_admissions, 1), fmt(row.lower, 1), fmt(row.upper, 1),
    ]),
  );
  renderCapacity();
  renderOptimizer();
}

function renderCapacity() {
  const last = modelData.history.at(-1);
  currentCapacity = analyzeCapacity(
    currentForecast, number("beds"), last.beds_occupied, number("admit"), number("discharge"),
  );
  const shortageDays = currentCapacity.filter((row) => row.status === "SHORTAGE").length;
  const bedDays = currentCapacity.reduce((sum, row) => sum + row.shortage, 0);
  setText("peak-shortage", `${fmt(Math.max(...currentCapacity.map((row) => row.shortage)), 0)} beds`);
  setText("shortage-days", `${shortageDays} / ${currentCapacity.length}`);
  setText("unmet-bed-days", fmt(bedDays, 0));
  $("#capacity-chart").innerHTML = svgLineChart([
    { color: "#22D3EE", values: currentCapacity.map((row) => ({ label: row.date.slice(5), y: row.projected_free_beds })) },
  ]);
  $("#capacity-table").innerHTML = table(
    ["Date", "Bed demand", "Projected occupied", "Free beds", "Status"],
    currentCapacity.map((row) => [
      row.date, fmt(row.predicted_bed_demand, 1), fmt(row.projected_occupied, 1),
      fmt(row.projected_free_beds, 1), row.status,
    ]),
  );
}

function renderTriage() {
  const fieldIds = ["age", "heart-rate", "resp-rate", "systolic-bp", "spo2", "temperature"];
  if (fieldIds.some((id) => !byId(id).value || !byId(id).validity.valid)) {
    setText("triage-score", "—");
    setText("triage-band", "Enter values in range");
    byId("triage-meter").value = 0;
    return;
  }
  const result = scorePatient({
    age: number("age"),
    heartRate: number("heart-rate"),
    respRate: number("resp-rate"),
    systolicBp: number("systolic-bp"),
    spo2: number("spo2"),
    temperature: number("temperature"),
    consciousness: byId("consciousness").value,
  });
  setText("triage-score", `${result.score} / 20`);
  setText("triage-band", result.band);
  byId("triage-meter").value = result.score;
  $("#triage-parts").innerHTML = table(
    ["Illustrative factor", "Points"],
    Object.entries(result.contributions).map(([name, value]) => [name, value]),
  );
}

function renderOptimizer() {
  const expectedInpatient = currentForecast.reduce((sum, row) => sum + row.predicted_admissions, 0)
    / currentForecast.length * number("admit");
  const allocation = allocateStaff(number("pool"), expectedInpatient);
  $("#optimizer-table").innerHTML = table(
    ["Department", "Staff needed", "Allocated", "Unmet", "Coverage"],
    allocation.map((row) => [
      row.department, fmt(row.staff_needed, 2), fmt(row.allocated, 2),
      fmt(row.unmet, 2), `${fmt(row.coverage_pct, 1)}%`,
    ]),
  );
  setText("optimizer-total", fmt(allocation.reduce((sum, row) => sum + row.allocated, 0), 1));
}

function renderPerformance() {
  const rows = modelData.test;
  $("#performance-chart").innerHTML = svgLineChart([
    { color: "#9BE7FF", values: rows.map((row) => ({ label: row.date.slice(5), y: row.actual })) },
    { color: "#2DD4BF", dash: true, values: rows.map((row) => ({ label: row.date.slice(5), y: row.predicted })) },
  ]);
  setText("r2", fmt(modelData.metrics.r2, 3));
  setText("mae", fmt(modelData.metrics.mae, 2));
  setText("rmse", fmt(modelData.metrics.rmse, 2));
  setText("test-days", `${modelData.metrics.test_days} chronologically held-out days`);
  $("#importance-chart").innerHTML = svgBars(
    [...modelData.feature_importance].sort((a, b) => a.importance - b.importance),
    "feature", "importance",
  );
}

function renderDataset() {
  const rows = modelData.history.slice(-200);
  $("#dataset-table").innerHTML = table(
    ["Date", "Admissions", "Beds occupied", "Beds available", "Temperature °C", "Flu index", "Event"],
    rows.map((row) => [
      row.date, row.emergency_admissions, row.beds_occupied, row.beds_available,
      row.temperature_c, row.flu_index, row.local_event ? "Yes" : "No",
    ]),
  );
  const csvRows = [
    Object.keys(modelData.history[0]),
    ...modelData.history.map((row) => Object.values(row)),
  ];
  const csv = csvRows.map((row) => row.join(",")).join("\n");
  byId("download-data").href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
}

function renderAll() {
  renderForecast();
  renderTriage();
  renderPerformance();
  renderDataset();
}

function updateControlOutput(control) {
  const output = control.dataset.output && byId(control.dataset.output);
  if (!output) return;
  const value = control.dataset.outputFormat === "percent"
    ? `${Math.round(Number(control.value) * 100)}%`
    : control.dataset.outputFormat === "decimal"
      ? Number(control.value).toFixed(2)
      : control.dataset.outputFormat === "days"
        ? `${control.value} days`
        : control.value;
  output.value = value;
  output.textContent = value;
}

function showError(message) {
  $("#app-error").hidden = false;
  setText("app-error-message", message);
}

async function start() {
  try {
    const response = await fetch(new URL("./data.json", window.location.href));
    if (!response.ok) throw new Error(`Could not load generated dashboard data (${response.status}).`);
    modelData = await response.json();
    setText("model-info", `${modelData.model.history_days} synthetic history days • ${modelData.model.trees} Random Forest trees`);
    renderAll();
    document.body.classList.add("ready");
  } catch (error) {
    showError(`${error.message} The dashboard data is generated by the GitHub Pages workflow.`);
  }
}

const forecastControlIds = new Set(["horizon", "flu", "event", "beds", "admit", "discharge", "pool"]);
for (const control of document.querySelectorAll("input, select")) {
  control.addEventListener("input", () => {
    updateControlOutput(control);
    if (modelData) {
      if (forecastControlIds.has(control.id)) renderForecast();
      else renderTriage();
    }
  });
}

for (const button of document.querySelectorAll("[data-tab]")) {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-tab]").forEach((tab) => {
      tab.setAttribute("aria-selected", "false");
      tab.tabIndex = -1;
    });
    document.querySelectorAll("[data-panel]").forEach((panel) => panel.hidden = true);
    button.setAttribute("aria-selected", "true");
    button.tabIndex = 0;
    byId(`panel-${button.dataset.tab}`).hidden = false;
  });
}

document.querySelector(".tabs").addEventListener("keydown", (event) => {
  const tabs = [...document.querySelectorAll("[data-tab]")];
  const activeIndex = tabs.indexOf(document.activeElement);
  let nextIndex;
  if (event.key === "ArrowRight") nextIndex = (activeIndex + 1) % tabs.length;
  if (event.key === "ArrowLeft") nextIndex = (activeIndex - 1 + tabs.length) % tabs.length;
  if (event.key === "Home") nextIndex = 0;
  if (event.key === "End") nextIndex = tabs.length - 1;
  if (nextIndex !== undefined) {
    event.preventDefault();
    tabs[nextIndex].focus();
    tabs[nextIndex].click();
  }
});

for (const button of document.querySelectorAll("[data-preset]")) {
  button.addEventListener("click", () => {
    const values = button.dataset.preset === "surge"
      ? { horizon: 14, flu: 0.95, beds: 180, admit: 0.35, discharge: 0.12, pool: 8 }
      : { horizon: 7, flu: 0.5, beds: 180, admit: 0.25, discharge: 0.18, pool: 8 };
    for (const [id, value] of Object.entries(values)) {
      const control = byId(id);
      control.value = value;
      updateControlOutput(control);
    }
    byId("event").checked = button.dataset.preset === "surge";
    if (modelData) renderForecast();
  });
}

start();
