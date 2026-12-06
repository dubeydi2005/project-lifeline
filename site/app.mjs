import { allocateStaff, analyzeCapacity, forecast, INDIA_LOCATIONS, indiaLocation, scorePatient } from "./logic.mjs";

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

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function svgLineChart(series, { height = 270, labels = true, zeroLine = false } = {}) {
  const width = 900;
  const pad = { top: 16, right: 18, bottom: labels ? 38 : 14, left: 48 };
  const values = series.flatMap((item) => [
    ...item.values.map((point) => point.y),
    ...(item.band ?? []).flatMap((point) => [point.lower, point.upper]),
  ]);
  const min = Math.min(...values, ...(zeroLine ? [0] : []));
  const max = Math.max(...values, ...(zeroLine ? [0] : []));
  const span = max - min || 1;
  const pointCount = Math.max(...series.map((item) => (item.offset ?? 0) + item.values.length));
  const x = (index) => pad.left + index * (width - pad.left - pad.right) / Math.max(pointCount - 1, 1);
  const y = (value) => height - pad.bottom - (value - min) * (height - pad.top - pad.bottom) / span;
  const bands = series.map((item, seriesIndex) => {
    if (!item.band) return "";
    const upper = item.band.map((point, index) => `${x(index + (item.offset ?? 0)).toFixed(1)},${y(point.upper).toFixed(1)}`);
    const lower = [...item.band].reverse().map((point, index) => {
      const sourceIndex = item.band.length - index - 1;
      return `${x(sourceIndex + (item.offset ?? 0)).toFixed(1)},${y(point.lower).toFixed(1)}`;
    });
    return `<polygon class="series-band-${seriesIndex}" points="${upper.concat(lower).join(" ")}" fill="${item.bandColor ?? item.color}" fill-opacity="0.14"><title>${escapeHtml(item.bandLabel ?? "Forecast interval")}</title></polygon>`;
  }).join("");
  const paths = series.map((item, seriesIndex) => {
    const points = item.values.map((point, index) => `${index ? "L" : "M"}${x(index + (item.offset ?? 0)).toFixed(1)},${y(point.y).toFixed(1)}`).join(" ");
    const markers = item.values.map((point, index) => {
      const px = x(index + (item.offset ?? 0)).toFixed(1);
      const py = y(point.y).toFixed(1);
      const tooltip = point.tooltip ?? `${point.label ?? ""}: ${fmt(point.y, 1)}`;
      return `<circle class="chart-point" cx="${px}" cy="${py}" r="3.5" fill="${point.color ?? item.color}" tabindex="0" role="graphics-symbol" aria-label="${escapeHtml(tooltip)}"><title>${escapeHtml(tooltip)}</title></circle>`;
    }).join("");
    return `<g class="series-line-${seriesIndex}"><path d="${points}" fill="none" stroke="${item.color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" ${item.dash ? 'stroke-dasharray="7 5"' : ""}/>${markers}</g>`;
  }).join("");
  const tickValues = [min, min + span / 2, max];
  const ticks = tickValues.map((value) => `<text x="${pad.left - 8}" y="${y(value) + 4}" text-anchor="end">${fmt(value, 0)}</text>`).join("");
  const grid = tickValues.map((value) => `<line x1="${pad.left}" x2="${width - pad.right}" y1="${y(value)}" y2="${y(value)}"/>`).join("");
  const baseline = zeroLine ? `<line class="zero-line" x1="${pad.left}" x2="${width - pad.right}" y1="${y(0)}" y2="${y(0)}"><title>Zero beds available</title></line>` : "";
  const pointsByPosition = new Map();
  for (const item of series) {
    item.values.forEach((point, index) => pointsByPosition.set(index + (item.offset ?? 0), point));
  }
  const dateLabels = labels && pointsByPosition.size
    ? [pointsByPosition.get(0), pointsByPosition.get(Math.floor((pointCount - 1) / 2)), pointsByPosition.get(pointCount - 1)]
      .map((point, index) => `<text x="${[pad.left, width / 2, width - pad.right][index]}" y="${height - 8}" text-anchor="${["start", "middle", "end"][index]}">${point?.label ?? ""}</text>`)
      .join("")
    : "";
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Interactive line chart">
    <g class="grid">${grid}</g>${bands}${baseline}<g class="axis-labels">${ticks}${dateLabels}</g>${paths}</svg>`;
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
      <rect x="${labelWidth}" y="${y + 4}" width="${barWidth}" height="16" rx="5" fill="${color}"><title>${row[labelKey]}: ${fmt(row[valueKey] * 100, 1)}%</title></rect>
      <text x="${Math.min(labelWidth + barWidth + 8, width - valueWidth)}" y="${y + 18}">${fmt(row[valueKey] * 100, 1)}%</text>`;
  }).join("");
  return `<svg class="chart bars" viewBox="0 0 ${width} ${height}" role="img" aria-label="Horizontal bar chart">${bars}</svg>`;
}

function svgContributions(contributions) {
  const rows = Object.entries(contributions);
  const width = 800;
  const rowHeight = 34;
  const height = rows.length * rowHeight + 20;
  const maxBarWidth = 390;
  const bars = rows.map(([label, points], index) => {
    const y = 12 + index * rowHeight;
    const barWidth = maxBarWidth * points / 3;
    const color = points === 3 ? "#ff6b76" : points === 2 ? "#f5b04c" : "#22d3ee";
    return `<text x="8" y="${y + 18}">${escapeHtml(label)}</text>
      <rect class="contribution-track" x="170" y="${y + 5}" width="${maxBarWidth}" height="14" rx="7"/>
      <rect x="170" y="${y + 5}" width="${barWidth}" height="14" rx="7" fill="${color}"><title>${escapeHtml(label)}: ${points} points</title></rect>
      <text x="580" y="${y + 18}">${points} / 3</text>`;
  }).join("");
  return `<svg class="chart bars contribution-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Illustrative score contributions">${bars}</svg>`;
}

function svgAllocation(rows) {
  const width = 900;
  const labelWidth = 145;
  const trackWidth = 470;
  const rowHeight = 50;
  const height = rows.length * rowHeight + 30;
  const maxNeed = Math.max(...rows.map((row) => row.staff_needed), 1);
  const bars = rows.map((row, index) => {
    const y = 14 + index * rowHeight;
    const requestedWidth = trackWidth * row.staff_needed / maxNeed;
    const allocatedWidth = trackWidth * row.allocated / maxNeed;
    return `<text x="8" y="${y + 20}">${escapeHtml(row.department)}</text>
      <rect class="allocation-track" x="${labelWidth}" y="${y + 4}" width="${requestedWidth}" height="18" rx="8">
        <title>${escapeHtml(row.department)} need: ${fmt(row.staff_needed, 1)}</title>
      </rect>
      <rect x="${labelWidth}" y="${y + 4}" width="${allocatedWidth}" height="18" rx="8" fill="#2dd4bf">
        <title>${escapeHtml(row.department)} allocated: ${fmt(row.allocated, 1)}</title>
      </rect>
      <text x="${labelWidth + trackWidth + 18}" y="${y + 19}">${fmt(row.allocated, 1)} / ${fmt(row.staff_needed, 1)}</text>
      <text class="allocation-unmet" x="${labelWidth + trackWidth + 125}" y="${y + 19}">${fmt(row.unmet, 1)} unmet</text>`;
  }).join("");
  return `<svg class="chart bars allocation-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Staff needed compared with staff allocated">${bars}</svg>`;
}

function svgHistogram(values, bins = 16) {
  const width = 900;
  const height = 240;
  const pad = { top: 16, right: 18, bottom: 36, left: 42 };
  const min = Math.min(...values);
  const max = Math.max(...values);
  const step = (max - min || 1) / bins;
  const counts = Array.from({ length: bins }, () => 0);
  for (const value of values) counts[Math.min(Math.floor((value - min) / step), bins - 1)] += 1;
  const maxCount = Math.max(...counts, 1);
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;
  const bars = counts.map((count, index) => {
    const barWidth = plotWidth / bins - 3;
    const barHeight = plotHeight * count / maxCount;
    const x = pad.left + index * plotWidth / bins + 1;
    const y = height - pad.bottom - barHeight;
    const from = min + index * step;
    const to = from + step;
    return `<rect x="${x}" y="${y}" width="${barWidth}" height="${barHeight}" rx="3" fill="#22d3ee" fill-opacity="0.78"><title>${fmt(from, 1)} to ${fmt(to, 1)}: ${count} days</title></rect>`;
  }).join("");
  const zeroX = Math.max(pad.left, Math.min(width - pad.right, pad.left + (0 - min) / (max - min || 1) * plotWidth));
  return `<svg class="chart histogram" viewBox="0 0 ${width} ${height}" role="img" aria-label="Held-out forecast residual distribution">
    <line class="grid-line" x1="${pad.left}" x2="${width - pad.right}" y1="${height - pad.bottom}" y2="${height - pad.bottom}"/>
    ${bars}<line class="zero-line" x1="${zeroX}" x2="${zeroX}" y1="${pad.top}" y2="${height - pad.bottom}"/>
    <g class="axis-labels"><text x="${pad.left}" y="${height - 8}">${fmt(min, 0)}</text>
      <text x="${width - pad.right}" y="${height - 8}" text-anchor="end">${fmt(max, 0)}</text>
      <text x="${zeroX + 6}" y="${pad.top + 10}">0 error</text></g></svg>`;
}

function renderLegend(targetId, chartId, series) {
  const host = byId(targetId);
  host.innerHTML = series.map((item, index) => `<button type="button" class="legend-toggle" data-series-index="${index}" aria-pressed="true" style="--legend-color:${item.color}"><i></i>${escapeHtml(item.label)}</button>`).join("");
  for (const button of host.querySelectorAll("[data-series-index]")) {
    button.addEventListener("click", () => {
      const index = Number(button.dataset.seriesIndex);
      const hidden = button.getAttribute("aria-pressed") === "true";
      button.setAttribute("aria-pressed", String(!hidden));
      const chart = byId(chartId);
      chart.querySelector(`.series-line-${index}`)?.classList.toggle("series-hidden", hidden);
      chart.querySelector(`.series-band-${index}`)?.classList.toggle("series-hidden", hidden);
    });
  }
}

function table(headers, rows, { maxRows = 200 } = {}) {
  const head = headers.map((header) => `<th scope="col">${header}</th>`).join("");
  const body = rows.slice(0, maxRows).map((row) =>
    `<tr>${row.map((cell) => `<td>${String(cell ?? "")}</td>`).join("")}</tr>`).join("");
  return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function renderForecast() {
  const horizon = number("horizon");
  const selectedLocation = byId("india-location").value;
  currentForecast = forecast(modelData, {
    horizon,
    fluIndex: number("flu"),
    localEvent: byId("event").checked,
    indiaLocation: selectedLocation,
  });
  updateIndiaSummary();
  setText("forecast-location-label", `Scenario: ${selectedLocation} · synthetic national demo history · not state-level observations`);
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
    tooltip: `Observed ${modelData.history.at(-1).date}: ${fmt(modelData.history.at(-1).emergency_admissions)} admissions`,
  }, ...currentForecast.map((row) => ({
    label: row.date.slice(5), y: row.predicted_admissions,
    tooltip: `Forecast ${row.date}: ${fmt(row.predicted_admissions, 1)} admissions · ${fmt(row.lower, 1)}–${fmt(row.upper, 1)} interval`,
  }))];
  const forecastSeries = [
    { label: "Observed history", color: "#9BE7FF", values: observed },
    {
      label: "Prediction · 90% band",
      color: "#2DD4BF",
      bandColor: "#2DD4BF",
      bandLabel: "Approximate 90% interval from held-out residuals",
      values: forecastPoints,
      band: [{
        lower: modelData.history.at(-1).emergency_admissions,
        upper: modelData.history.at(-1).emergency_admissions,
      }, ...currentForecast.map((row) => ({ lower: row.lower, upper: row.upper }))],
      offset: observed.length - 1,
      dash: true,
    },
  ];
  $("#forecast-chart").innerHTML = svgLineChart(forecastSeries);
  renderLegend("forecast-legend", "forecast-chart", forecastSeries);
  $("#forecast-table").innerHTML = table(
    ["Date", "Predicted admissions", "Lower band", "Upper band"],
    currentForecast.map((row) => [
      row.date, fmt(row.predicted_admissions, 1), fmt(row.lower, 1), fmt(row.upper, 1),
    ]),
  );
  renderCapacity();
  renderOptimizer();
}

function initializeIndiaLocations() {
  const selector = byId("india-location");
  selector.innerHTML = INDIA_LOCATIONS
    .map((location) => `<option value="${escapeHtml(location.name)}">${escapeHtml(location.name)}</option>`)
    .join("");
  selector.value = INDIA_LOCATIONS[0].name;
}

function renderIndiaOffsetChart() {
  const grouped = new Map();
  for (const location of INDIA_LOCATIONS) {
    if (location.region === "National demo") continue;
    const values = grouped.get(location.region) ?? [];
    values.push(location.temperatureOffset);
    grouped.set(location.region, values);
  }
  const rows = [...grouped].map(([region, values]) => ({
    region,
    offset: values.reduce((sum, value) => sum + value, 0) / values.length,
  }));
  const width = 900;
  const height = rows.length * 38 + 28;
  const left = 160;
  const center = 510;
  const scale = 45;
  const bars = rows.map((row, index) => {
    const y = 12 + index * 38;
    const x = row.offset < 0 ? center + row.offset * scale : center;
    const barWidth = Math.abs(row.offset * scale);
    const value = `${row.offset > 0 ? "+" : ""}${row.offset.toFixed(1)}°C`;
    return `<text x="8" y="${y + 18}">${escapeHtml(row.region)}</text>
      <rect x="${x}" y="${y + 4}" width="${barWidth}" height="16" rx="6" fill="${row.offset < 0 ? "#9be7ff" : "#f5b04c"}"><title>${escapeHtml(row.region)} illustrative input offset: ${value}</title></rect>
      <text x="${row.offset < 0 ? Math.max(left, x - 48) : x + barWidth + 8}" y="${y + 18}">${value}</text>`;
  }).join("");
  const grid = `<line class="offset-zero" x1="${center}" x2="${center}" y1="8" y2="${height - 8}"/>`;
  $("#india-offset-chart").innerHTML = `<svg class="chart bars india-offset-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Illustrative regional model temperature input adjustments">${grid}${bars}</svg>`;
}

function updateIndiaSummary() {
  const location = indiaLocation(byId("india-location").value);
  const futureMonth = currentForecast[0]?.date.slice(5, 7) ?? "01";
  const monthNumber = Number(futureMonth);
  const monthRows = modelData.history.filter((row) => row.month === monthNumber);
  const sample = monthRows.length ? monthRows : modelData.history;
  const meanTemperature = sample.reduce((sum, row) => sum + row.temperature_c, 0) / sample.length;
  const adjusted = meanTemperature + location.temperatureOffset;
  setText("india-selected-name", location.name);
  setText("india-selected-detail", `${location.region} · synthetic model input: ${adjusted.toFixed(1)}°C (+${location.temperatureOffset.toFixed(1)}°C adjustment)`);
  setText("india-scenario-hint", `${location.region} scenario · illustrative modifier only, not a local measurement.`);
  const selector = byId("india-location");
  for (const option of selector.options) {
    option.textContent = option.value === "All India demo"
      ? "All India demo (no location adjustment)"
      : `${option.value} · ${indiaLocation(option.value).region}`;
  }
  document.querySelectorAll("[data-india-location]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.indiaLocation === location.name));
  });
}

function renderIndiaExplorer() {
  const locationsByRegion = new Map();
  for (const location of INDIA_LOCATIONS) {
    if (location.region === "National demo") continue;
    const group = locationsByRegion.get(location.region) ?? [];
    group.push(location);
    locationsByRegion.set(location.region, group);
  }
  $("#india-location-groups").innerHTML = [...locationsByRegion]
    .map(([region, locations]) => `<section class="india-region reveal tilt-card"><h4>${escapeHtml(region)} <span>${locations.length} ${locations.length === 1 ? "area" : "areas"}</span></h4>
      <div class="location-chips">${locations.map((location) => `<button type="button" class="location-chip" data-india-location="${escapeHtml(location.name)}" aria-pressed="false" title="Select illustrative ${escapeHtml(location.name)} scenario">
        <span>${escapeHtml(location.name)}</span><small>${location.temperatureOffset > 0 ? "+" : ""}${location.temperatureOffset.toFixed(1)}°C scenario input</small></button>`).join("")}</div></section>`)
    .join("");
  document.querySelectorAll("[data-india-location]").forEach((button) => {
    button.addEventListener("click", () => selectIndiaLocation(button.dataset.indiaLocation));
  });
  renderIndiaOffsetChart();
  updateIndiaSummary();
  observeReveals(byId("panel-india"));
}

function selectIndiaLocation(name) {
  byId("india-location").value = name;
  updateControlOutput(byId("india-location"));
  if (modelData) renderForecast();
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
  $("#capacity-chart").innerHTML = svgLineChart([{
    label: "Projected free beds",
    color: "#22D3EE",
    values: currentCapacity.map((row) => ({
      label: row.date.slice(5),
      y: row.projected_free_beds,
      color: row.status === "SHORTAGE" ? "#ff6b76" : row.status === "TIGHT" ? "#f5b04c" : "#2dd4bf",
      tooltip: `${row.date}: ${fmt(row.projected_free_beds, 1)} free beds · ${row.status}`,
    })),
  }], { zeroLine: true });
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
    byId("triage-gauge").style.setProperty("--gauge-angle", "0deg");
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
  const bandColors = { Low: "#2dd4bf", Medium: "#22d3ee", High: "#f5b04c", Critical: "#ff6b76" };
  const gauge = byId("triage-gauge");
  gauge.style.setProperty("--gauge-angle", `${result.score / 20 * 360}deg`);
  gauge.style.setProperty("--gauge-color", bandColors[result.band]);
  gauge.setAttribute("aria-label", `Illustrative score ${result.score} out of 20, ${result.band}`);
  $("#triage-parts").innerHTML = svgContributions(result.contributions);
}

function renderOptimizer() {
  const expectedInpatient = currentForecast.reduce((sum, row) => sum + row.predicted_admissions, 0)
    / currentForecast.length * number("admit");
  const allocation = allocateStaff(number("pool"), expectedInpatient);
  $("#allocation-chart").innerHTML = svgAllocation(allocation);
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
  const performanceSeries = [
    { label: "Observed", color: "#9BE7FF", values: rows.map((row) => ({ label: row.date.slice(5), y: row.actual, tooltip: `${row.date}: observed ${fmt(row.actual, 1)}` })) },
    { label: "Predicted", color: "#2DD4BF", dash: true, values: rows.map((row) => ({ label: row.date.slice(5), y: row.predicted, tooltip: `${row.date}: predicted ${fmt(row.predicted, 1)}` })) },
  ];
  $("#performance-chart").innerHTML = svgLineChart(performanceSeries);
  renderLegend("performance-legend", "performance-chart", performanceSeries);
  setText("r2", fmt(modelData.metrics.r2, 3));
  setText("mae", fmt(modelData.metrics.mae, 2));
  setText("rmse", fmt(modelData.metrics.rmse, 2));
  setText("test-days", `${modelData.metrics.test_days} chronologically held-out days`);
  $("#importance-chart").innerHTML = svgBars(
    [...modelData.feature_importance].sort((a, b) => a.importance - b.importance),
    "feature", "importance",
  );
  $("#residual-chart").innerHTML = svgHistogram(rows.map((row) => row.actual - row.predicted));
}

function renderDataset() {
  const rows = modelData.history.slice(-200);
  const meanAdmissions = modelData.history.reduce((sum, row) => sum + row.emergency_admissions, 0) / modelData.history.length;
  const peakAdmissions = Math.max(...modelData.history.map((row) => row.emergency_admissions));
  const eventDays = modelData.history.filter((row) => row.local_event).length;
  $("#dataset-metrics").innerHTML = [
    ["History", `${modelData.history.length} days`],
    ["Average admissions", `${fmt(meanAdmissions, 1)} / day`],
    ["Peak admissions", `${fmt(peakAdmissions)} / day`],
    ["Event days", `${eventDays}`],
  ].map(([label, value]) => `<article class="metric-card reveal tilt-card"><span>${label}</span><strong>${value}</strong></article>`).join("");
  const admissions = modelData.history.slice(-90).map((row) => ({
    label: row.date.slice(5), y: row.emergency_admissions,
    tooltip: `${row.date}: ${fmt(row.emergency_admissions)} synthetic admissions`,
  }));
  $("#dataset-chart").innerHTML = svgLineChart([{ label: "Daily admissions · last 90 days", color: "#9BE7FF", values: admissions }], { height: 220 });
  $("#dataset-legend").innerHTML = `<span class="legend-static"><i style="--legend-color:#9BE7FF"></i> Daily synthetic admissions · last 90 days</span>`;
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
  renderIndiaExplorer();
  observeReveals(document);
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

let revealObserver;
function observeReveals(root) {
  const elements = root.querySelectorAll(".reveal:not(.is-visible)");
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) {
    elements.forEach((element) => element.classList.add("is-visible"));
    return;
  }
  if (!revealObserver) {
    revealObserver = new IntersectionObserver((entries, observer) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      }
    }, { threshold: 0.12, rootMargin: "0px 0px -24px 0px" });
  }
  elements.forEach((element) => revealObserver.observe(element));
}

let previousScrollY = 0;
let scrollFrame = 0;
function updateScrollDetails() {
  if (scrollFrame) return;
  scrollFrame = window.requestAnimationFrame(() => {
    scrollFrame = 0;
    const scrollY = window.scrollY;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const progress = Math.min(100, scrollY / maxScroll * 100);
    byId("scroll-progress-fill").style.width = `${progress}%`;
    const progressBar = document.querySelector(".scroll-progress");
    progressBar.setAttribute("aria-valuenow", String(Math.round(progress)));
    byId("scroll-top").classList.toggle("is-visible", scrollY > 420);
    const companion = byId("scroll-companion");
    companion.classList.toggle("is-visible", scrollY > 260);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const direction = scrollY >= previousScrollY ? 1 : -1;
      const sway = scrollY === previousScrollY ? 0 : direction * 7;
      companion.style.setProperty("--scroll-sway", `${sway}deg`);
      companion.style.setProperty("--scroll-lift", `${Math.min(scrollY * 0.035, 18)}px`);
    }
    previousScrollY = scrollY;
  });
}

let pointerFrame = 0;
let pendingPointerEvent;
let activeTiltCard;
function clearTilt(card) {
  if (!card) return;
  card.style.setProperty("--tilt-x", "0deg");
  card.style.setProperty("--tilt-y", "0deg");
  card.style.setProperty("--tilt-lift", "0px");
  card.style.setProperty("--spot-x", "50%");
  card.style.setProperty("--spot-y", "50%");
}

function resetBotGaze() {
  const hero = document.querySelector(".hero-art");
  if (!hero) return;
  hero.style.setProperty("--art-yaw", "0deg");
  hero.style.setProperty("--art-pitch", "0deg");
}

function handlePointerMove(event) {
  if (
    !window.matchMedia("(hover: hover) and (pointer: fine)").matches
    || window.matchMedia("(prefers-reduced-motion: reduce)").matches
    || event.pointerType === "touch"
  ) return;
  pendingPointerEvent = event;
  if (pointerFrame) return;
  pointerFrame = window.requestAnimationFrame(() => {
    pointerFrame = 0;
    const pointer = pendingPointerEvent;
    const root = document.documentElement;
    root.style.setProperty("--cursor-x", `${pointer.clientX}px`);
    root.style.setProperty("--cursor-y", `${pointer.clientY}px`);
    root.classList.add("has-fine-pointer");

    const target = pointer.target instanceof Element ? pointer.target : null;
    const card = target?.closest(".tilt-card") ?? null;
    if (activeTiltCard !== card) {
      clearTilt(activeTiltCard);
      activeTiltCard = card;
    }
    if (card) {
      const bounds = card.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (pointer.clientX - bounds.left) / bounds.width));
      const y = Math.max(0, Math.min(1, (pointer.clientY - bounds.top) / bounds.height));
      card.style.setProperty("--tilt-x", `${(x - 0.5) * 7}deg`);
      card.style.setProperty("--tilt-y", `${(0.5 - y) * 5}deg`);
      card.style.setProperty("--tilt-lift", "-2px");
      card.style.setProperty("--spot-x", `${x * 100}%`);
      card.style.setProperty("--spot-y", `${y * 100}%`);
    }

    const hero = target?.closest(".hero-art");
    if (hero) {
      const bounds = hero.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (pointer.clientX - bounds.left) / bounds.width));
      const y = Math.max(0, Math.min(1, (pointer.clientY - bounds.top) / bounds.height));
      hero.style.setProperty("--art-yaw", `${(x - 0.5) * 8}deg`);
      hero.style.setProperty("--art-pitch", `${(0.5 - y) * 5}deg`);
    } else {
      resetBotGaze();
    }
  });
}

function resetPointerEffects() {
  clearTilt(activeTiltCard);
  activeTiltCard = null;
  document.documentElement.classList.remove("has-fine-pointer");
  resetBotGaze();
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
    initializeIndiaLocations();
    renderAll();
    document.body.classList.add("ready");
  } catch (error) {
    showError(`${error.message} The dashboard data is generated by the GitHub Pages workflow.`);
  }
}

const forecastControlIds = new Set(["horizon", "flu", "event", "beds", "admit", "discharge", "pool"]);
for (const control of document.querySelectorAll("input, select")) {
  control.addEventListener("input", () => {
    if (control.id === "india-location" || control.id === "site-search") return;
    updateControlOutput(control);
    if (modelData) {
      if (forecastControlIds.has(control.id)) renderForecast();
      else renderTriage();
    }
  });
}
const menuToggle = byId("menu-toggle");
const siteNav = byId("site-nav");
menuToggle.addEventListener("click", () => {
  const expanded = menuToggle.getAttribute("aria-expanded") === "true";
  menuToggle.setAttribute("aria-expanded", String(!expanded));
  siteNav.classList.toggle("is-open", !expanded);
});
siteNav.querySelectorAll('a[href^="#"]').forEach((link) => {
  link.addEventListener("click", () => {
    menuToggle.setAttribute("aria-expanded", "false");
    siteNav.classList.remove("is-open");
  });
});
byId("site-search").addEventListener("input", (event) => {
  const query = event.target.value.trim().toLocaleLowerCase();
  const cards = [...document.querySelectorAll("[data-searchable]")];
  let visible = 0;
  for (const card of cards) {
    const text = `${card.dataset.searchable} ${card.textContent}`.toLocaleLowerCase();
    const matches = !query || text.includes(query);
    card.classList.toggle("is-filtered", !matches);
    if (matches) visible += 1;
  }
  const status = byId("site-search-status");
  status.hidden = !query;
  status.textContent = query
    ? `${visible} matching ${visible === 1 ? "result" : "results"} in services and specialties.`
    : "";
});
byId("india-location").addEventListener("change", () => {
  if (modelData) renderForecast();
});

for (const button of document.querySelectorAll("[data-tab]")) {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-tab]").forEach((tab) => {
      tab.setAttribute("aria-selected", "false");
      tab.tabIndex = -1;
    });
    document.querySelectorAll("[data-panel]").forEach((panel) => panel.hidden = true);
    button.setAttribute("aria-selected", "true");
    button.tabIndex = 0;
    const panel = byId(`panel-${button.dataset.tab}`);
    panel.hidden = false;
    observeReveals(panel);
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

byId("scroll-top").addEventListener("click", () => {
  window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
});
window.addEventListener("scroll", updateScrollDetails, { passive: true });
window.addEventListener("resize", updateScrollDetails);
document.addEventListener("pointermove", handlePointerMove, { passive: true });
window.addEventListener("blur", resetPointerEffects);
document.addEventListener("pointerleave", resetPointerEffects);
document.querySelector(".scroll-progress").setAttribute("aria-valuenow", "0");

start();
updateScrollDetails();
