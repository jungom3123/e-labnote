# 공식 기술 자료·출처

> 상태: v0.1 · 확인일: 2026-10-18 · 사용처: [아키텍처](../design/architecture.md), [API·권한](../design/api-and-permissions.md), [기능 명세](../product/functional-spec.md)

제품 요구사항의 근거는 프로젝트 책임자의 결정([결정 기록](../decisions/decision-log.md))이다. 아래 외부 자료는 기술적 제약·보안 원칙·프레임워크 동작을 확인하는 데 사용했다. **기술 문서의 사실과 이 프로젝트의 설계 제안을 구분한다.** 서비스 규모, 성능 목표, P0/P1 순서, 리뷰 정책은 외부 자료에서 입증된 사실이 아니라 이 문서의 설계안이다.

각 항목은 원문 URL과 짧은 직접 인용, 이번 설계에 적용한 범위를 제공한다. 원문 전체를 전재하지 않는다. 공식 문서의 내용·지원 버전은 변경될 수 있으므로 실제 의존성 설치와 운영 업데이트 시 다시 확인한다.

<a id="s01"></a>
## S01. Django 지원 버전

원문: https://www.djangoproject.com/download/

직접 인용: “5.2 LTS”

확인한 내용: 공식 지원 버전 표에서 Django 5.2가 LTS 계열로 제시된다. 이 문서는 해당 계열을 기술 후보로 선택했으며 정확한 패치 버전과 나머지 도구의 호환성은 구현 시 잠금 파일로 확정하도록 했다. 이 문서가 특정 패치의 보안성을 독립 검증한 것은 아니다.

적용: [아키텍처](../design/architecture.md)의 제안 백엔드·의존성 관리, [개발 계획](../plans/implementation-plan.md)의 착수 기준.

<a id="s02"></a>
## S02. Django DB 트랜잭션

원문: https://docs.djangoproject.com/en/5.2/topics/db/transactions/

직접 인용: “If there is an exception, the changes are rolled back.”

확인한 내용: `atomic` 블록의 DB 변경은 성공 시 커밋하고 예외 시 되돌리는 방식으로 관리한다. DB 트랜잭션만으로 외부 파일 저장·작업 실행까지 하나로 묶인다고 가정하지 않았다.

적용: 초안·체크포인트·감사 이벤트의 단일 DB 처리, 제출·검토의 정확한 버전 상태 전이, DB 작업 큐 등록.

<a id="s03"></a>
## S03. PostgreSQL pg_trgm

원문: https://www.postgresql.org/docs/current/pgtrgm.html

직접 인용: “trigram-based index searches”

확인한 내용: pg_trgm은 LIKE·ILIKE 등을 위한 색인 검색을 지원한다. 추출 가능한 trigram이 없는 패턴은 전체 색인 검색으로 이어질 수 있으므로 짧은 한국어·부분 코드 검색 성능을 별도로 검증해야 한다. 한국어 형태소 분석을 자동 제공하는 것으로 해석하지 않았다.

적용: [아키텍처](../design/architecture.md)의 검색 후보, [시험 문서](../testing/acceptance-and-operations.md)의 짧은 검색어·권한 필터 성능 시험.

<a id="s04"></a>
## S04. OWASP 권한 검증

원문: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html

직접 인용: “Validate the Permissions on Every Request”

확인한 내용: 권한은 모든 요청에서 검사하며 기본 거부·최소 권한을 적용해야 한다. 화면 버튼을 숨기는 것으로 권한 검증을 대신하지 않는다.

적용: [API·권한](../design/api-and-permissions.md)의 공통 정책, 원본·과거 버전·검색·내보내기·불러오기 권한 검사. 체크박스 조합과 이 프로젝트의 세부 권한 코드는 별도 설계 제안이다.

<a id="s05"></a>
## S05. OWASP 파일 업로드 보안

원문: https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html

직접 인용: “Validate the file type, don't trust the Content-Type header”

확인한 내용: 업로드 형식·길이·파일명·권한·저장 위치·검사 등을 여러 방어층으로 관리해야 한다. 확장자나 클라이언트가 보낸 Content-Type만으로 안전성을 판단하지 않는다.

적용: 격리 업로드, 원본 불변 보관, 제한된 추출 프로세스, 승인된 형식 목록, 검사 상태와 추출 상태의 분리. 원본 자료를 외부 공개 검사 서비스에 자동 전송하는 설계는 포함하지 않았다.

<a id="s06"></a>
## S06. RFC 9110 · HTTP If-Match

원문: https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.1

직접 인용: “prevent accidental overwrites”

확인한 내용: If-Match는 대상 표현의 ETag를 기준으로 변경 요청의 전제조건을 확인하며, 조건이 거짓이면 요청된 변경을 수행하지 않는다. 원문은 실패 응답으로 412를 설명한다.

적용: 초안 리소스 GET/PATCH의 ETag·If-Match·412 계약. 제출·검토 같은 별도 하위 리소스 작업은 본문의 예상 버전 필드를 서버 트랜잭션에서 검사하도록 따로 정의했다. 헤더만 추가하고 DB 검사를 생략하지 않는다.

<a id="s07"></a>
## S07. openpyxl 수식 계산 제약

원문: https://openpyxl.readthedocs.io/en/stable/simple_formulae.html

직접 인용: “openpyxl never evaluates formula”

확인한 내용: 이 도구는 엑셀 수식을 계산하는 엔진이 아니다. 파일을 읽는 것과 최신 계산 결과를 재계산하는 것을 구분해야 한다.

적용: [불러오기 기능](../product/functional-spec.md)의 수식 미실행·저장된 값 사용·경고·원본 보존. 이 도구의 특정 버전을 이미 설치하거나 선정했다고 뜻하지 않는다.

<a id="s08"></a>
## S08. openpyxl data_only의 의미

원문: https://openpyxl.readthedocs.io/en/stable/api/openpyxl.reader.excel.html

직접 인용: “the value stored the last time Excel read the sheet”

확인한 내용: data_only는 저장된 계산값을 읽는 선택지이다. 저장값을 읽었다는 사실만으로 현재 원본의 모든 수식이 최신 상태로 재계산됐다는 결론을 내리지 않는다.

적용: P1의 캐시값 없음·오류·재계산 미검증 표시, 숫자·표시 문자열·원본 수식의 구분, 임의 추정 금지.

<a id="s09"></a>
## S09. MDN 브라우저 기기 정보의 한계

원문: https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Browser_detection_using_the_user_agent

직접 인용: “browser detection using the user agent string is unreliable”

확인한 내용: 브라우저가 보내는 user agent는 기기·브라우저 판별을 위한 확실한 보안 경계가 아니다.

적용: 모바일 REVIEW_ONLY 모드의 서버 기능 제한과 실제 물리적 기기 강제 통제를 구분했다. 승인된 PC만 작성 가능하게 해야 한다면 별도 장치·접속 정책을 결정하도록 남겼다.

<a id="s10"></a>
## S10. Django REST framework 세션 인증·CSRF

원문: https://www.django-rest-framework.org/api-guide/authentication/

직접 인용: “valid CSRF token”

확인한 내용: 세션 기반 AJAX 변경 요청은 CSRF 토큰을 요구한다. 공식 문서는 로그인 화면에도 별도 CSRF 검증을 유지하도록 주의시키며, 세션 인증의 미인증 거부 응답을 403으로 설명한다.

적용: 로그인·재인증을 포함한 CSRF 처리, 403 인증 필요와 일반 권한 거부의 오류 코드 구분, 장기 토큰의 브라우저 로컬 보관을 기본으로 사용하지 않는 설계.
