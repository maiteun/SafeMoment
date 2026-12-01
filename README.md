# SafeMoment — Auth Study Lab

카카오뱅크 AI 인증·금융 보안(생체인증, 본인인증, 무자각 인증) 학습 앱과 이후 토이프로젝트를 모아 두는 개인 학습 저장소입니다.

- 배포: https://safemomentstudy.vercel.app/
- 학습 앱: 루트의 `index.html` (Auth Study Lab 2.0, 정적 HTML 한 파일)

## 구조

```
SafeMoment/
├── index.html      # Auth Study Lab 2.0 학습 앱
├── README.md
├── research/       # 논문 노트, 공개 데이터 분석
└── prototype/      # 무자각 인증 토이프로젝트
```

## Vercel 배포
- Framework Preset: `Other`, Root Directory: `./`, Build Command: 비움
- `main` 브랜치에 커밋·푸시하면 자동으로 재배포됩니다.

## 참고
- 학습 진도와 필기는 브라우저 localStorage에만 저장됩니다. 기기 간 동기화되지 않으며 외부 서버로 전송하지 않습니다.
- 이전에 실수로 올라갔던 '틈' 크롬 확장 프로그램 파일은 `archive/teum-extension` 브랜치에 보존되어 있습니다.
