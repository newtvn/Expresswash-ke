/** A report as plain rows, so the screen, the PDF and the spreadsheet always agree. */
export interface Report {
  title: string; business: string; slug: string; dates: string; closed: string;
  sections: { title: string; columns: string[]; rows: (string | number)[][]; total?: (string | number)[] }[];
}
const fileName = (report: Report) => `${report.title} ${report.business} ${report.dates}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '');
const figures = new Intl.NumberFormat('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const text = (value: string | number) => (typeof value === 'number' ? (value < 0 ? `(${figures.format(-value)})` : figures.format(value)) : value);

export async function downloadPdf(report: Report) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf = new jsPDF();
  // A page for one business carries its logo and colour; one for both carries the two logos.
  const brands = report.slug === 'all' ? ['expresswash', 'goalhub'] : [report.slug];
  const [red, green, blue] = { expresswash: [0, 122, 244], goalhub: [30, 91, 69] }[report.slug] ?? [26, 26, 26];
  pdf.setFillColor(red, green, blue).rect(0, 0, 210, 4, 'F');
  await Promise.all(brands.map(async (slug, index) => {
    const image = new Image();
    image.src = `/brand/${slug}.png`;
    // A report still downloads when a logo cannot be read.
    await image.decode().then(() => pdf.addImage(image, 'PNG', 184 - index * 15, 11, 12, 12), () => undefined);
  }));
  pdf.setFontSize(16).text(report.title, 14, 18);
  pdf.setFontSize(10).text([report.business, report.dates, report.closed, 'Kenya shillings'], 14, 25);
  let y = 47;
  for (const section of report.sections) {
    autoTable(pdf, {
      startY: y, theme: 'plain', styles: { fontSize: 9, cellPadding: 1.8, lineColor: 220, lineWidth: { bottom: 0.1 } }, headStyles: { fillColor: 240, textColor: 20 }, footStyles: { fontStyle: 'bold', textColor: 20 },
      head: [[section.title, ...section.columns.slice(1)]], body: section.rows.map((row) => row.map(text)), foot: section.total && [section.total.map(text)], showFoot: 'lastPage',
      didParseCell: ({ cell, column }) => {
        const sample = (section.total ?? section.rows[0])?.[column.index];
        if (typeof sample === 'number') cell.styles.halign = 'right';
      },
    });
    y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  }
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) pdf.setPage(page).setFontSize(8).text(`Page ${page} of ${pages}`, 196, 290, { align: 'right' });
  pdf.save(`${fileName(report)}.pdf`);
}

export async function downloadExcel(report: Report) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const cell = (value: string | number, bold = false) => (typeof value === 'number'
    ? { value, type: Number, format: '#,##0.00;(#,##0.00)', fontWeight: bold ? 'bold' as const : undefined }
    : { value, type: String, fontWeight: bold ? 'bold' as const : undefined });
  const rows = [
    [cell(report.title, true)], [cell(report.business)], [cell(report.dates)], [cell(report.closed)], [],
    ...report.sections.flatMap((section) => [
      [section.title, ...section.columns.slice(1)].map((value) => cell(value, true)),
      ...section.rows.map((row) => row.map((value) => cell(value))),
      ...(section.total ? [section.total.map((value) => cell(value, true))] : []), [],
    ]),
  ];
  await writeExcelFile(rows, { columns: [{ width: 42 }, { width: 24 }, { width: 18 }, { width: 18 }, { width: 18 }] }).toFile(`${fileName(report)}.xlsx`);
}
