import { ButtonHTMLAttributes, MouseEvent, useState } from "react";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & {
  busy?: boolean; // 이미 바쁨 상태를 가진 화면용
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void | Promise<boolean | void>; // 결과는 쓰지 않고 끝나기만 기다린다
};

/** onClick이 돌려준 Promise가 끝날 때까지(성공·실패 모두) 누를 수 없고 aria-busy로 알린다(A-116). */
export function LoadingButton({ busy, onClick, disabled, ...rest }: Props) {
  const [pending, setPending] = useState(false);
  const on = busy || pending;

  function click(e: MouseEvent<HTMLButtonElement>) {
    const r = onClick?.(e);

    if (r instanceof Promise) {
      setPending(true);
      r.then(() => setPending(false), () => setPending(false));
    }
  }

  return <button type="button" {...rest} disabled={disabled || on} aria-busy={on || undefined} onClick={click} />;
}
