// The two text streams and cross-reference table occupy separate ranges.
// Keep it ASCII so string offsets equal file offsets.
export function rangedPdf(padding = 1024 * 1024) {
  let pdf = '%PDF-1.7\n'
  const offsets = [0]
  function object(id, content) {
    offsets[id] = pdf.length
    pdf += id + ' 0 obj\n' + content + '\nendobj\n'
  }
  function stream(id, source) {
    object(id, '<< /Length ' + source.length + ' >>\nstream\n' + source + '\nendstream')
  }
  object(1, '<< /Type /Catalog /Pages 2 0 R >>')
  object(2, '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>')
  for (const id of [3, 4]) {
    object(
      id,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 400]
      /Resources << /Font << /F1 5 0 R >> >> /Contents ${id + 3} 0 R >>`,
    )
  }
  object(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  stream(6, 'BT /F1 14 Tf 18 300 Td (The airport is quiet.) Tj ET')
  stream(8, ' '.repeat(padding))
  stream(7, 'BT /F1 14 Tf 18 300 Td (I made it in time for the train.) Tj ET')
  stream(9, ' '.repeat(padding))
  const start = pdf.length
  pdf += 'xref\n0 10\n0000000000 65535 f \n'
  for (const offset of offsets.slice(1)) pdf += String(offset).padStart(10, '0') + ' 00000 n \n'
  return Buffer.from(pdf + 'trailer\n<< /Size 10 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n')
}
