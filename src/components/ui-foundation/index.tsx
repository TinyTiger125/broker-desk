"use client";

import { useId, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { Button as AntButton, Input as AntInput, Alert, Tag } from "antd";
import { Button as DesktopAntButton } from "antd";
import styles from "./ui-foundation.module.css";

type Tone = "primary" | "secondary" | "quiet" | "warning" | "danger";
type ControlSize = "compact" | "regular" | "touch";

function cx(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(" ");
}

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: Tone;
  controlSize?: ControlSize;
  loading?: boolean;
  tableLink?: boolean;
};

// Keep existing form and permission contracts while delegating visual states to Ant.
const antSize = { compact: "small", regular: "middle", touch: "large" } as const;
function actionAppearance(tone: Tone) {
  return {
    color: ({primary:"primary", secondary:"default", quiet:"default", warning:"orange", danger:"danger"} as const)[tone],
    variant: tone === "primary" ? "solid" as const : "outlined" as const,
  };
}
export function Button({tone = "primary", controlSize = "regular", loading = false, disabled, type, children, tableLink, ...props}: ButtonProps) {
  if (tableLink) return <DesktopAntButton {...props} color="primary" variant="link" type="link" htmlType={type ?? "button"} loading={loading} disabled={disabled || loading} aria-busy={loading || undefined}>{children}</DesktopAntButton>;
  return <AntButton {...props} {...actionAppearance(tone)} htmlType={type ?? "button"} size={antSize[controlSize]} loading={loading} disabled={disabled || loading} aria-busy={loading || undefined}>{children}</AntButton>;
}

export type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label"> & {
  label: string;
  children: ReactNode;
  tone?: Exclude<Tone, "danger">;
  controlSize?: ControlSize;
  loading?: boolean;
};

export function IconButton({ label, tone = "quiet", controlSize = "touch", loading = false, disabled, children, type, ...props }: IconButtonProps) {
  return <AntButton {...props} {...actionAppearance(tone)} htmlType={type ?? "button"} size={antSize[controlSize]} aria-label={label} title={label} loading={loading} disabled={disabled || loading} aria-busy={loading || undefined} icon={children} />;
}

export function StatusBadge({ tone = "neutral", children }: { tone?: "neutral" | "info" | "success" | "warning" | "danger"; children: ReactNode }) {
  return <Tag color={({neutral:"default", info:"blue", success:"success", warning:"warning", danger:"error"} as const)[tone]}>{children}</Tag>;
}

export function FieldLabel({ htmlFor, required = false, children }: { htmlFor?: string; required?: boolean; children: ReactNode }) {
  return (
    <label className={styles.fieldLabel} htmlFor={htmlFor}>
      <span>{children}</span>
      {required ? <span className={styles.requiredMark} aria-hidden="true">*</span> : null}
    </label>
  );
}

export function DisplayField({ label, value, meta, emptyLabel = "尚未填写" }: { label: ReactNode; value?: ReactNode; meta?: ReactNode; emptyLabel?: string }) {
  const hasValue = value !== undefined && value !== null && value !== "";
  return (
    <div className={styles.displayField}>
      <dt className={styles.displayLabel}>{label}</dt>
      <dd className={cx(styles.displayValue, !hasValue && styles.displayValueEmpty)}>{hasValue ? value : emptyLabel}</dd>
      {meta ? <div className={styles.displayMeta}>{meta}</div> : null}
    </div>
  );
}

export function IssueField({
  label,
  value,
  message,
  tone = "warning",
  actionLabel,
  onAction,
}: {
  label: ReactNode;
  value?: ReactNode;
  message: ReactNode;
  tone?: "warning" | "danger";
  actionLabel?: string;
  onAction?: () => void;
}) {
  const hasValue = value !== undefined && value !== null && value !== "";
  return (
    <div className={cx(styles.issueField, tone === "danger" ? styles.issueDanger : styles.issueWarning)}>
      <div className={styles.issueFieldBody}>
        <dt className={styles.displayLabel}>{label}</dt>
        <dd className={styles.displayValue}>{hasValue ? value : "尚未填写"}</dd>
        <p className={styles.issueMessage}>{message}</p>
      </div>
      {actionLabel && onAction ? <Button tone="quiet" controlSize="compact" onClick={onAction}>{actionLabel}</Button> : null}
    </div>
  );
}

export function SectionHeader({ eyebrow, title, description, action, level = "h2" }: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; action?: ReactNode; level?: "h2" | "h3" }) {
  const Heading = level;
  return (
    <header className={styles.sectionHeader}>
      <div className={styles.sectionHeading}>
        {eyebrow ? <p className={styles.sectionEyebrow}>{eyebrow}</p> : null}
        <Heading className={styles.sectionTitle}>{title}</Heading>
        {description ? <p className={styles.sectionDescription}>{description}</p> : null}
      </div>
      {action ? <div className={styles.sectionAction}>{action}</div> : null}
    </header>
  );
}

export function Surface({ as = "div", tone = "default", className, children, ...props }: HTMLAttributes<HTMLDivElement> & { as?: "div" | "section" | "article"; tone?: "default" | "muted" | "issue" }) {
  const Element = as;
  return <Element {...props} className={cx(styles.surface, styles[`surfaceTone${tone[0].toUpperCase()}${tone.slice(1)}`], className)}>{children}</Element>;
}

export function MessageStrip({ tone = "info", title, children }: { tone?: "info" | "success" | "warning" | "danger"; title?: ReactNode; children: ReactNode }) {
  return <Alert showIcon type={tone === "danger" ? "error" : tone} role={tone === "danger" ? "alert" : "status"}
    title={title ?? children} description={title ? children : undefined} />;
}

type FieldMeta = {
  label: string;
  hint?: ReactNode;
  error?: string;
  warning?: string;
  id?: string;
  required?: boolean;
  controlSize?: ControlSize;
};

function useFieldMeta({ id, label, hint, error, warning }: FieldMeta) {
  const generatedId = useId().replace(/:/g, "");
  const inputId = id ?? `bd-field-${generatedId}`;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const warningId = `${inputId}-warning`;
  const describedBy = [hint && hintId, error && errorId, !error && warning && warningId].filter(Boolean).join(" ") || undefined;
  return { inputId, hintId, errorId, warningId, describedBy, label };
}

function FieldMessages({ hint, error, warning, hintId, errorId, warningId }: Pick<FieldMeta, "hint" | "error" | "warning"> & { hintId: string; errorId: string; warningId: string }) {
  return (
    <>
      {error ? <p className={styles.fieldError} id={errorId}>{error}</p> : null}
      {!error && warning ? <p className={styles.fieldWarning} id={warningId}>{warning}</p> : null}
      {hint ? <p className={styles.fieldHint} id={hintId}>{hint}</p> : null}
    </>
  );
}

export type TextInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "className"> & FieldMeta & { className?: string };

export function TextInput({ label, hint, error, warning, id, required, controlSize, className, size: nativeSize, ...props }: TextInputProps) {
  const meta = useFieldMeta({ id, label, hint, error, warning, required });
  return (
    <div className={cx(styles.formField, className)}>
      <FieldLabel htmlFor={meta.inputId} required={required}>{label}</FieldLabel>
      <AntInput {...props} prefix={undefined} id={meta.inputId} required={required} htmlSize={nativeSize} size={antSize[controlSize ?? "regular"]} status={error ? "error" : warning ? "warning" : undefined} aria-invalid={Boolean(error) || undefined} aria-describedby={meta.describedBy} />
      <FieldMessages hint={hint} error={error} warning={warning} hintId={meta.hintId} errorId={meta.errorId} warningId={meta.warningId} />
    </div>
  );
}

export type SelectInputProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "id" | "className"> & FieldMeta & { className?: string };

export function SelectInput({ label, hint, error, warning, id, required, controlSize, className, children, ...props }: SelectInputProps) {
  const meta = useFieldMeta({ id, label, hint, error, warning, required });
  return (
    <div className={cx(styles.formField, className)}>
      <FieldLabel htmlFor={meta.inputId} required={required}>{label}</FieldLabel>
      <select {...props} id={meta.inputId} required={required} className={cx(styles.input, styles.select, controlSize ? styles[`controlSize${controlSize[0].toUpperCase()}${controlSize.slice(1)}`] : undefined, error ? styles.inputError : warning ? styles.inputWarning : undefined)} aria-invalid={Boolean(error) || undefined} aria-describedby={meta.describedBy}>{children}</select>
      <FieldMessages hint={hint} error={error} warning={warning} hintId={meta.hintId} errorId={meta.errorId} warningId={meta.warningId} />
    </div>
  );
}

export type DateInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "className" | "type"> & FieldMeta & { className?: string };

export function DateInput({ label, hint, error, warning, id, required, className, ...props }: DateInputProps) {
  const meta = useFieldMeta({ id, label, hint, error, warning, required });
  return (
    <div className={cx(styles.formField, className)}>
      <FieldLabel htmlFor={meta.inputId} required={required}>{label}</FieldLabel>
      <input {...props} id={meta.inputId} required={required} type="date" className={cx(styles.input, error ? styles.inputError : warning ? styles.inputWarning : undefined)} aria-invalid={Boolean(error) || undefined} aria-describedby={meta.describedBy} />
      <FieldMessages hint={hint} error={error} warning={warning} hintId={meta.hintId} errorId={meta.errorId} warningId={meta.warningId} />
    </div>
  );
}
