import { describe, expect, it } from "vitest";
import { serializeToCsv } from "./csv";

describe("serializeToCsv", () => {
  it("serializes ordinary headers when there are no rows", () => {
    const csv = serializeToCsv<{ name: string; score: number }>({
      columns: [
        { header: "Name", accessor: (row: { name: string }) => row.name },
        { header: "Score", accessor: (row: { score: number }) => row.score },
      ],
      rows: [],
    });

    expect(csv).toBe("Name,Score");
  });

  it("escapes quoted headers when there are no rows", () => {
    const csv = serializeToCsv({
      columns: [
        {
          header: 'Name, "alias"',
          accessor: (row: { name: string }) => row.name,
        },
      ],
      rows: [],
    });

    expect(csv).toBe('"Name, ""alias"""');
  });

  it("serializes zero columns as an empty string when there are no rows", () => {
    expect(serializeToCsv({ columns: [], rows: [] })).toBe("");
  });

  it("preserves row order and CRLF record separators", () => {
    const csv = serializeToCsv<{ name: string; score: number }>({
      columns: [
        { header: "Name", accessor: (row: { name: string }) => row.name },
        { header: "Score", accessor: (row: { score: number }) => row.score },
      ],
      rows: [
        { name: "Ada", score: 10 },
        { name: "Grace", score: 20 },
      ],
    });

    expect(csv).toBe("Name,Score\r\nAda,10\r\nGrace,20");
  });
});
