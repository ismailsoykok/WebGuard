const jwt = require("jsonwebtoken");
require("dotenv").config();

const JWT_SECRET = process.env.JWT_SECRET || "defaultsecret";

/**
 * JWT Authentication Middleware
 * Token'ı Authorization header'dan veya session'dan alır
 */
const authMiddleware = (req, res, next) => {
    // Önce session'dan kontrol et
    if (req.session && req.session.user) {
        req.user = req.session.user;
        return next();
    }

    // Authorization header'dan token al
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ error: "Yetkilendirme gerekli. Token bulunamadı." });
    }

    const token = authHeader.split(" ")[1];

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        next();
    } catch (err) {
        return res.status(401).json({ error: "Geçersiz veya süresi dolmuş token." });
    }
};

module.exports = authMiddleware;
