#!/usr/bin/env python3
"""Export the default synthetic model and data for the static Pages dashboard."""
from __future__ import annotations

import argparse
import json
import sys
import tempfile
import zipfile
from pathlib import Path, PurePosixPath

import numpy as np

SOURCE_MODULES = {
    "__init__.py",
    "capacity.py",
    "config.py",
    "data.py",
    "features.py",
    "model.py",
    "optimizer.py",
    "pipeline.py",
    "triage.py",
}


def export(source_archive: Path, output: Path) -> None:
    with tempfile.TemporaryDirectory(prefix="lifeline-pages-") as temporary:
        extracted = Path(temporary)
        with zipfile.ZipFile(source_archive) as archive:
            source_root = extracted / "lifeline" / "src" / "lifeline"
            source_root.mkdir(parents=True)
            for member in archive.infolist():
                parts = PurePosixPath(member.filename).parts
                if (
                    len(parts) == 4
                    and parts[:3] == ("lifeline", "src", "lifeline")
                    and parts[3] in SOURCE_MODULES
                ):
                    (source_root / parts[3]).write_bytes(archive.read(member))

        import_root = source_root.parent
        sys.path.insert(0, str(import_root))
        try:
            from lifeline.config import DataConfig, ModelConfig
            from lifeline.pipeline import run_pipeline

            raw, forecaster, metrics = run_pipeline(
                DataConfig(n_days=730, seed=42, total_beds=180),
                ModelConfig(n_estimators=300, max_depth=10),
            )
        finally:
            sys.path.remove(str(import_root))

    forest = []
    for estimator in forecaster.model.estimators_:
        tree = estimator.tree_
        forest.append({
            "left": tree.children_left.tolist(),
            "right": tree.children_right.tolist(),
            "feature": tree.feature.tolist(),
            "threshold": tree.threshold.tolist(),
            "value": tree.value[:, 0, 0].tolist(),
        })

    test_frame = forecaster.test_frame
    residuals = (test_frame["emergency_admissions"] - test_frame["predicted"]).to_numpy()
    reference_forecast = forecaster.forecast(14, overrides={"flu_index": 0.5, "local_event": 0})
    payload = {
        "features": [
            str(feature) for feature in forecaster.model.feature_names_in_
        ],
        "history": [
            {
                "date": row.date.strftime("%Y-%m-%d"),
                "day_of_week": int(row.day_of_week),
                "month": int(row.month),
                "is_weekend": int(row.is_weekend),
                "temperature_c": float(row.temperature_c),
                "flu_index": float(row.flu_index),
                "local_event": int(row.local_event),
                "staff_on_duty": int(row.staff_on_duty),
                "beds_total": int(row.beds_total),
                "beds_occupied": int(row.beds_occupied),
                "beds_available": int(row.beds_available),
                "emergency_admissions": int(row.emergency_admissions),
            }
            for row in raw.itertuples(index=False)
        ],
        "test": [
            {
                "date": row.date.strftime("%Y-%m-%d"),
                "actual": float(row.emergency_admissions),
                "predicted": float(row.predicted),
            }
            for row in test_frame.itertuples(index=False)
        ],
        "residual_band": [
            float(value)
            for value in np.percentile(residuals, [5, 95])
        ],
        "metrics": {
            "r2": metrics.r2,
            "mae": metrics.mae,
            "rmse": metrics.rmse,
            "test_days": metrics.n_test,
        },
        "feature_importance": [
            {"feature": feature, "importance": float(importance)}
            for feature, importance in zip(
                forecaster.model.feature_names_in_,
                forecaster.model.feature_importances_,
            )
        ],
        "reference_forecast": [
            {
                "date": row.date.strftime("%Y-%m-%d"),
                "predicted_admissions": float(row.predicted_admissions),
                "lower": float(row.lower),
                "upper": float(row.upper),
            }
            for row in reference_forecast.itertuples(index=False)
        ],
        "forest": forest,
        "model": {"trees": len(forest), "max_depth": 10, "history_days": len(raw)},
    }

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-archive", type=Path, default=Path("lifeline.zip"))
    parser.add_argument("--output", type=Path, default=Path("site/data.json"))
    args = parser.parse_args()
    export(args.source_archive.resolve(), args.output.resolve())


if __name__ == "__main__":
    main()
