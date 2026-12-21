"use client"

import * as React from "react"
import { Check, ChevronsUpDown } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"

export type SearchableSelectOption = {
  value: string
  label: string
  searchText?: string
  description?: string
  disabled?: boolean
}

type SearchableSelectProps = {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  options: SearchableSelectOption[]
  placeholder?: string
  searchPlaceholder?: string
  emptyMessage?: string
  className?: string
  disabled?: boolean
  name?: string
  required?: boolean
  id?: string
  "aria-label"?: string
  "aria-invalid"?: boolean | "grammar" | "spelling"
  "aria-describedby"?: string
  "data-testid"?: string
}

export function SearchableSelect({
  value,
  defaultValue,
  onValueChange,
  options,
  placeholder = "Select an option",
  searchPlaceholder = "Search options…",
  emptyMessage = "No options found.",
  className,
  disabled = false,
  name,
  required = false,
  id,
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
  "data-testid": testId,
}: SearchableSelectProps) {
  const [open, setOpen] = React.useState(false)
  const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue ?? "")
  const selectedValue = value ?? uncontrolledValue
  const selected = options.find(option => option.value === selectedValue)

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-label={ariaLabel}
            aria-invalid={ariaInvalid}
            aria-describedby={ariaDescribedBy}
            aria-required={required || undefined}
            aria-expanded={open}
            data-testid={testId}
            disabled={disabled}
            title={selected?.label ?? placeholder}
            className={cn("w-full justify-between gap-2 font-normal", className)}
          >
            <span className="min-w-0 truncate text-left">{selected?.label ?? placeholder}</span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-max min-w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-2rem)] p-0"
        >
          <Command className="w-full">
            <CommandInput placeholder={searchPlaceholder} aria-label={searchPlaceholder} autoComplete="off" />
            <CommandList>
              <CommandEmpty>{emptyMessage}</CommandEmpty>
              <CommandGroup>
                {options.map(option => (
                  <CommandItem
                    key={option.value}
                    value={`${option.label} ${option.value} ${option.searchText ?? ""}`}
                    disabled={option.disabled}
                    onSelect={() => {
                      if (value === undefined) setUncontrolledValue(option.value)
                      onValueChange?.(option.value)
                      setOpen(false)
                    }}
                  >
                    <Check className={cn("mr-2 h-4 w-4", selectedValue === option.value ? "opacity-100" : "opacity-0")} aria-hidden="true" />
                    <span className="min-w-0 flex-1 whitespace-normal break-words">
                      {option.description && <span className="block text-xs text-muted-foreground">{option.description}</span>}
                      {option.label}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {name && (
        <select
          aria-hidden="true"
          hidden
          className="hidden"
          disabled={disabled}
          name={name}
          tabIndex={-1}
          value={selectedValue}
          onChange={() => undefined}
        >
          <option value="" />
          {options.map(option => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
        </select>
      )}
    </>
  )
}
