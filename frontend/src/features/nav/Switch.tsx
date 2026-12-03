type Props = {
  /** 낭독기가 읽는 스위치 이름. 켜진 쪽(on) 값을 말한다. 예: `홍길동 검토자` */
  label: string;
  /** 켠 쪽(오른쪽) 이름 */
  on: string;
  /** 끈 쪽(왼쪽) 이름. 있으면 둘 중 하나를 고르는 스위치다(트랙이 늘 포인트색, 동그라미 자리가 고른 값) */
  off?: string;
  /** null은 아직 고르지 않음: 회색 트랙, 동그라미는 가운데(둘 중 하나를 고르는 스위치에서만) */
  value: boolean | null;
  onChange: (on: boolean) => void;
  disabled?: boolean;
};

/** 토글 스위치(A-242). 누를 수 있는 것은 스위치 하나이고, 양옆 이름은 마우스로 눌러도 그 값을 고른다. */
export function Switch({ label, on, off, value, onChange, disabled }: Props) {
  const pick = (v: boolean) => { if (!disabled && v !== value) onChange(v); };
  const state = value === null ? "unset" : value ? "on" : "off";

  return (
    <span className="switch-row">
      {off !== undefined && <span className="switch-side" aria-hidden="true" data-picked={value === false || undefined} onClick={() => pick(false)}>{off}</span>}
      <button type="button" role="switch" className="switch" aria-label={label} aria-checked={value === true} data-state={state} data-pair={off !== undefined || undefined}
        disabled={disabled} onClick={() => onChange(!value)} />
      <span className="switch-side" aria-hidden="true" data-picked={value === true || undefined} onClick={() => pick(true)}>{on}</span>
    </span>
  );
}
