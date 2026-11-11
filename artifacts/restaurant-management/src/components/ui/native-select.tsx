import * as React from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";

type NativeOption = {
  internalValue: string;
  value: string;
  label: string;
  content: React.ReactNode;
  disabled: boolean;
  group?: string;
  groupDisabled?: boolean;
};

type NativeSelectProps = {
  id?: string;
  name?: string;
  value?: string | number | readonly string[];
  defaultValue?: string | number | readonly string[];
  onChange?: React.ChangeEventHandler<HTMLSelectElement>;
  children?: React.ReactNode;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  title?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean | "grammar" | "spelling";
  "aria-describedby"?: string;
  "data-testid"?: string;
};

function nodeText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return nodeText(node.props.children);
  return "";
}

function readNativeOptions(children: React.ReactNode): NativeOption[] {
  const raw: Array<Omit<NativeOption, "internalValue">> = [];

  const visit = (nodes: React.ReactNode, group?: string, groupDisabled = false) => {
    React.Children.forEach(nodes, child => {
      if (!React.isValidElement<Record<string, unknown>>(child)) return;
      if (child.type === React.Fragment) {
        visit(child.props.children as React.ReactNode, group, groupDisabled);
        return;
      }
      if (child.type === "optgroup") {
        visit(
          child.props.children as React.ReactNode,
          nodeText(child.props.label as React.ReactNode),
          groupDisabled || child.props.disabled === true,
        );
        return;
      }
      if (child.type !== "option") return;

      const content = child.props.children as React.ReactNode;
      const label = nodeText(child.props.label as React.ReactNode) || nodeText(content);
      const value = String(child.props.value ?? label);
      raw.push({
        value,
        label: label || value,
        content: content ?? label ?? value,
        disabled: groupDisabled || child.props.disabled === true,
        ...(group ? { group } : {}),
        ...(groupDisabled ? { groupDisabled: true } : {}),
      });
    });
  };

  visit(children);
  const used = new Set<string>();
  return raw.map((option, index) => {
    let internalValue = option.value;
    if (!internalValue || used.has(internalValue)) {
      internalValue = `__native_select_option_${index}__`;
      while (used.has(internalValue)) internalValue += "_";
    }
    used.add(internalValue);
    return { ...option, internalValue };
  });
}

export function NativeSelect({
  id,
  name,
  value,
  defaultValue,
  onChange,
  children,
  disabled = false,
  required = false,
  className,
  title,
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
  "data-testid": testId,
}: NativeSelectProps) {
  const options = React.useMemo(() => readNativeOptions(children), [children]);
  const [uncontrolledValue, setUncontrolledValue] = React.useState(
    String(defaultValue ?? options[0]?.value ?? ""),
  );
  const selectedNativeValue = String(value ?? uncontrolledValue);
  const selectedOption = options.find(option => option.value === selectedNativeValue);
  const selectedInternalValue = selectedOption?.internalValue ?? "";
  const hiddenSelectRef = React.useRef<HTMLSelectElement>(null);

  const handleValueChange = (internalValue: string) => {
    const option = options.find(candidate => candidate.internalValue === internalValue);
    if (!option) return;
    if (value === undefined) setUncontrolledValue(option.value);
    if (hiddenSelectRef.current) {
      hiddenSelectRef.current.value = option.value;
      onChange?.({
        target: hiddenSelectRef.current,
        currentTarget: hiddenSelectRef.current,
      } as React.ChangeEvent<HTMLSelectElement>);
    }
  };

  const searchOptions = options.map(option => ({
    value: option.internalValue,
    label: option.group ? `${option.group} — ${option.label}` : option.label,
    searchText: `${option.value} ${option.group ?? ""}`,
    disabled: option.disabled,
  }));
  const searchPlaceholder = options[0]?.value === "" ? options[0].label : undefined;
  const hiddenValue = options.some(option => option.value === selectedNativeValue)
    ? selectedNativeValue
    : "";

  return (
    <>
      <select
        ref={hiddenSelectRef}
        aria-hidden="true"
        className="pointer-events-none absolute h-px w-px opacity-0"
        disabled={disabled}
        name={name}
        required={required}
        tabIndex={-1}
        value={hiddenValue}
        onChange={() => undefined}
      >
        {children}
      </select>
      {options.length >= 10 ? (
        <SearchableSelect
          id={id}
          value={selectedInternalValue}
          onValueChange={handleValueChange}
          options={searchOptions}
          placeholder={searchPlaceholder}
          searchPlaceholder="Search options…"
          disabled={disabled}
          required={required}
          className={className}
          aria-label={ariaLabel}
          aria-invalid={ariaInvalid}
          aria-describedby={ariaDescribedBy}
          data-testid={testId}
        />
      ) : (
        <Select value={selectedInternalValue} onValueChange={handleValueChange} disabled={disabled}>
          <SelectTrigger
            id={id}
            title={selectedOption?.label ?? title}
            aria-label={ariaLabel}
            aria-invalid={ariaInvalid}
            aria-describedby={ariaDescribedBy}
            aria-required={required || undefined}
            data-testid={testId}
            disabled={disabled}
            className={className}
          >
            <SelectValue placeholder={searchPlaceholder ?? "Select an option"} />
          </SelectTrigger>
          <SelectContent>
            {options.some(option => option.group) ? (
              options.reduce<React.ReactNode[]>((nodes, option, index) => {
                if (option.group && options[index - 1]?.group !== option.group) {
                  nodes.push(
                    <SelectGroup key={`group-${option.group}-${index}`}>
                      <SelectLabel>{option.group}</SelectLabel>
                      {options
                        .filter(groupOption => groupOption.group === option.group)
                        .map(groupOption => (
                          <SelectItem
                            key={groupOption.internalValue}
                            value={groupOption.internalValue}
                            disabled={groupOption.disabled}
                          >
                            {groupOption.content}
                          </SelectItem>
                        ))}
                    </SelectGroup>,
                  );
                } else if (!option.group) {
                  nodes.push(
                    <SelectItem
                      key={option.internalValue}
                      value={option.internalValue}
                      disabled={option.disabled}
                    >
                      {option.content}
                    </SelectItem>,
                  );
                }
                return nodes;
              }, [])
            ) : (
              options.map(option => (
                <SelectItem
                  key={option.internalValue}
                  value={option.internalValue}
                  disabled={option.disabled}
                >
                  {option.content}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
      )}
    </>
  );
}
