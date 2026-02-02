# WebGuard - Gelişmiş Web Güvenlik Tarayıcısı

WebGuard, web uygulamalarındaki güvenlik açıklarını tespit etmek, analiz etmek ve raporlamak için tasarlanmış modern bir güvenlik platformudur. SQL Injection, XSS ve ağ tarama araçlarını yapay zeka destekli analizlerle birleştirerek kullanıcılara kapsamlı bir güvenlik raporu sunar.

## 🚀 Özellikler

- **🔍 SQL Injection Taraması**: Hedef URL üzerindeki potansiyel SQL enjeksiyon açıklarını tespit eder.
- **🛡️ XSS (Cross-Site Scripting) Analizi**: XSStrike entegrasyonu ile gelişmiş XSS saldırı vektörlerini test eder.
- **🤖 Yapay Zeka Destekli Raporlama**: Google Gemini AI entegrasyonu sayesinde, bulunan açıklar için detaylı analiz ve çözüm önerileri sunar.
- **🕸️ Web Crawler & Port Tarama**: Hedef sitenin haritasını çıkarır ve açık portları (Nmap) tespit eder.
- **📄 PDF Raporlama**: Tarama sonuçlarını profesyonel PDF raporları olarak dışa aktarır.
- **📊 Geçmiş Yönetimi**: Önceki taramaları kaydeder ve geçmiş sonuçlara erişim sağlar.

## 🛠️ Teknolojiler

### Backend
- **Node.js & Express.js**: Sunucu tarafı mimarisi.
- **MongoDB & Mongoose**: Veritabanı ve veri modelleme.
- **Python**: Güvenlik araçları (XSStrike, SQLMap vb.) entegrasyonu için.
- **Google Gemini API**: AI tabanlı analizler.
- **JWT**: Güvenli kimlik doğrulama.

### Frontend
- **React.js**: Modern ve reaktif kullanıcı arayüzü.
- **Tailwind CSS**: Şık ve responsive tasarım.
- **Axios**: API istekleri yönetimi.

## ⚙️ Gereksinimler

Projenin çalışması için aşağıdaki araçların sisteminizde yüklü olması gerekir:
- [Node.js](https://nodejs.org/) (v16+)
- [MongoDB](https://www.mongodb.com/) (Yerel veya Atlas)
- [Python](https://www.python.org/) (v3.x)
- [Nmap](https://nmap.org/) (Port tarama özellikleri için)

## 📦 Kurulum

Projeyi yerel ortamınızda çalıştırmak için aşağıdaki adımları izleyin.

### 1. Repoyu Klonlayın
```bash
git clone [https://github.com/kullaniciadi/webguard.git](https://github.com/kullaniciadi/webguard.git)
cd webguard
