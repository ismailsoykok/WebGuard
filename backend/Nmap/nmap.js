const express = require("express");
const { exec } = require("child_process");
const { URL } = require("url");
const Scan = require("../models/Scan"); // yolunu projene göre ayarla
const mongoose = require("mongoose");
const router = express.Router();

router.post("/scan", async (req, res) => {
  let createdScan = null;

  try {
    let { url } = req.body;
    if (!url) {
      return res.status(400).json({ error: "URL zorunlu" });
    }

    // protocol fix
    if (!/^https?:\/\//i.test(url)) {
      url = "http://" + url;
    }

    const parsedUrl = new URL(url);
    const target = parsedUrl.hostname;
    const port =
      parsedUrl.port ||
      (parsedUrl.protocol === "https:" ? "443" : "80");

    const safeTarget = target.replace(/[^a-zA-Z0-9.\-]/g, "");
    const safePort = port.replace(/[^0-9]/g, "");

    const nmapCommand = `nmap -p ${safePort} -sV -T4 --script http-methods,http-headers,http-enum,http-csrf,http-auth,http-cookie-flags,http-sql-injection,http-slowloris-check,banner ${safeTarget}`;

    exec(nmapCommand, { timeout: 120000 }, async (error, stdout, stderr) => {
      if (error) {
        return res.status(500).json({
          error: "Nmap çalıştırılamadı",
          details: error.message
        });
      }

      // 🔥 DB KAYDI (DİNAMİK NMAP)
      try {
        const userId = req.session?.user?.id;

        if (userId) {
          createdScan = await Scan.create({
            user: userId,
            url: safeTarget,
            results: {
              nmap: {
                meta: {
                  target: safeTarget,
                  port: safePort,
                  command: nmapCommand,
                  executedAt: new Date()
                },
                raw: stdout
              }
            },
            aiResult: {},
            aiStatus: "pending"
          });
        }
      } catch (dbErr) {
        console.error("Scan DB save error (NMAP):", dbErr.message);
      }

      // ✅ FRONTEND'İN BEKLEDİĞİ FORMAT
      return res.json({
        scanId: createdScan?._id || null,
        aiStatus: createdScan ? "pending" : null,
        report: {
          output: stdout
        }
      });
    });
  } catch (err) {
    return res.status(400).json({ error: "Geçersiz URL formatı" });
  }
});


module.exports = router;
