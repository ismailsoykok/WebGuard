const express = require("express");
const router = express.Router();
const path = require("path");
const { exec } = require("child_process");
const Scan = require("../models/Scan"); // yolu projene göre ayarla

const pythonScript = path.join(__dirname, "crawler", "crawler.py");

router.get("/", async (req, res) => {
  const target = req.query.target;
  if (!target) {
    return res.status(400).json({ error: "target required" });
  }

  exec(`python "${pythonScript}" "${target}"`, async (error, stdout, stderr) => {
    if (error) {
      console.error("❌ Python error:", error.message);
      return res.status(500).json({ error: "Crawler çalıştırılamadı" });
    }

    let createdScan = null;

    try {
      const userId = req.session?.user?.id;

      if (userId) {
        createdScan = await Scan.create({
          user: userId,
          url: target,
          results: {
            Crawler: {
              rawOutput: stdout,
              pagesVisited: (stdout.match(/\[\+\]/g) || []).length,
              hasLogin: stdout.toLowerCase().includes("login"),
            }
          },
          aiResult: null,
          aiStatus: "pending"
        });
      }
    } catch (dbErr) {
      console.error("Crawler DB save error:", dbErr.message);
    }

    // 🔥 SQLi / XSS İLE AYNI FORMAT
    return res.json({
      scanId: createdScan?._id || null,
      aiStatus: createdScan ? "pending" : null,
      report: {
        target,
        output: stdout
      }
    });
  });
});

module.exports = router;
