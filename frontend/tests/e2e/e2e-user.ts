// 합성 시험 계정. 매 실행마다 새로 만드는 e2e 전용 SQLite에만 존재한다.
export const E2E_USER = {
  login: "e2e-researcher",
  display: "시험연구원",
  password: "synthetic-E2E-pass-2026",
};

// 권한이 없는 일반 사용자 (관리자 화면에서 권한을 부여받는 대상)
export const E2E_MEMBER = {
  login: "e2e-member",
  display: "시험구성원",
  password: "synthetic-E2E-member-2026",
};
