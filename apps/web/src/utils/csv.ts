export interface CsvColumn<T> {
  header: string;
  accessor: (row: T) => string | number | boolean | null | undefined;
}

export interface SerializeCsvOptions<T> {
  columns: CsvColumn<T>[];
  rows: T[];
}

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value == null) return "";
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

/**
 * Serializes columns as the header and rows in their input order, using CRLF
 * between records. With no rows, nonempty columns still produce a header-only
 * CSV; with no columns, the header (and a zero-row result) is an empty string.
 */
export function serializeToCsv<T>(options: SerializeCsvOptions<T>): string {
  const { columns, rows } = options;

  const header = columns.map((c) => escapeCsvCell(c.header)).join(",");
  if (rows.length === 0) return header;

  const body = rows.map((row) =>
    columns.map((c) => escapeCsvCell(c.accessor(row))).join(",")
  );

  return [header, ...body].join("\r\n");
}

export interface DownloadCsvOptions {
  filename: string;
  content: string;
}

export function downloadCsv(options: DownloadCsvOptions): boolean {
  const { filename, content } = options;

  if (
    typeof Blob === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return false;
  }

  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  setTimeout(() => URL.revokeObjectURL(url), 100);

  return true;
}
