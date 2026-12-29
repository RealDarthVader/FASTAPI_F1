"""Train on 2023 only and evaluate separately on the following season."""
import json

import numpy as np
import xgboost as xgb

from app.degradation import COMPOUNDS, FEATURES, MODEL, windows
from download_training import cached, races


def dataset(year):
    samples = []
    keys = []
    for race in races(year):
        key = race["session_key"]
        stints, laps = (cached(name, session_key=key) for name in ("stints", "laps"))
        rows = [(values, target) for _, values, target in windows(stints, laps)
                if target is not None]
        if rows:
            keys.append(key)
            samples.extend(rows)
    values, targets = zip(*samples)
    return np.asarray(values, dtype=np.float32), np.asarray(targets), keys


def score(target, predictions):
    return dict(windows=len(target),
                mae_seconds=round(float(np.mean(abs(target - predictions))), 4),
                unchanged_mae_seconds=round(float(np.mean(abs(target))), 4))


if __name__ == "__main__":
    train, labels, train_keys = dataset(2023)
    test, actual, test_keys = dataset(2024)
    assert set(train_keys).isdisjoint(test_keys)
    params = dict(objective="reg:absoluteerror", max_depth=4, eta=0.08,
                  min_child_weight=20, seed=42, nthread=2, tree_method="hist")
    model = xgb.train(params, xgb.DMatrix(train, label=labels, feature_names=FEATURES),
                      num_boost_round=90)
    predicted = model.inplace_predict(test)
    metrics = dict(xgboost=xgb.__version__, train_2023=train_keys, test_2024=test_keys,
                   training_windows=len(labels), overall=score(actual, predicted), compounds={})
    for name in COMPOUNDS:
        mask = test[:, FEATURES.index(name)] == 1
        count = int(train[:, FEATURES.index(name)].sum())
        metrics["compounds"][name] = dict(training_windows=count)
        if mask.any() and count >= 100:
            metrics["compounds"][name].update(score(actual[mask], predicted[mask]))
    supported = [c for c in COMPOUNDS if metrics["compounds"][c]["training_windows"] >= 100]
    model.set_attr(supported=",".join(supported))
    mask = test[:, [FEATURES.index(c) for c in supported]].any(axis=1)
    metrics["overall"] = score(actual[mask], predicted[mask])
    print(json.dumps(metrics, indent=2))
    model.save_model(MODEL)
    MODEL.with_suffix(".json").write_text(json.dumps(metrics, indent=2) + "\n")
