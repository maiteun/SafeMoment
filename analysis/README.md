# analysis/

KakaoBank 공개 터치 데이터를 집계해 `outputs/metrics.json`을 만들고, 같은 파일을 웹 화면용 `lab/data/metrics.json`에도 복사한다. 웹 화면은 이 JSON만 읽는다.
원본 CSV는 저장소에 넣지 않는다(`analysis/data/`는 git 제외).

## 실행

```bash
python3 -m venv .venv
.venv/bin/pip install -r analysis/requirements.txt
.venv/bin/python analysis/explore_dataset.py
```

- 처음 실행하면 고정된 커밋(`f78185b`)의 `data.csv`를 `analysis/data/`에 내려받고 sha256을 확인한다.
- 이미 받은 파일이 있으면 경로를 인자로 넘긴다: `.venv/bin/python analysis/explore_dataset.py path/to/data.csv`
- 확인한 환경: Python 3.14.3, pandas 3.1.2, numpy 2.5.5

## 처리 규칙과 가정

`research/data-feasibility.md` 참고. 요약:

- `T{n}`은 누적 시간으로 해석하고 차분해서 터치 간격을 구한다.
- 같은 `A_new`의 행은 같은 사람으로 가정한다.
- 시간·변동성 지표에는 간격 5개가 모두 50~5000ms인 입력 시도만 쓴다(자체 기준). 전체 행 기준 값도 `sensitivity_all_rows`에 함께 남긴다.
- FAR/FRR/EER은 산출하지 않는다.

## 라이선스

`outputs/metrics.json`은 CC BY-NC-SA 4.0 데이터의 파생물이므로 같은 라이선스를 따른다.
