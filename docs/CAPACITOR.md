# Android 앱 빌드 준비 (Capacitor) — 2단계용 메모

> 2026-12-08 준비만 해 둠. 아직 `npm install`·Android 프로젝트 생성은 하지 않았다 (패키지 내려받기·Android Studio 필요).

## 이미 준비된 것
- `capacitor.config.json` — `webDir: "www"`, **`appId`는 임시값 `com.example.sailidle`** (스토어 등록 전 실제 패키지 이름으로 바꿔야 함. 한 번 출시하면 못 바꿈)
- `node tools/build-www.js` — `index.html`·`src/`·`manifest.webmanifest`·`icon.svg`만 `www/`로 복사 (테스트·문서·도구는 앱에 안 들어감)
- `manifest.webmanifest`·`icon.svg` — 브라우저 "홈 화면에 추가"(PWA처럼 세로 전체 화면)용, 아이콘은 임시 SVG
- `.gitignore` — `www/`, `node_modules/`, `android/`, `ios/`

## 처음 한 번 (PC에 Node.js·Android Studio 필요)
```
npm init -y
npm install @capacitor/core @capacitor/cli @capacitor/android
node tools/build-www.js
npx cap add android
npx cap sync android
npx cap open android      # Android Studio에서 실행·서명·.aab 빌드
```

## 코드를 고친 뒤마다
```
node tools/build-www.js
npx cap sync android
```

## 남은 할 일
- 저장: `localStorage` + 백업 키. `npm i @capacitor/preferences` 후 `npx cap sync`만 하면 `G.Storage`가 알아서 Preferences에도 같이 저장·복구함(코드 수정 불필요)
- 아이콘: `node tools/make-icons.js` → `icons/icon-192/512/1024.png` (임시 아이콘, 의존성 없음). 안드로이드 아이콘·스플래시는 `npm i -D @capacitor/assets` 후 `icons/icon-1024.png`를 `assets/icon.png`로 복사해 `npx capacitor-assets generate --android`
- 세로 고정: `android/app/src/main/AndroidManifest.xml` activity에 `android:screenOrientation="portrait"`
- 뒤로 가기 버튼: 브라우저에선 `G.App.back()`(history popstate)로 처리됨. 앱에선 `npm i @capacitor/app` 후 sync만 하면 `backButton`이 자동 연결됨(닫을 게 없으면 앱을 내려 둠 `minimizeApp`)
