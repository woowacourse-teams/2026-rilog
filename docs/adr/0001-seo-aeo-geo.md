# ADR-0001: SEO/AEO/GEO policy for public content

- 상태: 승인
- 날짜: 2026-09-17
- 소유자: frontend

## 맥락

공개 피드·블로그·게시글이 단일 호스트/canonical, sitemap, 구조화 데이터, AI crawler 정책을 갖추지 않아 검색엔진과 AI 답변 엔진에서 발견·인용이 불안정하다. 라이브 검증 결과는 아래와 같다.

- `https://www.rilog.kr` 실측: `sitemap.xml` 2개만, `json_ld_blocks 0`, `sitemap score 50`, `schema 49`, `geo 38`, `performance 35`, `canonical_mismatch 2` (`https://rilog.kr` vs `https://www.rilog.kr`), `h1 5개`(post 91), `img empty alt 12/15`, `security headers 0`.
- 코드베이스: `NEXT_PUBLIC_SITE_URL=https://rilog.kr`(apex) 고정과 `www` 서빙 불일치, `BlogPosting/BreadcrumbList/Person` 미제공, `priority/changefreq` 불필요, `FAQPage` 오남용 위험.

Canonical metadata와 crawler 정책은 프론트엔드가 담당한다. 공개 블로그·게시글 sitemap XML 생성은 백엔드가 담당하고, 프론트엔드는 공개 경로에서 XML을 전달한다. 이 소유 경계를 후속 SEO 작업의 기준으로 삼는다.

## 결정

1. host 단일화: `https://www.rilog.kr`로 통일한다. `NEXT_PUBLIC_SITE_URL`, `sitemap.xml`, `robots.txt Sitemap:`, `canonical`, `og:url` 모두 `www`로 생성한다. 배포 nginx는 `rilog.kr -> www 301`을 유지한다.
2. crawler 정책: `OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`, `ChatGPT-User`, `Claude-User`는 `Allow`, `GPTBot`, `Google-Extended`, `ClaudeBot` 등 학습용은 `Disallow: /`를 유지한다(`frontend/src/app/robots.ts` 현행 유지).
3. sitemap: 백엔드가 공개 블로그·게시글 및 정적 공개 페이지의 XML을 생성하며 `lastmod`는 실제 게시일·수정일로 채운다. `priority`와 `changefreq`는 생성하지 않는다. 프론트엔드 `/sitemap.xml`은 백엔드 `/v1/sitemap.xml` 응답을 변환하거나 호스트 치환 없이 전달하고, 설정 누락·상위 API 실패에는 503을 반환한다. 50k URL 초과 시 백엔드가 sitemap index 분할을 검토한다.
4. schema: `Organization`+`WebSite`(layout), `CollectionPage`(feeds/blog), `BlogPosting`+`BreadcrumbList`+`Person`(post)를 SSR `application/ld+json`으로 제공한다. `Article` 대신 `BlogPosting`(publisher 블로그)이 더 적합하다. `FAQPage`는 `about`에만 제한하고 상업 글에는 추가하지 않는다(Aug 2023 Google 제한, HowTo는 Sep 2023 deprecated).
5. 렌더링: 게시글 본문 `h1`을 `h2`로 다운그레이드해 페이지당 `h1 1개`를 보장하고, `article/time` 시맨틱과 `nav[aria-label]` TOC를 제공한다.
6. 보안 헤더: `HSTS`, `CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`를 `next.config.ts:headers()` 또는 nginx 중 한 곳에서 제공한다.
7. 성능/이미지: `remotePatterns`를 S3/velog 도메인으로 축소하고 본문 `img`에 `width/height`와 `loading=lazy`(hero만 priority)로 `CLS`를 해소한다.

## 이유

- 호스트 통일은 `analyze_sitemap` canonical_mismatch의 절반을 즉시 해소하며 Search Console 중복 색인을 방지한다. 현재 `non-www 301 -> www`가 이미 동작하므로 코드만 `www`로 맞추는 비용이 최소다.
- 학습 차단은 콘텐츠 주권을 보호하면서 검색·AI 인용(GEO)은 허용하는 2025-2026 합의다. Perplexity/ChatGPT Search가 `OAI-SearchBot/PerplexityBot`을 사용하므로 허용해야 인용된다.
- `priority/changefreq`는 Google이 무시하므로 생성 비용을 절감하고 `lastmod` 정확도에 집중한다.
- `BlogPosting`+`BreadcrumbList`+`Person`은 `BlogPosting` rich results와 AI 출처 귀속(E-E-A-T)에 직접 영향을 준다. `FAQPage` 상업 남용은 페널티 없이 무시되므로 낭비다.
- `h1` 중복은 `analyze_content h1 5`로 확인된 랭킹 시그널 오염이며 BlockNote `blocksToFullHTML` 레벨 구분 없음이 원인이라 서버 다운그레이드가 최소 수정이다.

## 검토한 대안

- 대안 A: `apex(https://rilog.kr)`로 통일 — `www 301 -> apex`로 반전해야 하며 현재 `non-www -> www` 동작을 뒤집는 배포 변경이 더 크므로 기각.
- 대안 B: `GPTBot Allow` — 스킬 `analyze_geo`가 권고했으나 학습 데이터화에 노출되므로 기각.
- 대안 C: `priority/changefreq` 포함 — Google 무시 문서와 스킬 `sitemap` 참조에 따라 기각.
- 대안 D: `FAQPage`를 모든 글에 추가 — Google Aug 2023 제한으로 rich results 미노출이므로 `about` 한정으로 축소.
- 대안 E: FE가 sitemap XML을 생성하고 BE는 데이터만 제공 — 공개 게시글·블로그의 전체 sitemap 데이터가 백엔드에 있으므로 선택하지 않았다. BE XML 생성과 FE 원문 전달을 채택했다.

## 결과와 후속 작업

- 당시 분석 도구에서 기록한 sitemap·schema·security·geo 점수 개선값은 예상치이며, 운영에서 확인된 결과로 간주하지 않는다. 검색·AI 인용 경로는 canonical host 정책에 맞춘다.
- 감수하는 비용/위험: `NEXT_PUBLIC_SITE_URL` 변경 시 OG 캐시 무효화 필요(Facebook debugger 재스크랩), `h1` 다운그레이드 시 기존 글 스타일 미세 변화.
- migration/rollback: sitemap 프록시를 되돌릴 때는 백엔드 XML 경로와 robots의 sitemap 주소가 함께 유효한지 확인한다. 프론트엔드 정적 sitemap fallback은 두지 않는다.
- 다시 검토할 조건: 백엔드 sitemap 경로·응답 계약이나 canonical host 정책이 바뀔 때, 공개 URL이 50k를 넘어 sitemap index 분할이 필요할 때, 또는 실제 CWV 측정에서 성능 개선 작업이 필요할 때.

## 2026-12-11 게시글 출처 표현 적용

STANDARD 게시글에 한해 SSR BlogPosting을 제공한다. author는 실제 작성자의 Person과 공개 개인 블로그 URL이며, isPartOf는 게시 공간의 Blog이다. 팀 게시 공간과 작성자를 구분한다. publisher의 책임 주체가 확인되지 않았으므로 publisher를 임의로 지정하지 않는다. 공식 큐레이션은 원저자·큐레이터 계약을 확인할 때까지 적용하지 않는다.

날짜는 현재 FE의 시간대 없는 문자열 UTC 해석과 BE sitemap의 Asia/Seoul 해석이 다르다. 저장은 LocalDateTime.now() 또는 systemDefault()에 의존하며 추적되는 Dockerfile에는 JVM timezone 설정이 없다. 운영 JVM과 저장시각 의미는 이 변경에서 확인하지 못했다. 따라서 datePublished와 dateModified는 생략한다. 기존 표시 날짜와 저장 데이터는 보정하지 않는다. 운영 시간대와 일반 발행·이관 계약을 확인한 후 날짜 연결을 재검토한다.

이 변경은 구조화 데이터의 정보 정확성을 개선한다. 앞선 이유 절의 AI 인용에 대한 직접 효과와 h1 중복의 랭킹 영향은 검증된 인과로 해석하지 않는다. 구조화 데이터는 AI 인용의 필수 조건이나 노출 보장이 아니다. Google-Extended는 Google 검색봇과 별도이며 Gemini/Vertex의 학습·grounding 용도도 구분해야 한다. 기존 robots 정책은 유지한다.
