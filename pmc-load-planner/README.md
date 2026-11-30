# PMC 3D 화물 적재 플래너

ULD(PMC/PAG/PLA) 팔레트 3D 적재 계획 웹앱 + Android APK

- 실행: `index.html` 더블클릭 (오프라인 동작, 외부 CDN 의존성 없음)
- 적재 엔진: Extreme Point + FFD, 정렬 전략 3종 자동 비교, 지지 면적 65% 검증, 무게중심(CG) 편차 판정
- 데이터 저장소: 폴더/파일 구조로 적재계획·화물 템플릿 저장/관리/조회

## 디렉토리 구조

```
pmc-load-planner/
├─ index.html                 # 진입점
├─ css/app.css                # Tailwind 빌드 결과 (오프라인)
├─ data/
│  ├─ uld-presets.js          # ULD 규격 프리셋 (현장 기준으로 수정)
│  └─ sample-cargo.js         # 샘플 화물 / 저장소 기본 폴더
├─ js/
│  ├─ vendor/                 # three.js r128, OrbitControls
│  ├─ core/
│  │  ├─ packing.js           # 3D Bin Packing 엔진
│  │  ├─ storage.js           # 디렉토리 구조 가상 파일시스템 (localStorage)
│  │  └─ platform.js          # Android 브리지 / PC 로컬 폴더 미러 / 내보내기
│  ├─ ui/
│  │  ├─ components.js        # 토스트·모달
│  │  ├─ scene3d.js           # Three.js 3D 뷰
│  │  └─ explorer.js          # 저장소 탐색기
│  └─ app.js                  # 상태·화면 제어
├─ android/                   # WebView APK 프로젝트 (빌드 시 위 웹 파일을 assets/www 로 복사)
└─ .github/workflows/         # GitHub Actions APK 빌드
```

## 데이터 저장소

| 항목 | 내용 |
|---|---|
| 기본 폴더 | `/적재계획`, `/화물템플릿`, `/내보내기` (자유롭게 추가·이동·이름 변경) |
| 적재계획 저장 | 편명·운항일자·ULD 번호·메모 입력, 운항월(YYYY-MM) 하위 폴더 자동 생성 옵션 |
| 파일 형식 | JSON (`kind: pmc-load-plan` / `pmc-cargo-set`), 저장 당시 좌표 그대로 복원 |
| 조회 | 폴더 트리·경로 이동·검색(이름/편명/메모)·상세 요약·원본 JSON 보기 |
| 백업 | 전체 백업/복원(병합·교체), 파일·폴더 단위 내보내기, JSON 가져오기 |

실제 디렉토리 미러링

- Android APK: 저장소 변경 시 자동 동기화 → `Android/data/com.kndsol.pmcplanner/files/PMC_Data/…`
- PC Chrome/Edge: 저장소 화면 `로컬 폴더 연결` → 선택 폴더 아래 `PMC_Data/…` 로 동기화
- CSV·PNG·백업 내보내기(Android): `다운로드/PMC_Load_Planner/`

## APK 빌드

GitHub Actions (`.github/workflows/pmc-load-planner-apk.yml`)

1. 저장소에 `pmc-load-planner/` 폴더째 Push, 워크플로 파일은 저장소 루트 `.github/workflows/` 에 위치
2. Actions → `PMC Load Planner APK` → Run workflow
3. Artifacts 의 `PMC-Load-Planner-APK` 다운로드

서명 키(선택, Play Protect 경고 완화·덮어 설치 유지)

```
keytool -genkeypair -v -keystore pmc-release.jks -alias pmc -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 pmc-release.jks   # → Secret PMC_KEYSTORE_BASE64
```

Secrets: `PMC_KEYSTORE_BASE64`, `PMC_KEYSTORE_PASSWORD`, `PMC_KEY_ALIAS`, `PMC_KEY_PASSWORD` (미등록 시 debug 서명)

로컬 빌드: Android SDK 설치 환경에서 `gradle -p android assembleRelease`

## CSS 재빌드 (UI 클래스 수정 시)

```
npx tailwindcss@3 -c tools/tailwind.config.js -i tools/app.src.css -o css/app.css --minify
```
