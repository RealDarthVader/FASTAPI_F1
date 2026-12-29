"""Train on 2023 only and evaluate separately on the following season."""
import json

import numpy as np
import xgboost as xgb

from app.degradation import COMPOUNDS, FEATURES, MODEL, WEATHER_MODEL, windows
from app.weather import FEATURES as WEATHER, conditions
from download_training import cached, races


def dataset(year, weather=False):
    groups = []
    samples = []
    keys = []
    for race in races(year):
        key = race["session_key"]
        stints, laps = (cached(name, session_key=key) for name in ("stints", "laps"))
        readings = conditions(laps, cached("weather", session_key=key)) if weather else {}
        rows = []
        for point, values, target in windows(stints, laps):
            if target is None:
                continue
            if weather:
                if point not in readings:
                    continue
                values += [readings[point][f] for f in WEATHER]
            rows.append((values, target))
        if rows:
            keys.append(key)
            groups.extend([key] * len(rows))
            samples.extend(rows)
    values, targets = zip(*samples)
    return np.asarray(values, dtype=np.float32), np.asarray(targets), keys, np.asarray(groups)


def score(target, predictions):
    return dict(windows=len(target),
                mae_seconds=round(float(np.mean(abs(target - predictions))), 4),
                unchanged_mae_seconds=round(float(np.mean(abs(target))), 4))


def fit(weather=False):
    path = WEATHER_MODEL if weather else MODEL
    features = FEATURES + WEATHER if weather else FEATURES
    train, labels, train_keys, groups = dataset(2023, weather)
    test, actual, test_keys, _ = dataset(2024, weather)
    assert set(train_keys).isdisjoint(test_keys)
    params = dict(objective="reg:absoluteerror", max_depth=4, eta=0.08,
                  min_child_weight=20, seed=42, nthread=2, tree_method="hist")
    if weather:
        # Keep overlapping lap windows and all drivers from each race together.
        scores = []
        for depth in (2, 3, 4):
            candidate = dict(params, max_depth=depth, colsample_bynode=0.6)
            errors = []
            for fold in range(4):
                valid = np.isin(groups, train_keys[fold::4])
                matrix = xgb.DMatrix(train[~valid], label=labels[~valid])
                trial = xgb.train(candidate, matrix, num_boost_round=90)
                errors.extend(abs(labels[valid] - trial.inplace_predict(train[valid])))
            scores.append((float(np.mean(errors)), depth))
        params.update(max_depth=min(scores)[1], colsample_bynode=0.6)
    model = xgb.train(params, xgb.DMatrix(train, label=labels, feature_names=features),
                      num_boost_round=90)
    predicted = model.inplace_predict(test)
    metrics = dict(xgboost=xgb.__version__, train_2023=train_keys, test_2024=test_keys,
                   training_windows=len(labels), overall={}, compounds={})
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
    if weather:
        metrics["depth_cv_mae_2023"] = {depth: round(error, 5) for error, depth in scores}
        metrics["selected_depth"] = params["max_depth"]
        baseline = xgb.Booster()
        baseline.load_model(MODEL)
        previous = baseline.inplace_predict(test[:, :len(FEATURES)].copy())

        def compare(group):
            result = score(actual[group], predicted[group])
            result["phase2_mae_seconds"] = score(actual[group], previous[group])["mae_seconds"]
            return result

        metrics["overall"] = compare(mask)
        for name in supported:
            group = mask & (test[:, FEATURES.index(name)] == 1)
            if group.any():
                metrics["compounds"][name].update(compare(group))
        for rain, label in [(1, "rain"), (0, "no_rain")]:
            group = mask & (test[:, features.index("rainfall")] == rain)
            if group.any():
                metrics[label] = compare(group)
        metrics["weather_splits"] = {f: int(model.get_score().get(f, 0)) for f in WEATHER}
    print(path.name, metrics["overall"])
    model.save_model(path)
    path.with_suffix(".json").write_text(json.dumps(metrics, indent=2) + "\n")


if __name__ == "__main__":
    fit()
    fit(weather=True)
