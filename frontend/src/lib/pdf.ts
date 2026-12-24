import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import { fmtDate } from './settings';

const line = (doc: jsPDF, y: number) => { doc.setDrawColor(200); doc.line(14, y, 196, y); };

function header(doc: jsPDF, company: string, title: string) {
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(company || 'Company', 14, 18);
  doc.setFontSize(12); doc.text(title, 14, 26);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(110);
  doc.text(`Generated ${new Date().toLocaleString('en-GB')}`, 196, 18, { align: 'right' });
  doc.setTextColor(0); line(doc, 30);
}

function signatures(doc: jsPDF, y: number, left: string, right: string) {
  if (y > 255) { doc.addPage(); y = 40; }
  doc.setFontSize(10);
  doc.line(14, y + 18, 84, y + 18); doc.line(126, y + 18, 196, y + 18);
  doc.text(left, 14, y + 24); doc.text(right, 126, y + 24);
  doc.setFontSize(8); doc.setTextColor(110);
  doc.text('Signature / Date', 14, y + 29); doc.text('Signature / Date', 126, y + 29);
  doc.setTextColor(0);
}

/** Asset handover receipt for one assignment batch (one employee, one or more assets). */
export function handoverReceipt(assignments: any[], s: Record<string, string> = {}, adminName = '') {
  const doc = new jsPDF();
  const e = assignments[0].employee;
  header(doc, s.company_name, 'Asset Handover Receipt');
  doc.setFontSize(10);
  const info: [string, string][] = [['Employee', `${e.name} (${e.empCode})`], ['Department', e.department?.name ?? ''], ['Designation', e.designation ?? ''], ['Email', e.email ?? ''], ['Assignment date', fmtDate(assignments[0].assignedAt)], ['Handed over by', assignments[0].assignedBy?.name ?? adminName]];
  info.forEach(([k, v], i) => { doc.setFont('helvetica', 'bold'); doc.text(k, 14, 38 + i * 6); doc.setFont('helvetica', 'normal'); doc.text(v, 54, 38 + i * 6); });
  autoTable(doc, {
    startY: 78,
    head: [['#', 'Asset ID', 'Asset', 'Serial No', 'Expected return']],
    body: assignments.map((a, i) => [i + 1, a.asset.assetCode, `${a.asset.name}${a.asset.brand ? ` (${a.asset.brand})` : ''}`, a.asset.serialNumber ?? '-', fmtDate(a.expectedReturn)]),
    headStyles: { fillColor: [37, 99, 235] }, styles: { fontSize: 9 },
  });
  let y = (doc as any).lastAutoTable.finalY + 10;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text('Terms and conditions', 14, y);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  const terms = doc.splitTextToSize(s.handover_terms || '', 180);
  doc.text(terms, 14, y + 6);
  y += 6 + terms.length * 4.2 + 6;
  doc.setFontSize(9); doc.text('I acknowledge receiving the above assets in working condition and accept the terms stated above.', 14, y);
  signatures(doc, y + 8, `Employee: ${e.name}`, 'IT / Admin');
  doc.save(`handover-${e.empCode}-${assignments[0].assignedAt.slice(0, 10)}.pdf`);
}

export function clearanceReport(c: any, s: Record<string, string> = {}) {
  const doc = new jsPDF();
  header(doc, s.company_name, 'Employee Asset Clearance Report');
  doc.setFontSize(10);
  const info: [string, string][] = [['Employee', `${c.employee.name} (${c.employee.empCode})`], ['Department', c.employee.department?.name ?? ''], ['Exit type', c.employee.status], ['Exit date', fmtDate(c.exitDate)], ['Clearance status', c.status.replace(/_/g, ' ')], ['Initiated by', c.initiatedBy?.name ?? '']];
  info.forEach(([k, v], i) => { doc.setFont('helvetica', 'bold'); doc.text(k, 14, 38 + i * 6); doc.setFont('helvetica', 'normal'); doc.text(v, 54, 38 + i * 6); });
  autoTable(doc, {
    startY: 78, head: [['Asset ID', 'Asset', 'Serial No', 'Assigned', 'Returned', 'Outcome', 'Received by']],
    body: [
      ...c.returned.map((a: any) => [a.asset.assetCode, a.asset.name, a.asset.serialNumber ?? '-', fmtDate(a.assignedAt), fmtDate(a.returnedAt), (a.return?.outcome ?? '').replace(/_/g, ' '), a.return?.receivedBy?.name ?? '']),
      ...c.pending.map((a: any) => [a.asset.assetCode, a.asset.name, a.asset.serialNumber ?? '-', fmtDate(a.assignedAt), 'NOT RETURNED', 'PENDING', '']),
    ],
    headStyles: { fillColor: [37, 99, 235] }, styles: { fontSize: 8.5 },
  });
  const y = (doc as any).lastAutoTable.finalY + 8;
  doc.setFontSize(10);
  doc.text(c.status === 'FULLY_CLEARED' ? 'All assets have been returned or formally resolved. Employee is cleared.' : `${c.pending.length} asset(s) still pending. Employee is NOT cleared.`, 14, y);
  signatures(doc, y + 8, 'IT Admin', 'HR');
  doc.save(`clearance-${c.employee.empCode}.pdf`);
}

export function tableReport(title: string, columns: { key: string; label: string }[], rows: Record<string, any>[], company = '') {
  const doc = new jsPDF({ orientation: columns.length > 7 ? 'landscape' : 'portrait' });
  header(doc, company, title);
  autoTable(doc, { startY: 34, head: [columns.map((c) => c.label)], body: rows.map((r) => columns.map((c) => String(r[c.key] ?? ''))), headStyles: { fillColor: [37, 99, 235] }, styles: { fontSize: 8 } });
  doc.save(`${title.toLowerCase().replace(/\s+/g, '-')}.pdf`);
}

/** Sheet of QR stickers: 3 columns x 8 rows per A4 page. */
export async function stickerSheet(items: { assetCode: string; name: string; url: string }[]) {
  const doc = new jsPDF();
  const w = 62, h = 34, cols = 3, perPage = 24;
  for (let i = 0; i < items.length; i++) {
    if (i && i % perPage === 0) doc.addPage();
    const n = i % perPage, x = 10 + (n % cols) * (w + 4), y = 10 + Math.floor(n / cols) * (h + 3);
    doc.setDrawColor(150); (doc as any).setLineDash([1, 1], 0); doc.rect(x, y, w, h); (doc as any).setLineDash([], 0);
    doc.setDrawColor(37, 99, 235); doc.setLineWidth(1); doc.line(x, y, x, y + h); doc.setLineWidth(0.2);
    doc.addImage(await QRCode.toDataURL(items[i].url, { margin: 0, width: 240, errorCorrectionLevel: 'M' }), 'PNG', x + 3, y + 3, 28, 28);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(items[i].assetCode, x + 34, y + 12);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
    doc.text(doc.splitTextToSize(items[i].name, w - 36).slice(0, 3), x + 34, y + 17);
  }
  doc.save('qr-stickers.pdf');
}
