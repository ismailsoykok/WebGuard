const express = require("express");
const router = express.Router();
const Scan = require("../models/Scan");
const authMiddleware = require("../middleware/authMiddleware");
const PDFDocument = require("pdfkit");

// Tüm route'lar için authentication gerekli
router.use(authMiddleware);

/**
 * GET /scans
 * Kullanıcının tüm taramalarını listeler (pagination destekli)
 */
router.get("/", async (req, res) => {
    try {
        const userId = req.user.id;
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const skip = (page - 1) * limit;

        const [scans, total] = await Promise.all([
            Scan.find({ user: userId })
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            Scan.countDocuments({ user: userId })
        ]);

        // Her tarama için özet bilgi oluştur
        const scanSummaries = scans.map(scan => {
            const scanTypes = Object.keys(scan.results || {});
            let riskScore = 0;
            let hasVulnerability = false;

            // Risk skorunu hesapla
            if (scan.aiResult) {
                for (const type of scanTypes) {
                    if (scan.aiResult[type]?.riskScore) {
                        riskScore = Math.max(riskScore, scan.aiResult[type].riskScore);
                    }
                }
            }

            // Vulnerability kontrolü
            for (const type of scanTypes) {
                const result = scan.results[type];
                if (type === "SQLi" && result?.vulnerable) hasVulnerability = true;
                if (type === "XSS" && (result?.reflected || result?.stored)) hasVulnerability = true;
            }

            return {
                _id: scan._id,
                url: scan.url,
                scanTypes,
                riskScore,
                hasVulnerability,
                hasAiAnalysis: !!scan.aiResult && Object.keys(scan.aiResult).length > 0,
                createdAt: scan.createdAt
            };
        });

        res.json({
            scans: scanSummaries,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit)
            }
        });
    } catch (error) {
        console.error("Scan list error:", error);
        res.status(500).json({ error: "Taramalar yüklenirken hata oluştu." });
    }
});

/**
 * GET /scans/:id
 * Tek tarama detayı
 */
router.get("/:id", async (req, res) => {
    try {
        const userId = req.user.id;
        const scanId = req.params.id;

        const scan = await Scan.findOne({ _id: scanId, user: userId }).lean();

        if (!scan) {
            return res.status(404).json({ error: "Tarama bulunamadı veya erişim yetkiniz yok." });
        }

        res.json(scan);
    } catch (error) {
        console.error("Scan detail error:", error);
        res.status(500).json({ error: "Tarama detayı yüklenirken hata oluştu." });
    }
});

/**
 * GET /scans/:id/report
 * PDF veya HTML rapor oluşturur
 * Query params: format=pdf|html (default: html)
 */
router.get("/:id/report", async (req, res) => {
    try {
        const userId = req.user.id;
        const scanId = req.params.id;
        const format = req.query.format || "html";

        const scan = await Scan.findOne({ _id: scanId, user: userId }).lean();

        if (!scan) {
            return res.status(404).json({ error: "Tarama bulunamadı veya erişim yetkiniz yok." });
        }

        if (format === "pdf") {
            // PDF rapor oluştur - Dashboard Style
            const doc = new PDFDocument({
                margin: 40,
                size: 'A4',
                bufferPages: true
            });

            res.setHeader("Content-Type", "application/pdf");
            res.setHeader("Content-Disposition", `attachment; filename=scan-report-${scanId}.pdf`);

            doc.pipe(res);

            const pageWidth = doc.page.width - 80;
            const scanTypes = Object.keys(scan.results || {});

            // Renk paletleri
            const colors = {
                primary: '#3b82f6',
                secondary: '#8b5cf6',
                success: '#22c55e',
                warning: '#eab308',
                danger: '#ef4444',
                orange: '#f97316',
                dark: '#1e293b',
                light: '#f1f5f9',
                muted: '#64748b'
            };

            // Risk skorunu hesapla
            let maxRiskScore = 0;
            if (scan.aiResult) {
                for (const type of scanTypes) {
                    if (scan.aiResult[type]?.riskScore) {
                        maxRiskScore = Math.max(maxRiskScore, scan.aiResult[type].riskScore);
                    }
                }
            }

            const getRiskColor = (score) => {
                if (score >= 90) return colors.danger;
                if (score >= 70) return colors.orange;
                if (score >= 40) return colors.warning;
                return colors.success;
            };

            const getRiskLabel = (score) => {
                if (score >= 90) return 'KRİTİK';
                if (score >= 70) return 'YÜKSEK';
                if (score >= 40) return 'ORTA';
                return 'DÜŞÜK';
            };

            // ============ HEADER SECTION ============
            // Gradient header background
            const headerHeight = 120;
            doc.save();
            doc.rect(0, 0, doc.page.width, headerHeight).fill(colors.dark);

            // Accent line
            doc.rect(0, headerHeight - 4, doc.page.width, 4).fill(colors.primary);
            doc.restore();

            // Header title
            doc.fontSize(28).font('Helvetica-Bold').fillColor('#ffffff')
                .text('WebGuard', 40, 35, { continued: true })
                .fillColor(colors.primary).text(' Güvenlik Raporu');

            doc.fontSize(11).fillColor('#94a3b8')
                .text('Otomatik Güvenlik Tarama Sonuçları', 40, 70);

            // Date badge
            doc.fontSize(9).fillColor('#64748b')
                .text(new Date(scan.createdAt).toLocaleString('tr-TR'), 40, 90);

            doc.moveDown(4);
            let yPos = headerHeight + 30;

            // ============ INFO CARDS ROW ============
            const cardWidth = (pageWidth - 20) / 3;
            const cardHeight = 60;

            // URL Card
            doc.roundedRect(40, yPos, cardWidth, cardHeight, 8).fill('#f8fafc').stroke('#e2e8f0');
            doc.fontSize(8).fillColor(colors.muted).text('HEDEF URL', 50, yPos + 10);
            doc.fontSize(10).fillColor(colors.dark).text(scan.url.substring(0, 35) + (scan.url.length > 35 ? '...' : ''), 50, yPos + 25, { width: cardWidth - 20 });

            // Scan Types Card
            doc.roundedRect(40 + cardWidth + 10, yPos, cardWidth, cardHeight, 8).fill('#f8fafc').stroke('#e2e8f0');
            doc.fontSize(8).fillColor(colors.muted).text('TARAMA TÜRLERİ', 50 + cardWidth + 10, yPos + 10);
            doc.fontSize(10).fillColor(colors.dark).text(scanTypes.join(', '), 50 + cardWidth + 10, yPos + 25);

            // Risk Score Card
            const riskColor = getRiskColor(maxRiskScore);
            doc.roundedRect(40 + (cardWidth + 10) * 2, yPos, cardWidth, cardHeight, 8).fill('#f8fafc').stroke('#e2e8f0');
            doc.fontSize(8).fillColor(colors.muted).text('RİSK SEVİYESİ', 50 + (cardWidth + 10) * 2, yPos + 10);
            doc.fontSize(18).font('Helvetica-Bold').fillColor(riskColor)
                .text(`${maxRiskScore}/100`, 50 + (cardWidth + 10) * 2, yPos + 25, { continued: true })
                .fontSize(10).font('Helvetica').text(` ${getRiskLabel(maxRiskScore)}`);

            yPos += cardHeight + 25;

            // ============ RISK METER ============
            doc.roundedRect(40, yPos, pageWidth, 30, 6).fill('#e2e8f0');
            const meterWidth = (maxRiskScore / 100) * pageWidth;
            doc.roundedRect(40, yPos, meterWidth, 30, 6).fill(riskColor);
            doc.fontSize(10).font('Helvetica-Bold').fillColor('#ffffff')
                .text(`Risk: ${maxRiskScore}%`, 50, yPos + 9);

            yPos += 50;

            // ============ SCAN RESULTS ============
            for (const type of scanTypes) {
                const result = scan.results[type];
                const aiResult = scan.aiResult?.[type];
                const typeRiskScore = aiResult?.riskScore || 0;
                const typeRiskColor = getRiskColor(typeRiskScore);

                // Check if we need a new page
                if (yPos > doc.page.height - 200) {
                    doc.addPage();
                    yPos = 40;
                }

                // Section header with icon color
                let iconColor = colors.primary;
                if (type === 'SQLi') iconColor = colors.danger;
                else if (type === 'XSS') iconColor = colors.secondary;
                else if (type === 'Crawler') iconColor = colors.success;
                else if (type === 'Nmap') iconColor = '#06b6d4';

                // Section card
                doc.roundedRect(40, yPos, pageWidth, 20, 4).fill(iconColor);
                doc.fontSize(12).font('Helvetica-Bold').fillColor('#ffffff')
                    .text(`${type} Tarama Sonuçları`, 50, yPos + 5);

                yPos += 25;

                // Results content
                if (type === 'SQLi') {
                    const isVulnerable = result?.vulnerable;
                    const statusColor = isVulnerable ? colors.danger : colors.success;
                    const statusText = isVulnerable ? '⚠ ZAFIYET TESPIT EDILDI' : '✓ ZAFIYET BULUNAMADI';

                    doc.roundedRect(40, yPos, pageWidth, 35, 6).fill(isVulnerable ? '#fef2f2' : '#f0fdf4').stroke(statusColor);
                    doc.fontSize(11).font('Helvetica-Bold').fillColor(statusColor).text(statusText, 50, yPos + 12);
                    yPos += 45;

                    if (result?.findings && result.findings.length > 0) {
                        doc.fontSize(10).font('Helvetica-Bold').fillColor(colors.dark).text('Bulgular:', 40, yPos);
                        yPos += 15;
                        result.findings.forEach((f, i) => {
                            doc.fontSize(9).font('Helvetica').fillColor(colors.muted)
                                .text(`${i + 1}. ${f.type}: ${f.parameter || f.note || '-'}`, 50, yPos);
                            yPos += 12;
                        });
                        yPos += 5;
                    }
                } else if (type === 'XSS') {
                    // XSS Status boxes
                    const halfWidth = (pageWidth - 10) / 2;

                    // Reflected XSS
                    const reflectedColor = result?.reflected ? colors.orange : colors.success;
                    doc.roundedRect(40, yPos, halfWidth, 40, 6).fill(result?.reflected ? '#fff7ed' : '#f0fdf4').stroke(reflectedColor);
                    doc.fontSize(8).fillColor(colors.muted).text('REFLECTED XSS', 50, yPos + 8);
                    doc.fontSize(11).font('Helvetica-Bold').fillColor(reflectedColor)
                        .text(result?.reflected ? 'BULUNDU' : 'TEMİZ', 50, yPos + 22);

                    // Stored XSS
                    const storedColor = result?.stored ? colors.danger : colors.success;
                    doc.roundedRect(40 + halfWidth + 10, yPos, halfWidth, 40, 6).fill(result?.stored ? '#fef2f2' : '#f0fdf4').stroke(storedColor);
                    doc.fontSize(8).fillColor(colors.muted).text('STORED XSS', 50 + halfWidth + 10, yPos + 8);
                    doc.fontSize(11).font('Helvetica-Bold').fillColor(storedColor)
                        .text(result?.stored ? 'BULUNDU' : 'TEMİZ', 50 + halfWidth + 10, yPos + 22);

                    yPos += 50;

                    // Vulnerable payloads
                    if (result?.perPayload) {
                        const vulnPayloads = result.perPayload.filter(p => p.reflected || p.stored);
                        if (vulnPayloads.length > 0) {
                            doc.fontSize(10).font('Helvetica-Bold').fillColor(colors.dark).text('Zafiyetli Payloadlar:', 40, yPos);
                            yPos += 15;
                            vulnPayloads.slice(0, 3).forEach((p) => {
                                doc.roundedRect(40, yPos, pageWidth, 20, 4).fill('#1e293b');
                                doc.fontSize(8).font('Courier').fillColor('#94a3b8')
                                    .text(p.payload.substring(0, 70) + (p.payload.length > 70 ? '...' : ''), 50, yPos + 6);
                                yPos += 25;
                            });
                        }
                    }
                }

                // AI Analysis section
                if (aiResult) {
                    if (yPos > doc.page.height - 150) {
                        doc.addPage();
                        yPos = 40;
                    }

                    doc.roundedRect(40, yPos, pageWidth, 20, 4).fill(colors.secondary);
                    doc.fontSize(10).font('Helvetica-Bold').fillColor('#ffffff')
                        .text('AI Analiz Sonuclari', 50, yPos + 5);
                    yPos += 25;

                    // AI content box
                    doc.roundedRect(40, yPos, pageWidth, 80, 6).fill('#faf5ff').stroke('#c4b5fd');

                    doc.fontSize(9).font('Helvetica-Bold').fillColor(colors.secondary)
                        .text(`Risk Skoru: ${aiResult.riskScore}/100`, 50, yPos + 10);

                    if (aiResult.summary) {
                        doc.fontSize(9).font('Helvetica').fillColor(colors.dark)
                            .text(aiResult.summary.substring(0, 200) + (aiResult.summary.length > 200 ? '...' : ''), 50, yPos + 25, { width: pageWidth - 20 });
                    }

                    yPos += 90;
                }

                yPos += 15;
            }

            // ============ FOOTER ============
            const footerY = doc.page.height - 40;
            doc.fontSize(8).fillColor(colors.muted)
                .text('Bu rapor WebGuard Güvenlik Tarama Sistemi tarafından otomatik olarak oluşturulmuştur.', 40, footerY, { align: 'center', width: pageWidth });
            doc.fontSize(7).text(`Rapor ID: ${scanId}`, 40, footerY + 12, { align: 'center', width: pageWidth });

            doc.end();
        } else {
            // HTML rapor oluştur
            const scanTypes = Object.keys(scan.results || {});

            let html = `
<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>WebGuard Güvenlik Raporu - ${scanId}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: 'Segoe UI', Tahoma, sans-serif; background: linear-gradient(135deg, #1e293b 0%, #0f172a 100%); color: #e2e8f0; min-height: 100vh; padding: 40px 20px; }
    .container { max-width: 900px; margin: 0 auto; }
    .header { text-align: center; margin-bottom: 40px; }
    .header h1 { font-size: 2.5rem; background: linear-gradient(to right, #3b82f6, #8b5cf6); -webkit-background-clip: text; -webkit-text-fill-color: transparent; margin-bottom: 10px; }
    .header p { color: #94a3b8; }
    .card { background: rgba(30, 41, 59, 0.8); border: 1px solid rgba(71, 85, 105, 0.5); border-radius: 16px; padding: 24px; margin-bottom: 24px; backdrop-filter: blur(10px); }
    .card h2 { font-size: 1.25rem; color: #f1f5f9; margin-bottom: 16px; display: flex; align-items: center; gap: 10px; }
    .card h2::before { content: ''; width: 4px; height: 24px; background: linear-gradient(to bottom, #3b82f6, #8b5cf6); border-radius: 2px; }
    .info-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; }
    .info-item { background: rgba(51, 65, 85, 0.5); padding: 16px; border-radius: 12px; }
    .info-item label { display: block; font-size: 0.75rem; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 4px; }
    .info-item span { font-size: 1rem; color: #f1f5f9; font-weight: 500; }
    .badge { display: inline-block; padding: 4px 12px; border-radius: 9999px; font-size: 0.75rem; font-weight: 600; }
    .badge-critical { background: rgba(239, 68, 68, 0.2); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.3); }
    .badge-high { background: rgba(249, 115, 22, 0.2); color: #fdba74; border: 1px solid rgba(249, 115, 22, 0.3); }
    .badge-medium { background: rgba(234, 179, 8, 0.2); color: #fde047; border: 1px solid rgba(234, 179, 8, 0.3); }
    .badge-low { background: rgba(34, 197, 94, 0.2); color: #86efac; border: 1px solid rgba(34, 197, 94, 0.3); }
    .finding { background: rgba(239, 68, 68, 0.1); border-left: 3px solid #ef4444; padding: 12px 16px; margin: 8px 0; border-radius: 0 8px 8px 0; }
    .finding-safe { background: rgba(34, 197, 94, 0.1); border-left-color: #22c55e; }
    .payload { font-family: 'Consolas', monospace; font-size: 0.85rem; background: rgba(0,0,0,0.3); padding: 8px 12px; border-radius: 6px; overflow-x: auto; margin: 4px 0; }
    .ai-section { background: linear-gradient(135deg, rgba(139, 92, 246, 0.1), rgba(59, 130, 246, 0.1)); border: 1px solid rgba(139, 92, 246, 0.3); }
    .risk-meter { height: 8px; background: rgba(51, 65, 85, 0.5); border-radius: 4px; overflow: hidden; margin-top: 8px; }
    .risk-meter-fill { height: 100%; border-radius: 4px; transition: width 0.5s ease; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    th, td { padding: 12px; text-align: left; border-bottom: 1px solid rgba(71, 85, 105, 0.5); }
    th { color: #94a3b8; font-weight: 500; font-size: 0.75rem; text-transform: uppercase; }
    td { color: #e2e8f0; }
    .footer { text-align: center; margin-top: 40px; color: #64748b; font-size: 0.875rem; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>🛡️ WebGuard Güvenlik Raporu</h1>
      <p>Otomatik Güvenlik Tarama Sonuçları</p>
    </div>

    <div class="card">
      <h2>Genel Bilgiler</h2>
      <div class="info-grid">
        <div class="info-item">
          <label>Tarama Tarihi</label>
          <span>${new Date(scan.createdAt).toLocaleString("tr-TR")}</span>
        </div>
        <div class="info-item">
          <label>Hedef URL</label>
          <span>${scan.url}</span>
        </div>
        <div class="info-item">
          <label>Tarama Türleri</label>
          <span>${scanTypes.join(", ")}</span>
        </div>
        <div class="info-item">
          <label>Rapor ID</label>
          <span style="font-family: monospace; font-size: 0.85rem;">${scanId}</span>
        </div>
      </div>
    </div>`;

            // Her tarama türü için detay
            for (const type of scanTypes) {
                const result = scan.results[type];
                const aiResult = scan.aiResult?.[type];
                const riskScore = aiResult?.riskScore || 0;

                let riskClass = "low";
                let riskLabel = "Düşük";
                let riskColor = "#22c55e";
                if (riskScore >= 90) { riskClass = "critical"; riskLabel = "Kritik"; riskColor = "#ef4444"; }
                else if (riskScore >= 70) { riskClass = "high"; riskLabel = "Yüksek"; riskColor = "#f97316"; }
                else if (riskScore >= 40) { riskClass = "medium"; riskLabel = "Orta"; riskColor = "#eab308"; }

                html += `
    <div class="card">
      <h2>${type} Tarama Sonuçları</h2>
      <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 16px;">
        <span class="badge badge-${riskClass}">${riskLabel} Risk</span>
        <span style="color: #94a3b8;">Risk Skoru: ${riskScore}/100</span>
      </div>
      <div class="risk-meter">
        <div class="risk-meter-fill" style="width: ${riskScore}%; background: ${riskColor};"></div>
      </div>`;

                if (type === "SQLi") {
                    html += `
      <div class="finding ${result?.vulnerable ? '' : 'finding-safe'}" style="margin-top: 16px;">
        <strong>${result?.vulnerable ? '⚠️ SQL Injection Zafiyeti Tespit Edildi!' : '✅ SQL Injection Zafiyeti Bulunamadı'}</strong>
      </div>`;

                    if (result?.findings && result.findings.length > 0) {
                        html += `<h3 style="margin-top: 16px; font-size: 1rem; color: #f1f5f9;">Bulgular</h3><table><thead><tr><th>Tür</th><th>Detay</th></tr></thead><tbody>`;
                        result.findings.forEach(f => {
                            html += `<tr><td>${f.type}</td><td>${f.parameter || f.note || '-'}</td></tr>`;
                        });
                        html += `</tbody></table>`;
                    }
                } else if (type === "XSS") {
                    html += `
      <div class="info-grid" style="margin-top: 16px;">
        <div class="info-item">
          <label>Reflected XSS</label>
          <span class="badge badge-${result?.reflected ? 'high' : 'low'}">${result?.reflected ? 'BULUNDU' : 'Bulunamadı'}</span>
        </div>
        <div class="info-item">
          <label>Stored XSS</label>
          <span class="badge badge-${result?.stored ? 'critical' : 'low'}">${result?.stored ? 'BULUNDU' : 'Bulunamadı'}</span>
        </div>
      </div>`;

                    if (result?.perPayload && result.perPayload.length > 0) {
                        const vulnerablePayloads = result.perPayload.filter(p => p.reflected || p.stored);
                        if (vulnerablePayloads.length > 0) {
                            html += `<h3 style="margin-top: 16px; font-size: 1rem; color: #f1f5f9;">Tespit Edilen Zafiyetli Payload'lar</h3>`;
                            vulnerablePayloads.forEach(p => {
                                html += `<div class="payload">${p.payload.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>`;
                            });
                        }
                    }
                }

                // AI Analizi
                if (aiResult) {
                    html += `
      <div class="card ai-section" style="margin-top: 16px;">
        <h2 style="font-size: 1rem;">🤖 AI Analiz Sonuçları</h2>
        ${aiResult.summary ? `<p style="margin-bottom: 12px;">${aiResult.summary}</p>` : ''}
        ${aiResult.impact ? `<div style="margin-bottom: 12px;"><strong style="color: #fca5a5;">Potansiyel Etki:</strong><p style="margin-top: 4px;">${aiResult.impact}</p></div>` : ''}
        ${aiResult.recommendations ? `<div><strong style="color: #86efac;">Öneriler:</strong><p style="margin-top: 4px;">${aiResult.recommendations}</p></div>` : ''}
      </div>`;
                }

                html += `</div>`;
            }

            html += `
    <div class="footer">
      <p>Bu rapor WebGuard Güvenlik Tarama Sistemi tarafından otomatik olarak oluşturulmuştur.</p>
      <p style="margin-top: 8px;">© ${new Date().getFullYear()} WebGuard Security</p>
    </div>
  </div>
</body>
</html>`;

            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.setHeader("Content-Disposition", `attachment; filename=scan-report-${scanId}.html`);
            res.send(html);
        }
    } catch (error) {
        console.error("Report generation error:", error);
        res.status(500).json({ error: "Rapor oluşturulurken hata oluştu." });
    }
});

module.exports = router;
