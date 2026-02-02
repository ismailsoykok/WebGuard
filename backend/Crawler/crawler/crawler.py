from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from webdriver_manager.chrome import ChromeDriverManager
from urllib.parse import urlparse
import sys, time, os
sys.stdout.reconfigure(encoding='utf-8')


def create_driver():
    options = Options()
    options.add_argument("--window-size=1200,900")
    options.add_argument("--disable-blink-features=AutomationControlled")
    options.add_argument("--disable-gpu")
    options.add_argument("--no-sandbox")

    return webdriver.Chrome(
        service=Service(ChromeDriverManager().install()),
        options=options
    )


# ---------------------------------------------------------
#  LOGIN GEREKİYOR MU? (DOM içeriğine göre karar)
# ---------------------------------------------------------
def login_text_detected(driver):
    keywords = ["giriş", "login", "şifre", "password", "email", "username"]

    try:
        body_text = driver.find_element(By.TAG_NAME, "body").text.lower()
    except:
        return False

    return any(k in body_text for k in keywords)


# ---------------------------------------------------------
#  LOGIN OTOMATİK ALGILAYICI (URL değişimine bakar)
# ---------------------------------------------------------
def wait_for_login(driver):
    print("\n🔐 Login gerekiyor! Lütfen giriş yapın.")

    original = driver.current_url

    while True:
        now = driver.current_url
        if now != original:
            print(f"✅ Login algılandı → Yeni URL: {now}")
            break
        time.sleep(0.3)

    print("➡ Login işlemi tamamlandı!\n")


# ---------------------------------------------------------
#  SAYFA TARAYICI
# ---------------------------------------------------------
OUTPUT_FILE = os.path.abspath(os.path.join(os.path.dirname(__file__), "..","..", "sonuc.txt"))

def log_to_file(text):
    with open(OUTPUT_FILE, "a", encoding="utf-8") as f:
        f.write(text + "\n")


def crawl_page(driver, url):
    print(f"\n[+] {url} taranıyor...")
    log_to_file(f"\n[+] {url} taranıyor...")

    try:
        driver.get(url)
        WebDriverWait(driver, 10).until(
            EC.presence_of_element_located((By.TAG_NAME, "body"))
        )
        print(" Sayfa başarıyla yüklendi.\n")
        log_to_file(" Sayfa başarıyla yüklendi.\n")

        # Başlıklar
        headings = driver.find_elements(By.XPATH, "//h1 | //h2 | //h3")
        print(" Başlıklar:")
        log_to_file(" Başlıklar:")

        if not headings:
            print("  • (Hiç başlık yok)")
            log_to_file("  • (Hiç başlık yok)")

        for h in headings:
            text = h.text.strip() or "[Boş Başlık]"
            print("  •", text)
            log_to_file(f"  • {text}")

        # Paragraflar
        paragraphs = driver.find_elements(By.TAG_NAME, "p")
        print("\n Paragraflar:")
        log_to_file("\n Paragraflar:")

        if not paragraphs:
            print("  • (Hiç paragraf yok)")
            log_to_file("  • (Hiç paragraf yok)")

        for p in paragraphs[:5]:
            text = p.text.strip() or "[Boş paragraf]"
            print("  •", text)
            log_to_file(f"  • {text}")

        # Butonlar
        buttons = driver.find_elements(By.TAG_NAME, "button")
        print("\n Butonlar:")
        log_to_file("\n Butonlar:")

        if not buttons:
            print("  • (Hiç buton yok)")
            log_to_file("  • (Hiç buton yok)")

        for b in buttons:
            text = b.text.strip() or "[Boş buton]"
            print("  •", text)
            log_to_file(f"  • {text}")

    except Exception as e:
        error_msg = f"⚠ HATA: {str(e)}"
        print(error_msg)
        log_to_file(error_msg)

        preview = driver.page_source[:300]
        print(preview)
        log_to_file(preview)

# ---------------------------------------------------------
#  LİNK TOPLAYICI
# ---------------------------------------------------------
def extract_links(driver, base_url):
    links = set()
    anchors = driver.find_elements(By.TAG_NAME, "a")

    for a in anchors:
        href = a.get_attribute("href")
        if not href:
            continue
        if href.startswith("javascript:"):
            continue
        if urlparse(href).netloc != urlparse(base_url).netloc:
            continue

        href = href.split("#")[0]
        links.add(href)

    return list(links)


# ---------------------------------------------------------
#  ANA TARAYICI (LOGIN + TARAYICI BİRLEŞİK)
# ---------------------------------------------------------
def main(base_url):
    driver = create_driver()
    driver.get(base_url)

    time.sleep(1)

    # 1) SAYFADA LOGIN VAR MI?
    if login_text_detected(driver):
        print("🔎 Login metni algılandı → login bekleniyor...")
        wait_for_login(driver)
    else:
        # URL tarzı sayfalarda login ekranı yok → direkt tarama
        print("\n✅ Login gerekmiyor, direkt taramaya geçiliyor...\n")

    # 2) LOGIN SONRASI TÜM LİNKLERİ TOPLA
    all_links = extract_links(driver, base_url)
    all_links.insert(0, driver.current_url)

    print(f"\n🔗 Toplam {len(all_links)} link bulundu. Tarama başlıyor...\n")

    visited = set()

    # 3) TARAYICI
    for link in all_links:
        if link in visited:
            continue
        crawl_page(driver, link)
        visited.add(link)

    driver.quit()


# ---------------------------------------------------------
if __name__ == "__main__":
    url = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000"
    main(url)
