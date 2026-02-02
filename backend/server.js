const express = require("express");
const bodyParser = require("body-parser");
const cors = require("cors");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const session = require("express-session");
const jwt = require("jsonwebtoken");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const User = require("./models/User");
const scanRouter = require("./sqli-project/scanRoute");
const xssRoute = require("./XSStrike/scanRoute");
const crawlRoute = require("./Crawler/CrawRoute");

const nmapRoute = require("./Nmap/nmap");
const aiAnalizRoute = require("./aiscan");
const scanHistoryRoute = require("./routes/scanHistory");
require("dotenv").config(); // en üste

const app = express();
const PORT = 5001;
const JWT_SECRET = process.env.JWT_SECRET;
const SESSION_SECRET = process.env.SESSION_SECRET || "defaultsecret";

// Global middleware
app.use(bodyParser.json());
app.use(
  cors({
    origin: "http://localhost:5173",
    credentials: true,
  })
);
app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax"
  }
}));


// Feature routes

app.use("/", aiAnalizRoute);

app.use("/nmap", nmapRoute);
app.use("/crawl", crawlRoute);
app.use("/xss", xssRoute);
app.use("/sqli", scanRouter);
app.use("/scans", scanHistoryRoute);

// Database connection
mongoose
  .connect("mongodb://127.0.0.1:27017/webguard", {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  })
  .then(() => console.log("MongoDB'ye bağlandı"))
  .catch((err) => {
    console.error("MongoDB bağlantı hatası:", err);
    process.exit(1);
  });

// Auth routes
app.post("/register", async (req, res) => {
  try {
    const { username, password } = req.body;
    console.log("Register payload:", { username, password });

    const existingUser = await User.findOne({ username });
    if (existingUser) {
      return res
        .status(400)
        .json({ error: "Bu kullanıcı adı zaten kullanımda." });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = new User({
      username,
      password: hashedPassword,
    });

    await newUser.save();

    req.session.user = {
      id: newUser._id,
      username: newUser.username,
    };

    const token = jwt.sign(
      req.session.user,
      process.env.JWT_SECRET || "defaultsecret",
      { expiresIn: "1h" }
    );



    res.status(201).json({
      message: "Kayıt başarılı",
      token,
      user: req.session.user,
    });
  } catch (error) {
    console.error("Register error:", error);
    res.status(500).json({ error: "Sunucu hatası" });
  }
});

app.post("/login", async (req, res) => {
  const { username, password } = req.body;

  try {
    const user = await User.findOne({ username });
    if (!user) {
      return res.status(400).json({ message: "Kullanıcı bulunamadı" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Şifre yanlış" });
    }

    req.session.user = {
      id: user._id,
      username: user.username,
    };

    const token = jwt.sign(req.session.user, JWT_SECRET, { expiresIn: "1d" });

    res.status(200).json({
      message: "Giriş başarılı!",
      token,
      user: req.session.user,
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "Sunucu hatası" });
  }
});

app.post("/logout", (req, res) => {
  req.session.destroy((err) => {
    if (err) return res.status(500).json({ message: "Çıkış yapılamadı." });
    res.clearCookie("connect.sid");
    res.json({ message: "Çıkış başarılı." });
  });
});

// Health check
app.get("/ping", (req, res) => {
  res.sendStatus(204);
});

app.listen(PORT, () =>
  console.log(`Server running on http://localhost:${PORT}`)
);
