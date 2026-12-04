/** Synthetic reader output for the isolated local acceptance runtime only. */
export function localPropertyReaderFixture(buffer: Buffer, filename: string) {
  if (process.env.NODE_ENV === "production" || process.env.BROKER_DESK_LOCAL_RUNTIME !== "1") return null;
  const text = buffer.toString("utf8");
  const second = filename.endsWith("-b.pdf");
  if (process.env.BROKER_DESK_READER_FIXTURE === "report1120"
    && /^report1120-synthetic-[ab]\.pdf$/.test(filename)
    && text.includes("BROKER_DESK_REPORT1120_SYNTHETIC")) {
    return [
      // Keep the old profile keys in this fixture to prove backward
      // compatibility with reader output produced before the C3 catalog.
      { fieldKey: "property.name", value: "架空テストマンション", uncertainty: "clear" as const, pageNumber: 1, sourceText: "物件名 架空テストマンション" },
      { fieldKey: "property.sizeSqm", value: second ? "26.3" : "23.47", uncertainty: "clear" as const, pageNumber: 3, sourceText: `専有面積 ${second ? "26.3" : "23.47"}㎡` },
      ...(!second ? [{ fieldKey: "property.postalCode", value: "8130017", uncertainty: "clear" as const, pageNumber: 2, sourceText: "郵便番号 8130017" }] : []),
    ];
  }
  if (process.env.BROKER_DESK_READER_FIXTURE === "c3-1204"
    && /^c3-1204-synthetic-[ab]\.pdf$/.test(filename)
    && text.includes("BROKER_DESK_C3_1204_SYNTHETIC")) {
    const wallCore = second ? "26.30" : "42.10";
    const registry = second ? "24.80" : "39.80";
    return [
      { fieldKey: "c3_001", value: "C3合成レジデンス", uncertainty: "clear" as const, pageNumber: 1, sourceText: "物件名 C3合成レジデンス", subjectKey: "property-1", subjectLabel: "物件" },
      { fieldKey: "c3_016", value: wallCore, uncertainty: "clear" as const, pageNumber: 3, sourceText: `床面積（壁芯） ${wallCore}㎡`, subjectKey: "property-1", subjectLabel: "物件" },
      { fieldKey: "c3_017", value: registry, uncertainty: "clear" as const, pageNumber: 3, sourceText: `床面積（登記簿） ${registry}㎡`, subjectKey: "property-1", subjectLabel: "物件" },
    ];
  }
  return null;
}
