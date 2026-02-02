// backend/sqli-project/scanRoute.js
const express = require('express');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const Scan = require("../models/Scan"); // yolunu projene göre ayarla
const mongoose = require("mongoose");
require('dotenv').config();

const router = express.Router();

const REPORT_DIR = path.resolve(process.env.REPORT_DIR || path.join(__dirname, 'reports'));
if (!fs.existsSync(REPORT_DIR)) fs.mkdirSync(REPORT_DIR, { recursive: true });

// sonuc.txt dosyası
const RESULT_FILE = path.join(__dirname, "..", "sonuc.txt");

// Env-driven python/script
const PYTHON_BIN = process.env.PYTHON_BIN || 'python';
const SQLMAP_SCRIPT = process.env.SQLMAP_SCRIPT || path.join(__dirname, 'sqlmap', 'sqlmap.py');

// Hostname whitelist
const DEFAULT_HOSTNAMES = 'localhost,127.0.0.1,::1,ismailsoykok.online';

const ALLOWED_HOSTNAMES = new Set(
  (process.env.ALLOWED_HOSTNAMES || DEFAULT_HOSTNAMES)
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
);


const ALLOWED_EXTRA_FLAGS = new Set([
  '--level', '--risk', '--threads', '--timeout', '--time-sec', '--batch', '--flush-session', '--skip',
  '--data', '--tamper', '--random-agent', '--proxy'
]);

const FLAG_VALUE_LIMITS = {
  '--level': { min: 1, max: 5 },
  '--risk': { min: 1, max: 3 },
  '--threads': { min: 1, max: 15 },
  '--timeout': { min: 1, max: 600 },
  '--time-sec': { min: 1, max: 60 }
};

function safeDataValue(val) {
  if (typeof val !== 'string') return null;
  if (val.length > 2000) return null;
  if (/[;|&$<>`]/.test(val)) return null;
  return val;
}

function sanitizeExtraArgs(extraArgs) {
  if (!Array.isArray(extraArgs)) return [];
  const normalized = [];
  const flagMap = new Map();
  for (let i = 0; i < extraArgs.length; i++) {
    let item = String(extraArgs[i]).trim();
    if (!item) continue;

    if (item.startsWith('--') && item.includes('=')) {
      const [flag, rawVal] = item.split(/=(.+)/);
      if (!ALLOWED_EXTRA_FLAGS.has(flag)) continue;
      const limits = FLAG_VALUE_LIMITS[flag];
      if (limits) {
        const n = Number(rawVal);
        if (!Number.isFinite(n) || n < limits.min || n > limits.max) continue;
      }
      if (flag === '--data') {
        const v = safeDataValue(rawVal);
        if (v === null) continue;
        flagMap.set(flag, { flag, value: v });
      } else {
        flagMap.set(flag, { flag, value: rawVal });
      }
      continue;
    }

    if (item.startsWith('--')) {
      if (!ALLOWED_EXTRA_FLAGS.has(item)) continue;
      const next = extraArgs[i + 1];
      if (next !== undefined && !String(next).startsWith('--')) {
        const val = String(next).trim();
        const limits = FLAG_VALUE_LIMITS[item];
        if (limits) {
          const n = Number(val);
          if (!Number.isFinite(n) || n < limits.min || n > limits.max) { i++; continue; }
        }
        if (item === '--data') {
          const v = safeDataValue(val);
          if (v === null) { i++; continue; }
          flagMap.set(item, { flag: item, value: v });
        } else {
          flagMap.set(item, { flag: item, value: val });
        }
        i++;
      } else {
        flagMap.set(item, { flag: item, value: null });
      }
    }
  }

  for (const [k, info] of flagMap.entries()) {
    normalized.push(info.flag);
    if (info.value !== null && info.value !== undefined) normalized.push(String(info.value));
  }
  return normalized;
}

function writeReportFiles(id, raw, reportObj) {
  const rawPath = path.join(REPORT_DIR, `${id}.log`);
  const jsonPath = path.join(REPORT_DIR, `${id}.json`);
  try {
    fs.writeFileSync(rawPath, raw, { encoding: 'utf8', mode: 0o600 });
    fs.writeFileSync(jsonPath, JSON.stringify(reportObj, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch (e) {
    fs.writeFileSync(rawPath, raw, { encoding: 'utf8' });
    fs.writeFileSync(jsonPath, JSON.stringify(reportObj, null, 2), { encoding: 'utf8' });
  }
  return { rawPath, jsonPath };
}

async function spawnPromise(cmd, cmdArgs, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, cmdArgs, { shell: false });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => stdout += d.toString());
    child.stderr.on('data', d => stderr += d.toString());

    const timer = setTimeout(() => {
      try { child.kill('SIGTERM'); } catch (e) { }
      resolve({ exitCode: -1, stdout, stderr, timedOut: true });
    }, timeoutMs);

    child.on('error', err => {
      clearTimeout(timer);
      reject(err);
    });

    child.on('close', code => {
      clearTimeout(timer);
      resolve({ exitCode: code, stdout, stderr, timedOut: false });
    });
  });
}

async function runSqlmapUsingScript(args, timeoutMs) {
  return await spawnPromise(PYTHON_BIN, [SQLMAP_SCRIPT, ...args], timeoutMs);
}

router.post('/scan', async (req, res) => {
  try {
    const body = req.body || {};
    const target = body.target;
    const param = body.param || 'id';
    const extraArgsRaw = Array.isArray(body.extraArgs) ? body.extraArgs : [];
    const timeoutMs = Number.isInteger(body.timeoutMs) ? body.timeoutMs : (3 * 60 * 1000);

    if (!target) return res.status(400).json({ error: 'target required' });

    let url;
    try { url = new URL(target); } catch (e) { return res.status(400).json({ error: 'invalid target URL' }); }
    if (url.protocol !== 'http:' && url.protocol !== 'https:')
      return res.status(400).json({ error: 'only http/https protocols allowed' });
    if (!ALLOWED_HOSTNAMES.has(url.hostname))
      return res.status(403).json({ error: 'target host not allowed by whitelist' });

    const filteredExtra = sanitizeExtraArgs(extraArgsRaw);

    const baseArgs = ['-u', target, '-p', param, '--batch', '--level=1', '--risk=1', '--threads=1', '--flush-session'];

    function mergeArgs(base, extra) {
      const out = [];
      const map = new Map();

      function process(list) {
        for (let i = 0; i < list.length; i++) {
          const it = String(list[i]);
          if (it.startsWith('--')) {
            const next = list[i + 1];
            if (next !== undefined && !String(next).startsWith('--')) {
              map.set(it, String(next));
              i++;
            } else {
              map.set(it, null);
            }
          }
        }
      }

      process(base);
      process(extra);

      out.push('-u', target, '-p', param);

      for (const [k, v] of map.entries()) {
        if (k === '-u' || k === '-p') continue;
        if (k.startsWith('--')) {
          if (v === null) out.push(k);
          else out.push(k, v);
        }
      }

      return out;
    }

    const args = mergeArgs(baseArgs, filteredExtra);

    const id = Date.now() + '-' + Math.floor(Math.random() * 10000);
    const startedAt = Date.now();

    let runResult;
    try {
      runResult = await runSqlmapUsingScript(args, timeoutMs);
    } catch (err) {
      const errMsg = err.message || String(err);
      const reportObj = { id, target, param, args, startedAt, endedAt: Date.now(), error: errMsg };
      writeReportFiles(id, `ERROR: ${errMsg}`, reportObj);
      return res.status(500).json({ id, error: errMsg });
    }

    const endedAt = Date.now();
    const combined = (runResult.stdout || '') + '\n' + (runResult.stderr || '');

    const low = combined.toLowerCase();
    const findings = [];
    const re = /parameter\s+'?([^'\s]+)'?\s+is vulnerable/gi;
    let m;
    while ((m = re.exec(combined)) !== null)
      findings.push({ type: 'parameter-vulnerable', parameter: m[1] });

    if (/is vulnerable|possible injection|web application is vulnerable/i.test(combined))
      findings.push({ type: 'note', note: 'sqlmap indicated possible vulnerability' });

    const errorSigs = ['syntax error', 'sqlite_error', 'sql error', 'sqlite3', 'traceback', 'mysql', 'ora-', 'no such column', 'could not connect', 'connection refused'];
    const errorHints = errorSigs.filter(s => low.includes(s));
    if (errorHints.length) findings.push({ type: 'error-hints', hints: errorHints });

    const report = {
      id, target, param, args,
      usedCommand: `${PYTHON_BIN} ${SQLMAP_SCRIPT}`,
      exitCode: runResult.exitCode,
      startedAt, endedAt,
      durationMs: endedAt - startedAt,
      findings,
      rawLength: combined.length
    };

    writeReportFiles(id, combined, report);

    // =============================
    //   SONUC.TXT'YE APPEND KISMI
    // =============================
    let summary = [];
    summary.push("====================================");
    summary.push(`URL: ${target}`);
    summary.push(`SQL Injection Sonucu:`);

    if (findings.length > 0) {
      findings.forEach(f => {
        if (f.type === "parameter-vulnerable") {
          summary.push(`- Parametre '${f.parameter}' vulnerable!`);
        }
        if (f.type === "note") {
          summary.push("- sqlmap indicated possible vulnerability");
        }
        if (f.type === "error-hints") {
          summary.push(`- Hata ipuçları: ${f.hints.join(", ")}`);
        }
      });
    } else {
      summary.push("- Zafiyet bulunamadı.");
    }

    summary.push("====================================\n");

    fs.appendFileSync(RESULT_FILE, summary.join("\n"), "utf8");

    // ================================
    //   DATABASE'E KAYDETME (SQLi)
    // ================================
let createdScan = null;

try {
  const userId = req.session?.user?.id;
  if (userId) {
    createdScan = await Scan.create({
      user: userId,
      url: target,
      results: {
        SQLi: {
          vulnerable: findings.length > 0,
          findings,
          param,
          usedArgs: args,
          durationMs: report.durationMs,
          exitCode: report.exitCode
        }
      },
      aiResult: null,
      aiStatus: "pending"
    });
  }
} catch (dbErr) {
  console.error("Scan DB save error (SQLi):", dbErr.message);
}



    return res.json({
  scanId: createdScan?._id || null,
  aiStatus: createdScan ? "pending" : null,
  report
});


  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /sqli/report/:id
router.get('/report/:id', (req, res) => {
  const id = req.params.id;
  const jsonPath = path.join(REPORT_DIR, `${id}.json`);
  if (!fs.existsSync(jsonPath)) return res.status(404).json({ error: 'report not found' });
  res.type('application/json').send(fs.readFileSync(jsonPath, 'utf8'));
});

module.exports = router;
