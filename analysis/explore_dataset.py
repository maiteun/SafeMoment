"""KakaoBank 공개 터치 데이터 EDA → metrics.json

research/data-feasibility.md 의 수치를 재현하고, 웹 화면(/lab/)이 읽을 집계 결과를 만든다.

사용법:
    python analysis/explore_dataset.py                  # analysis/data/data.csv 사용 (없으면 내려받음)
    python analysis/explore_dataset.py path/to/data.csv

작업 가정 (research/data-feasibility.md §2, §3):
    - T{n} 은 첫 터치부터 (n+1)번째 터치까지의 누적 시간(ms). 간격은 차분으로 구한다.
    - 같은 A_new 의 행은 같은 사람의 반복 입력. 행 순서가 시간 순서인지는 확인되지 않았다.
"""

import hashlib
import json
import sys
import urllib.request
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
DATASET_COMMIT = "f78185bf6eec3eb07ea951de6bb74acf10f31f16"
DATASET_URL = (
    "https://raw.githubusercontent.com/kakaobank/"
    f"Kakaobank-Touch-Data-for-Implicit-Authentication/{DATASET_COMMIT}/data.csv"
)
DATASET_SHA256 = "0af0e925b3236c0c1fe28510294329ca44d6017a3cc63ad046b73ed40de275ef"
DEFAULT_CSV = ROOT / "data" / "data.csv"
OUTPUT = ROOT / "outputs" / "metrics.json"
WEB_OUTPUT = ROOT.parent / "lab" / "data" / "metrics.json"

# 변동성 지표에서 제외할 입력 시도 기준 (SafeMoment 자체 기준, 공식 기준 아님)
MIN_INTERVAL_MS = 50
MAX_INTERVAL_MS = 5000

# 좌표 격자 경계: 터치 분포의 빈 구간에서 정함 (data-feasibility.md §4)
X_EDGES = [0.33, 0.67]
Y_EDGES = [0.27, 0.50, 0.72]

N_SAMPLE_IDS = 12
MIN_ATTEMPTS_FOR_SAMPLE = 10

T_COLS = [f"T{i}" for i in range(1, 6)]
X_COLS = [f"X{i}" for i in range(1, 7)]
Y_COLS = [f"Y{i}" for i in range(1, 7)]


def load_csv(path):
    if path == DEFAULT_CSV and not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        print(f"downloading {DATASET_URL}")
        urllib.request.urlretrieve(DATASET_URL, path)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest != DATASET_SHA256:
        print(f"warning: sha256 {digest} != pinned {DATASET_SHA256}", file=sys.stderr)
    return pd.read_csv(path), digest


def r(x, nd=3):
    return round(float(x), nd)


def quantiles(s, qs=(0.05, 0.25, 0.5, 0.75, 0.95)):
    return {f"p{int(q * 100)}": r(np.quantile(s, q), 1) for q in qs}


def histogram(values, edges):
    counts, _ = np.histogram(np.clip(values, edges[0], edges[-1]), bins=edges)
    return {"edges": [r(e, 3) for e in edges], "counts": counts.tolist()}


def icc1(values, groups):
    """일원분산분석 기반 ICC(1). 그룹 크기가 다를 때 k0 보정."""
    df = pd.DataFrame({"v": values, "g": groups})
    g = df.groupby("g")["v"]
    n_i, means = g.size(), g.mean()
    n, k = len(df), len(n_i)
    grand = df["v"].mean()
    ssb = (n_i * (means - grand) ** 2).sum()
    ssw = ((df["v"] - df["g"].map(means)) ** 2).sum()
    msb, msw = ssb / (k - 1), ssw / (n - k)
    k0 = (n - (n_i ** 2).sum() / n) / (k - 1)
    return r((msb - msw) / (msb + (k0 - 1) * msw))


def within_between(values, groups):
    df = pd.DataFrame({"v": values, "g": groups})
    g = df.groupby("g")["v"]
    return {
        "within_id_sd_median": r(g.std().median()),
        "between_id_sd_of_means": r(g.mean().std()),
        "icc1": icc1(values, groups),
    }


def schema_checks(df):
    T = df[T_COLS].to_numpy()
    rows_per_id = df["A_new"].value_counts()
    bcd_varying = df.groupby("A_new")[["B", "C", "D"]].nunique()
    return {
        "rows": len(df),
        "columns": list(df.columns),
        "null_cells": int(df.isna().sum().sum()),
        "duplicate_rows": int(df.duplicated().sum()),
        "t_strictly_increasing_rows": int((np.diff(T, axis=1) > 0).all(axis=1).sum()),
        "unique_ids": int(rows_per_id.size),
        "rows_per_id": {
            "min": int(rows_per_id.min()),
            "median": r(rows_per_id.median(), 1),
            "max": int(rows_per_id.max()),
            "distribution": {str(k): int(v) for k, v in rows_per_id.value_counts().sort_index().items()},
        },
        "ids_with_varying": {c: int((bcd_varying[c] > 1).sum()) for c in ["B", "C", "D"]},
        "value_counts": {
            c: {str(k): int(v) for k, v in df[c].value_counts().sort_index().items()} for c in ["B", "C", "D"]
        },
        "ranges": {
            c: {"min": r(df[c].min(), 4), "max": r(df[c].max(), 4)} for c in T_COLS + X_COLS + Y_COLS
        },
    }


def timing(df, intervals, keep):
    total = df["T5"].to_numpy()
    edges = list(range(0, 2001, 50))
    by_pos = {
        f"I{i + 1}": {"quantiles": quantiles(intervals[keep, i]), "hist": histogram(intervals[keep, i], edges)}
        for i in range(5)
    }
    total_edges = list(range(0, 6001, 200))
    by_b = {
        str(b): {"attempts": int((keep & (df["B"] == b)).sum()), "quantiles": quantiles(total[keep & (df["B"] == b)])}
        for b in sorted(df["B"].unique())
    }
    return {
        "cumulative_column_medians": {c: r(df[c].median(), 1) for c in T_COLS},
        "interval_medians_all_rows": {f"I{i + 1}": r(np.median(intervals[:, i]), 1) for i in range(5)},
        "interval_extremes_all_rows": {
            "intervals": int(intervals.size),
            "min_ms": int(intervals.min()),
            f"below_{MIN_INTERVAL_MS}ms": int((intervals < MIN_INTERVAL_MS).sum()),
            f"above_{MAX_INTERVAL_MS}ms": int((intervals > MAX_INTERVAL_MS).sum()),
        },
        "interval_by_position": by_pos,
        "total_time": {"quantiles": quantiles(total[keep]), "hist": histogram(total[keep], total_edges)},
        "total_time_by_B": by_b,
    }


def variability(df, intervals, keep):
    sub = df[keep]
    groups = sub["A_new"].to_numpy()
    total = sub["T5"].to_numpy()
    cv = sub.groupby("A_new")["T5"].agg(lambda s: s.std() / s.mean())
    # 리듬 모양: 간격을 전체 시간으로 나눈 비율 (속도 차이를 빼고 비교)
    shares = intervals[keep] / total[:, None]
    all_rows_cv = df.groupby("A_new")["T5"].agg(lambda s: s.std() / s.mean())
    return {
        "ids": int(sub["A_new"].nunique()),
        "attempts": int(len(sub)),
        "log_total_time": within_between(np.log(total), groups),
        "total_time_cv_per_id": {
            "quantiles": {k: r(v) for k, v in cv.quantile([0.25, 0.5, 0.75]).rename(lambda q: f"p{int(q * 100)}").items()},
            "hist": histogram(cv.to_numpy(), [round(x * 0.05, 2) for x in range(0, 21)]),
        },
        "interval_share": {f"I{i + 1}": within_between(shares[:, i], groups) for i in range(5)},
        "sensitivity_all_rows": {
            "log_total_time_icc1": icc1(np.log(df["T5"].to_numpy()), df["A_new"].to_numpy()),
            "total_time_cv_median": r(all_rows_cv.median()),
        },
    }


def keypad(df):
    X = df[X_COLS].to_numpy()
    Y = df[Y_COLS].to_numpy()
    xb, yb = np.digitize(X, X_EDGES), np.digitize(Y, Y_EDGES)
    cells = pd.crosstab(yb.ravel(), xb.ravel()).reindex(index=range(4), columns=range(3), fill_value=0)
    total = cells.to_numpy().sum()

    # 키 중심 추정: B 그룹별·칸별 중앙값 (작업 가정). B에 따라 키패드 모양이 달라 그룹을 섞지 않는다.
    # 거의 비어 있는 칸은 키로 보지 않는다.
    b = np.repeat(df["B"].to_numpy()[:, None], 6, axis=1)
    centers = {}
    for g in sorted(df["B"].unique()):
        for row in range(4):
            for col in range(3):
                m = (b == g) & (yb == row) & (xb == col)
                if m.sum() > 0.01 * (b == g).sum():
                    centers[(int(g), row, col)] = (np.median(X[m]), np.median(Y[m]))
    cx = np.full(X.shape, np.nan)
    cy = np.full(Y.shape, np.nan)
    for (g, row, col), (mx, my) in centers.items():
        m = (b == g) & (yb == row) & (xb == col)
        cx[m], cy[m] = mx, my
    on_key = ~np.isnan(cx)
    ids = np.repeat(df["A_new"].to_numpy()[:, None], 6, axis=1)
    dx, dy = (X - cx)[on_key], (Y - cy)[on_key]
    column_spread = {
        str(g): {
            f"col{col}": r(np.std((X - cx)[on_key & (b == g) & (xb == col)]))
            for col in range(3)
        }
        for g in sorted(df["B"].unique())
    }

    dens, xe, ye = np.histogram2d(X.ravel(), Y.ravel(), bins=40, range=[[0, 1], [0, 1]])
    return {
        "touches": int(X.size),
        "x_edges": X_EDGES,
        "y_edges": Y_EDGES,
        "cell_counts": cells.to_numpy().tolist(),
        "cell_share_pct": (cells.to_numpy() / total * 100).round(1).tolist(),
        "key_centers": [
            {"B": k[0], "row": k[1], "col": k[2], "x": r(v[0]), "y": r(v[1])} for k, v in sorted(centers.items())
        ],
        "x_offset_sd_by_column": column_spread,
        "touches_off_key": int((~on_key).sum()),
        "density_40x40": {"x_edges": [r(e) for e in xe], "y_edges": [r(e) for e in ye], "counts": dens.astype(int).tolist()},
        "raw_position_first_touch": {
            "X1": within_between(df["X1"].to_numpy(), df["A_new"].to_numpy()),
            "Y1": within_between(df["Y1"].to_numpy(), df["A_new"].to_numpy()),
        },
        "offset_from_key_center": {
            "dx": within_between(dx, ids[on_key]),
            "dy": within_between(dy, ids[on_key]),
        },
    }


def reach(df, intervals, keep):
    """앞 키와의 격자 거리(칸)에 따른 터치 간격. 첫 간격(키 찾기 포함)은 제외."""
    X = df[X_COLS].to_numpy()
    Y = df[Y_COLS].to_numpy()
    xb, yb = np.digitize(X, X_EDGES), np.digitize(Y, Y_EDGES)
    rows = []
    for i in range(1, 5):
        d = np.hypot(yb[:, i + 1] - yb[:, i], xb[:, i + 1] - xb[:, i])
        rows.append(pd.DataFrame({"id": df["A_new"].to_numpy(), "d": d.round(2), "iv": intervals[:, i], "keep": keep}))
    t = pd.concat(rows)
    t = t[t["keep"]]
    by_d = t.groupby("d")["iv"].agg(["count", "median"])
    by_d = by_d[by_d["count"] >= 100]
    t["cls"] = np.where(t["d"] == 0, "same", np.where(t["d"] >= 2, "far", "near"))
    per_id = t.groupby(["id", "cls"])["iv"].median().unstack().dropna()
    return {
        "note": "격자 거리는 칸 단위(가로·세로 1칸=1). 2~5번째 간격만 사용",
        "interval_by_distance": [
            {"cells": r(d, 2), "transitions": int(c), "median_ms": r(m, 1)} for d, (c, m) in by_d.iterrows()
        ],
        "within_id": {
            "ids": int(len(per_id)),
            "far_minus_near_median_ms": r((per_id["far"] - per_id["near"]).median(), 1),
            "share_far_slower": r((per_id["far"] > per_id["near"]).mean()),
        },
    }


def sample_ids(df, keep):
    """차트 ⑤용 예시 ID. 해시를 정렬해 일정 간격으로 고르고, 원래 해시 대신 순번 라벨을 쓴다."""
    sub = df[keep]
    counts = sub["A_new"].value_counts()
    eligible = sorted(counts[counts >= MIN_ATTEMPTS_FOR_SAMPLE].index)
    step = len(eligible) / N_SAMPLE_IDS
    picked = [eligible[int(i * step)] for i in range(N_SAMPLE_IDS)]
    out = []
    for i, h in enumerate(picked, 1):
        t = sub.loc[sub["A_new"] == h, "T5"].astype(int).tolist()
        out.append({"label": f"ID-{i:02d}", "attempts": len(t), "total_time_ms": t, "median_ms": r(np.median(t), 1)})
    return {
        "selection": f"필터 통과 시도가 {MIN_ATTEMPTS_FOR_SAMPLE}회 이상인 {len(eligible)}개 ID를 해시 순 정렬 후 균등 간격으로 {N_SAMPLE_IDS}개 선택",
        "row_order_note": "CSV 행 순서가 시간 순서인지 확인되지 않았으므로 시도 순번을 시간 흐름으로 해석하지 않는다",
        "ids": out,
    }


def main():
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_CSV
    df, digest = load_csv(path)

    T = df[T_COLS].to_numpy()
    intervals = np.column_stack([T[:, 0], np.diff(T, axis=1)])
    keep = ((intervals >= MIN_INTERVAL_MS) & (intervals <= MAX_INTERVAL_MS)).all(axis=1)

    metrics = {
        "meta": {
            "dataset": "KakaoBank, Kakaobank Touch Data for Implicit Authentication, Version V1 (2023)",
            "dataset_url": "https://github.com/kakaobank/Kakaobank-Touch-Data-for-Implicit-Authentication",
            "dataset_commit": DATASET_COMMIT,
            "dataset_sha256": digest,
            "license": "CC BY-NC-SA 4.0 — 이 파일은 위 데이터의 파생물로 같은 라이선스를 따른다",
            "processed_by": "SafeMoment (analysis/explore_dataset.py)",
            "generated": date.today().isoformat(),
            "assumptions": [
                "T{n}은 첫 터치부터 (n+1)번째 터치까지의 누적 시간(ms)으로 해석 — README 정의와 다름, 공식 확인 없음",
                "같은 A_new의 행은 같은 사람의 반복 입력으로 가정 — 공식 확인 없음",
                "키 중심은 좌표 격자 칸별 중앙값으로 추정",
            ],
            "filter": {
                "rule": f"터치 간격 5개가 모두 {MIN_INTERVAL_MS}~{MAX_INTERVAL_MS}ms인 입력 시도만 시간·변동성 지표에 사용 (SafeMoment 자체 기준)",
                "kept_attempts": int(keep.sum()),
                "dropped_attempts": int((~keep).sum()),
                "kept_ids": int(df.loc[keep, "A_new"].nunique()),
            },
            "not_measured": "FAR/FRR/EER 등 인증 오류율은 산출하지 않는다 (research/data-feasibility.md §3)",
        },
        "schema": schema_checks(df),
        "timing": timing(df, intervals, keep),
        "variability": variability(df, intervals, keep),
        "keypad": keypad(df),
        "reach": reach(df, intervals, keep),
        "sample_ids": sample_ids(df, keep),
    }

    text = json.dumps(metrics, ensure_ascii=False, indent=1) + "\n"
    for out in (OUTPUT, WEB_OUTPUT):
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(text, encoding="utf-8")
        print(f"wrote {out.relative_to(ROOT.parent)}")
    m, v, k = metrics["meta"], metrics["variability"], metrics["keypad"]
    print(f"rows {metrics['schema']['rows']}, ids {metrics['schema']['unique_ids']}, "
          f"T increasing {metrics['schema']['t_strictly_increasing_rows']}")
    print(f"kept {m['filter']['kept_attempts']} / dropped {m['filter']['dropped_attempts']}")
    print(f"log total ICC {v['log_total_time']['icc1']} (all rows {v['sensitivity_all_rows']['log_total_time_icc1']}), "
          f"CV median {v['total_time_cv_per_id']['quantiles']['p50']}")
    print(f"offset dx {k['offset_from_key_center']['dx']}, dy {k['offset_from_key_center']['dy']}")


if __name__ == "__main__":
    main()
