import { expect, test } from "vitest";
import { tabIcon } from "./tabIcon";

test("tabIcon: 런처 화면은 런처 그림, 상세 화면은 접두사, 나머지는 격자", () => {
  expect(tabIcon("#/formulations")).toBe("formulations");
  expect(tabIcon("#/analytics")).toBe("analytics");
  expect(tabIcon("#/reports/abc")).toBe("daily");
  expect(tabIcon("#/notes/n1/r2")).toBe("search");
  expect(tabIcon("#/experiments/e1")).toBe("catalog");
  expect(tabIcon("#/없는-주소")).toBe("grid");
});
