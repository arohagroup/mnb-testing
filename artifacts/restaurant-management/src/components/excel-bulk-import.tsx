import { useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type ExcelImportColumn = {
  key: string;
  header: string;
  required?: boolean;
  hint?: string;
};

export type ExcelImportRow = {
  rowNumber: number;
  values: Record<string, unknown>;
};

export type ExcelImportCandidate<T> = {
  label: string;
  sourceRows: number[];
  data?: T;
  errors: string[];
  preview?: Record<string, string | number>;
};

type ImportResult = {
  label: string;
  sourceRows: number[];
  error?: string;
};

type ExcelBulkImportProps<T> = {
  title: string;
  description: string;
  filename: string;
  disabled?: boolean;
  buttonClassName?: string;
  columns: ExcelImportColumn[];
  exampleRows: Record<string, string | number>[];
  notice?: string;
  confirmationText?: string;
  buildCandidates: (rows: ExcelImportRow[]) => ExcelImportCandidate<T>[];
  onImport: (data: T) => Promise<unknown>;
  onComplete: () => void | Promise<void>;
};

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = 200;
const DISPLAY_LIMIT = 12;

function cellIsEmpty(value: unknown) {
  return value === null || value === undefined || (typeof value === "string" && !value.trim());
}

function displayValue(value: unknown) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (value === null || value === undefined) return "";
  return String(value);
}

export function ExcelBulkImport<T>({
  title,
  description,
  filename,
  disabled = false,
  buttonClassName,
  columns,
  exampleRows,
  notice,
  confirmationText,
  buildCandidates,
  onImport,
  onComplete,
}: ExcelBulkImportProps<T>) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [fileName, setFileName] = useState("");
  const [candidates, setCandidates] = useState<ExcelImportCandidate<T>[]>([]);
  const [fileError, setFileError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [importing, setImporting] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<ImportResult[]>([]);
  const validCandidates = useMemo(
    () => candidates.filter(candidate => candidate.errors.length === 0 && candidate.data !== undefined),
    [candidates],
  );
  const blockedCount = candidates.length - validCandidates.length;

  const reset = () => {
    setFileName("");
    setCandidates([]);
    setFileError("");
    setConfirmed(false);
    setImporting(false);
    setAttempted(false);
    setProgress(0);
    setResults([]);
    if (inputRef.current) inputRef.current.value = "";
  };

  const downloadTemplate = () => {
    const importSheet = XLSX.utils.aoa_to_sheet([
      columns.map(column => column.header),
      ...exampleRows.map(row => columns.map(column => row[column.key] ?? "")),
    ]);
    importSheet["!cols"] = columns.map(column => ({ wch: Math.min(Math.max(column.header.length + 4, 16), 34) }));
    const instructionRows: (string | number)[][] = [
      ["Instructions", title],
      ["1", "Use the Import sheet and keep the column headers unchanged."],
      ["2", `Fill one record per row unless the sheet instructions show a group field. Maximum ${MAX_ROWS} non-empty rows per upload.`],
      ["3", "Dates should use YYYY-MM-DD. Do not include totals or statuses unless a column is provided."],
      ...columns.map(column => [column.header, `${column.required ? "Required. " : "Optional. "}${column.hint ?? ""}`]),
    ];
    const instructions = XLSX.utils.aoa_to_sheet(instructionRows);
    instructions["!cols"] = [{ wch: 24 }, { wch: 100 }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, importSheet, "Import");
    XLSX.utils.book_append_sheet(workbook, instructions, "Instructions");
    XLSX.writeFile(workbook, `${filename}.xlsx`);
  };

  const readFile = async (file: File) => {
    reset();
    setFileName(file.name);
    if (file.size > MAX_FILE_BYTES) {
      setFileError("This file is larger than 10 MB. Split it into smaller files and try again.");
      return;
    }
    try {
      const workbook = XLSX.read(new Uint8Array(await file.arrayBuffer()), {
        type: "array",
        cellDates: true,
      });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!firstSheet) throw new Error("The workbook has no worksheets.");
      const grid = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
        header: 1,
        raw: true,
        defval: "",
        blankrows: true,
      });
      if (grid.length < 2) throw new Error("The first sheet needs a header row and at least one data row.");
      const headers = (grid[0] ?? []).map(value => displayValue(value).trim());
      const headerIndexes = new Map<string, number>();
      headers.forEach((header, index) => {
        const key = header.toLocaleLowerCase();
        if (key && !headerIndexes.has(key)) headerIndexes.set(key, index);
      });
      const missing = columns
        .filter(column => column.required && !headerIndexes.has(column.header.toLocaleLowerCase()))
        .map(column => column.header);
      if (missing.length) {
        throw new Error(`Required columns are missing: ${missing.join(", ")}. Download the sample sheet for the correct headers.`);
      }

      const dataRows: ExcelImportRow[] = [];
      for (let index = 1; index < grid.length; index += 1) {
        const cells = grid[index] ?? [];
        if (cells.every(cellIsEmpty)) continue;
        const values: Record<string, unknown> = {};
        for (const column of columns) {
          const cellIndex = headerIndexes.get(column.header.toLocaleLowerCase());
          values[column.key] = cellIndex === undefined ? "" : (cells[cellIndex] ?? "");
        }
        dataRows.push({ rowNumber: index + 1, values });
      }
      if (!dataRows.length) throw new Error("No non-empty data rows were found.");
      if (dataRows.length > MAX_ROWS) {
        throw new Error(`This sheet has ${dataRows.length} non-empty rows. The limit is ${MAX_ROWS} rows per upload.`);
      }
      const parsed = buildCandidates(dataRows);
      if (!parsed.length) throw new Error("No importable records were found in the first sheet.");
      setCandidates(parsed);
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "The workbook could not be read.");
    }
  };

  const handleImport = async () => {
    if (!validCandidates.length || importing || attempted || (confirmationText && !confirmed)) return;
    setImporting(true);
    setAttempted(true);
    const completed: ImportResult[] = [];
    let successes = 0;
    for (let index = 0; index < validCandidates.length; index += 1) {
      const candidate = validCandidates[index];
      setProgress(index + 1);
      try {
        await onImport(candidate.data as T);
        completed.push({ label: candidate.label, sourceRows: candidate.sourceRows });
        successes += 1;
      } catch (error) {
        completed.push({
          label: candidate.label,
          sourceRows: candidate.sourceRows,
          error: error instanceof Error ? error.message : "The server rejected this record.",
        });
      }
      setResults([...completed]);
    }
    setImporting(false);
    if (successes) await onComplete();
  };

  const previewColumns = useMemo(() => {
    const result: string[] = [];
    for (const candidate of candidates) {
      for (const key of Object.keys(candidate.preview ?? {})) {
        if (!result.includes(key)) result.push(key);
        if (result.length >= 4) return result;
      }
    }
    return result;
  }, [candidates]);

  return (
    <>
      <Button
        variant="outline"
        className={`rounded-xl gap-2 ${buttonClassName ?? ""}`}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <FileSpreadsheet className="h-4 w-4" />
        Import Excel/CSV
      </Button>
      <Dialog
        open={open}
        onOpenChange={next => {
          if (importing) return;
          setOpen(next);
          if (!next) reset();
        }}
      >
        <DialogContent className="sm:max-w-[860px] max-h-[90vh] overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription info>{description}</DialogDescription>
          </DialogHeader>

          {notice && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
              {notice}
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Button variant="outline" className="rounded-xl gap-2" onClick={downloadTemplate}>
              <Download className="h-4 w-4" />
              Download Sample Excel Sheet
            </Button>
            <Button
              type="button"
              variant="outline"
              className="rounded-xl gap-2"
              data-testid="button-choose-excel-file"
              onClick={() => inputRef.current?.click()}
            >
              <Upload className="h-4 w-4" />
              Choose Excel or CSV File
            </Button>
            <input
              ref={inputRef}
              className="sr-only"
              type="file"
              accept=".xlsx,.xls,.csv"
              aria-label="Choose an Excel or CSV file"
              data-testid="input-excel-file"
              tabIndex={-1}
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                if (file) void readFile(file);
              }}
            />
          </div>
          {fileName && <p className="text-xs text-muted-foreground">Selected: {fileName}</p>}
          {fileError && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{fileError}</p>}

          {candidates.length > 0 && (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="font-semibold">{validCandidates.length} ready to import</span>
                <span className={blockedCount ? "text-destructive" : "text-muted-foreground"}>{blockedCount} blocked</span>
                <span className="text-muted-foreground">{candidates.length} records from {new Set(candidates.flatMap(c => c.sourceRows)).size} sheet rows</span>
              </div>
              {blockedCount > 0 && (
                <p className="text-xs text-muted-foreground">Blocked records will be skipped. Correct the listed problems in Excel and upload again.</p>
              )}
              <div className="native-table-scroll overflow-x-auto rounded-xl border">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Record</th>
                      <th className="px-3 py-2 font-semibold">Excel rows</th>
                      {previewColumns.map(column => <th key={column} className="px-3 py-2 font-semibold">{column}</th>)}
                      <th className="px-3 py-2 font-semibold">Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {candidates.slice(0, DISPLAY_LIMIT).map((candidate, index) => (
                      <tr key={`${candidate.label}-${index}`} className={candidate.errors.length ? "bg-destructive/5" : ""}>
                        <td className="max-w-40 truncate px-3 py-2 font-medium">{candidate.label}</td>
                        <td className="px-3 py-2 text-muted-foreground">{candidate.sourceRows.join(", ")}</td>
                        {previewColumns.map(column => <td key={column} className="max-w-36 truncate px-3 py-2">{candidate.preview?.[column] ?? "—"}</td>)}
                        <td className="min-w-48 px-3 py-2">
                          {candidate.errors.length
                            ? <ul className="list-disc space-y-0.5 pl-4 text-destructive">{candidate.errors.map((error, errorIndex) => <li key={errorIndex}>{error}</li>)}</ul>
                            : <span className="text-emerald-700 dark:text-emerald-400">Ready</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {candidates.length > DISPLAY_LIMIT && (
                <p className="text-xs text-muted-foreground">Showing the first {DISPLAY_LIMIT} of {candidates.length} records. All rows are validated before import.</p>
              )}
            </section>
          )}

          {confirmationText && (
            <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={importing}
                onChange={event => setConfirmed(event.target.checked)}
                className="mt-0.5"
              />
              <span>{confirmationText}</span>
            </label>
          )}

          {importing && (
            <p role="status" className="text-sm text-muted-foreground">
              Importing record {progress} of {validCandidates.length}… Keep this dialog open.
            </p>
          )}
          {results.length > 0 && (
            <div className="space-y-2 rounded-xl border p-3">
              <p className="text-sm font-semibold">Import results</p>
              <ul className="max-h-36 space-y-1 overflow-y-auto text-xs">
                {results.map((result, index) => (
                  <li key={`${result.label}-${index}`} className={result.error ? "text-destructive" : "text-emerald-700 dark:text-emerald-400"}>
                    {result.error ? "Failed" : "Created"} · {result.label} · Excel row{result.sourceRows.length === 1 ? "" : "s"} {result.sourceRows.join(", ")}
                    {result.error ? ` — ${result.error}` : ""}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                {results.filter(result => !result.error).length} created, {results.filter(result => result.error).length} failed.
                Successful rows are saved and will not be automatically rolled back.
              </p>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button variant="outline" className="rounded-xl" disabled={importing} onClick={() => {
              setOpen(false);
              reset();
            }}>
              {attempted ? "Close" : "Cancel"}
            </Button>
            {!attempted && (
              <Button
                className="rounded-xl gap-2"
                disabled={!validCandidates.length || importing || (!!confirmationText && !confirmed)}
                onClick={() => void handleImport()}
              >
                <FileSpreadsheet className="h-4 w-4" />
                Import {validCandidates.length} {validCandidates.length === 1 ? "record" : "records"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}