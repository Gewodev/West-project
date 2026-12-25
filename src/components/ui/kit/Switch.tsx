export function Switch({ label, checked, onChange, disabled, id }: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
}) {
  return <button id={id} type="button" role="switch" aria-label={label} aria-checked={checked} disabled={disabled}
    className="unstyled-btn w-switch" onClick={() => onChange(!checked)} />;
}
