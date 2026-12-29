import { zipSync, strToU8 } from 'fflate'
type Row = (string | number)[]
function download(blob: Blob, name: string) {
    const a = document.createElement('a')
    a.download = name
    const url = URL.createObjectURL(blob)
    a.href = url
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
}
const esc = (v: string) =>
    v
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        // eslint-disable-next-line no-control-regex -- Strip control characters forbidden in XML 1.0.
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
export async function report(kind: string, rows: Row[], title: string) {
    const filename = 'Rewards-' + new Date().toISOString().slice(0, 10)
    if (kind === 'CSV') {
        const text = rows
            .map(row =>
                row
                    .map(
                        v =>
                            '"' +
                            (typeof v === 'string' && /^\s*[=+@-]/.test(v) ? "'" : '') +
                            String(v).replaceAll('"', '""') +
                            '"'
                    )
                    .join(',')
            )
            .join('\r\n')
        return download(new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' }), filename + '.csv')
    }
    if (kind === 'Excel') {
        const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
        const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
        const types = 'application/vnd.openxmlformats-officedocument.spreadsheetml.'
        const relation = (key: string, target: string) =>
            strToU8(
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' +
                    rel +
                    '/' +
                    key +
                    '" Target="' +
                    target +
                    '"/></Relationships>'
            )
        const data = rows
            .map(
                (row, i) =>
                    '<row r="' +
                    (i + 1) +
                    '">' +
                    row
                        .map(v =>
                            typeof v === 'number'
                                ? '<c><v>' + v + '</v></c>'
                                : '<c t="inlineStr"><is><t>' + esc(v) + '</t></is></c>'
                        )
                        .join('') +
                    '</row>'
            )
            .join('')
        const file = zipSync({
            '[Content_Types].xml': strToU8(
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="' +
                    types +
                    'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="' +
                    types +
                    'worksheet+xml"/></Types>'
            ),
            '_rels/.rels': relation('officeDocument', 'xl/workbook.xml'),
            'xl/workbook.xml': strToU8(
                '<workbook xmlns="' +
                    main +
                    '" xmlns:r="' +
                    rel +
                    '"><sheets><sheet name="Rewards" sheetId="1" r:id="rId1"/></sheets></workbook>'
            ),
            'xl/_rels/workbook.xml.rels': relation('worksheet', 'worksheets/sheet1.xml'),
            'xl/worksheets/sheet1.xml': strToU8(
                '<worksheet xmlns="' +
                    main +
                    '"><cols><col min="1" max="16" width="28" customWidth="1"/></cols><sheetData>' +
                    data +
                    '</sheetData></worksheet>'
            )
        })
        return download(new Blob([new Uint8Array(file)], { type: types + 'sheet' }), filename + '.xlsx')
    }
    if (kind === 'PDF') {
        const { jsPDF } = await import('jspdf')
        const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' })
        await document.fonts.ready
        const canvas = document.createElement('canvas')
        canvas.width = 1684
        canvas.height = 1190
        const c = canvas.getContext('2d')!
        for (let offset = 1; offset <= Math.max(rows.length - 1, 1); offset += 21) {
            if (offset > 1) pdf.addPage()
            c.fillStyle = '#fff'
            c.fillRect(0, 0, 1684, 1190)
            c.fillStyle = '#242040'
            c.font = 'bold 37px Inter Variable, sans-serif'
            c.fillText('Rewards OS   /   ' + title, 50, 78)
            c.font = '20px Inter Variable, sans-serif'
            c.fillText(String(pdf.getNumberOfPages()), 1580, 78)
            const items = [rows[0], ...rows.slice(offset, offset + 21)]
            items.forEach((row, i) => {
                const y = 120 + i * 46
                c.fillStyle = i === 0 ? '#624cc4' : i % 2 ? '#f4f4fb' : '#fff'
                c.fillRect(50, y, 1584, 46)
                c.fillStyle = i === 0 ? '#fff' : '#16162b'
                const width = 1584 / row.length
                row.forEach((v, j) => c.fillText(String(v), 60 + j * width, y + 31, width - 18))
            })
            pdf.addImage(canvas, 'JPEG', 0, 0, 842, 595)
        }
        pdf.save(filename + '.pdf')
    }
}
