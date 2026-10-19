import { ApiError, newRequestKey } from "../../api/client";

export type SaveStatus = "clean" | "dirty" | "saving" | "saved" | "failed" | "conflict" | "auth";

type Options<F, R> = {
  /** 현재 입력값(같은 객체면 바뀌지 않은 것으로 본다). */
  getForm: () => F;
  /** 서버 저장 요청. 같은 내용 재시도에는 같은 요청키를 넘긴다. */
  send: (form: F, key: string) => Promise<R>;
  onSaved: (result: R) => void;
  onStatus: (status: SaveStatus, error?: string) => void;
  debounceMs?: number;
};

/**
 * 카드 하나의 저장 대기열 (기능 명세 5.1).
 * - 동시에 하나의 요청만 보낸다. 그동안의 입력은 다음 저장으로 모은다.
 * - 서버가 승인한 내용보다 새 입력이 있으면 '저장 완료'로 덮지 않는다.
 * - 한글 조합 중에는 자동저장을 예약하지 않는다(조합 종료 후 예약).
 * - 응답 유실·서버 오류 뒤 같은 내용을 다시 보내면 같은 요청키를 재사용한다.
 */
export class SaveQueue<F, R> {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<boolean> | null = null;
  private again = false;
  private composing = false;
  private stopped = false;
  private retry: { form: F; key: string } | null = null;

  constructor(private o: Options<F, R>) {}

  /** 입력이 바뀌었을 때 호출. */
  touch() {
    if (this.stopped) return;
    this.o.onStatus("dirty");
    this.schedule();
  }

  setComposing(on: boolean) {
    this.composing = on;

    if (on) this.cancelTimer();
    else this.schedule();
  }

  /** 즉시 저장(수동 저장·포커스 이동·제출 전). 저장 대기열이 빌 때까지 기다린다. */
  async flush(): Promise<boolean> {
    this.cancelTimer();

    if (this.inFlight) {
      this.again = true;

      return this.inFlight;
    }

    this.inFlight = this.run();

    try {
      return await this.inFlight;
    } finally {
      this.inFlight = null;
    }
  }

  /** 충돌 해결 후 다시 저장을 허용한다. */
  resume() {
    this.stopped = false;
  }

  dispose() {
    this.cancelTimer();
    this.stopped = true;
  }

  private schedule() {
    this.cancelTimer();

    if (this.composing || this.stopped) return;
    this.timer = setTimeout(() => void this.flush(), this.o.debounceMs ?? 2000);
  }

  private cancelTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async run(): Promise<boolean> {
    let ok = true;

    do {
      this.again = false;
      const form = this.o.getForm();
      const key = this.retry && this.retry.form === form ? this.retry.key : newRequestKey();
      this.retry = { form, key };
      this.o.onStatus("saving");

      try {
        const result = await this.o.send(form, key);
        this.retry = null;
        this.o.onSaved(result);
        ok = true;

        // 응답을 기다리는 동안 새 입력이 있었다면 완료로 덮지 않고 이어서 저장한다
        if (this.o.getForm() !== form) this.again = true;
        else this.o.onStatus("saved");
      } catch (e) {
        const err = e instanceof ApiError ? e : new ApiError(0, "NETWORK", "서버에 연결할 수 없습니다.");

        if (err.code === "DRAFT_ETAG_MISMATCH") {
          this.stopped = true;
          this.o.onStatus("conflict", err.message);
        } else if (err.code === "AUTHENTICATION_REQUIRED") {
          this.o.onStatus("auth", err.message);
        } else {
          if (err.status >= 400 && err.status < 500) this.retry = null; // 같은 요청을 다시 보내도 결과가 같다
          this.o.onStatus("failed", err.message);
        }

        return false;
      }
    } while (this.again && !this.stopped);

    return ok;
  }
}
