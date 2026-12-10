# Lovable 에서 이 앱 완성하기 (크레딧 없이)

Lovable 의 AI 채팅은 크레딧이 필요하다. 그러나 코드 연결과 Publish 는 GitHub 통로로 된다.
이 저장소(`paddockapp-hub/tech-video-ai1`)의 `main` 브랜치가 최종 코드다. 빌드도 통과한다.

## 1. 저장소 확인
- 저장소: https://github.com/paddockapp-hub/tech-video-ai1
- 브랜치: `main` (Vite + React + TypeScript, 루트에 `index.html` 과 `package.json` 이 있음)
- 빌드: `npm install` → `npm run build` (성공 확인함)
- 비밀 키 없이도 동작함. 대본은 `https://tech-video-ai.vercel.app/api/studio/plan`,
  내레이션은 `https://tech-video-ai.vercel.app/api/tts` 를 쓴다. 둘 다 CORS 허용.
  `.env` 에 `NVIDIA_API_KEY` 를 넣으면 로컬 TTS 브리지도 쓴다.

## 2. Lovable 에 저장소 연결
1. https://lovable.dev/projects 접속해서 이 앱의 프로젝트를 연다.
2. GitHub 연결 메뉴에서 저장소 `paddockapp-hub/tech-video-ai1`, 브랜치 `main` 을 고른다.
3. 저장소를 아직 연결할 수 없으면, Lovable 에서 새 프로젝트를 만들고 GitHub 연결 후
   이 저장소를 import 한다. 연결되면 상태가 "In sync with GitHub" 로 바뀐다.

## 3. Publish
1. 편집 화면 오른쪽 위 **Publish** 버튼을 누른다.
2. Publish 는 AI 크레딧을 쓰지 않는다. 빌드와 배포만 한다.
3. 공개 주소가 갱신되면 영상 생성이 실제로 동작하는지 한 번 확인한다.

## 4. 이미 동작하는 공개 주소
Lovable 을 기다릴 필요가 없다. 같은 코드가 지금 여기서 돈다.
- https://paddockapp-hub.github.io/tech-video-ai1/

확인한 동작: "AI로 새 영상 만들기" → 한국어 5막 대본 → "영상" → MP4 다운로드
(1080×1920, 약 97 MB, `avc1` + `mp4a` 트랙).

## 5. 코드 고치기 (로컬)
```bash
git clone https://github.com/paddockapp-hub/tech-video-ai1.git
cd tech-video-ai1
npm install
npm run dev
```
고친 뒤 `main` 에 push 하면 Lovable 미리보기에 반영된다.
