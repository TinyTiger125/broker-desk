"use client";

import { Select } from "antd";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

export type NativeFormSelectOption = { value: string; label: ReactNode };

export type NativeFormSelectProps = {
  name: string;
  value?: string;
  defaultValue?: string;
  options: NativeFormSelectOption[];
  disabled?: boolean;
  required?: boolean;
  form?: string;
  id?: string;
  "aria-label"?: string;
  className?: string;
  size?: "small" | "middle" | "large";
  onValueChange?: (value: string) => void;
};

function getFormElement(element: HTMLElement | null, formId?: string): HTMLFormElement | null {
  if (formId) return document.getElementById(formId) as HTMLFormElement | null;
  return element?.closest("form") ?? null;
}

/**
 * Ant Select does not serialize its selected value into a named input. This
 * adapter keeps the visible Ant control and an actual form field in sync.
 * Required fields intentionally use a native select so browser constraint
 * validation and invalid-field focus remain real HTML behavior.
 */
export function NativeFormSelect({
  name,
  value: controlledValue,
  defaultValue = "",
  options,
  disabled = false,
  required = false,
  form,
  id,
  className,
  size = "large",
  onValueChange,
  ...ariaProps
}: NativeFormSelectProps) {
  const controlRef = useRef<HTMLElement | null>(null);
  const [internalValue, setInternalValue] = useState(defaultValue);
  const value = controlledValue ?? internalValue;
  const resetValue = defaultValue;

  useEffect(() => {
    const formElement = getFormElement(controlRef.current, form);
    if (!formElement) return;
    const handleReset = () => {
      setInternalValue(resetValue);
      onValueChange?.(resetValue);
    };
    formElement.addEventListener("reset", handleReset);
    return () => formElement.removeEventListener("reset", handleReset);
  }, [form, onValueChange, resetValue]);

  const handleChange = (nextValue: string) => {
    setInternalValue(nextValue);
    onValueChange?.(nextValue);
  };

  if (required) {
    return (
      <select
        ref={controlRef as RefObject<HTMLSelectElement>}
        id={id}
        name={name}
        form={form}
        value={value}
        onChange={(event) => handleChange(event.target.value)}
        disabled={disabled}
        required
        aria-label={ariaProps["aria-label"]}
        className={className}
      >
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    );
  }

  return (
    <>
      <Select
        id={id}
        value={value}
        onChange={handleChange}
        disabled={disabled}
        options={options}
        size={size}
        className={className}
        aria-label={ariaProps["aria-label"]}
      />
      <input ref={controlRef as RefObject<HTMLInputElement>} type="hidden" name={name} form={form} value={value} disabled={disabled} readOnly />
    </>
  );
}

export { NativeFormSelect as AntFormSelect };
