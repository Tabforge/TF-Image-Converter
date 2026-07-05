# Tabforce - Image Converter — Yerel Görsel Dönüştürücü

"Sıfır Reklam, Sıfır Cookie, Saf Hız" prensipleriyle çalışan, tüm dönüştürme ve optimizasyon işlemlerini TAMAMEN tarayıcınızın içinde (WASM ve Web Workers ile) gerçekleştiren modern bir web uygulaması.

Gizlilik bu uygulama için bir "vaat" değil, **mimari bir zorunluluktur**. Kullanıcının yüklediği görsel verileri hiçbir zaman sunucuya gönderilmez, tüm işlemler client-side yürütülür.

---

## 🏗️ Mimari ve Tasarım Prensipleri

1. **Sunucusuz Veri İşleme (Client-Side WASM):** MozJPEG, OxiPNG, libwebp ve libavif gibi endüstri standardı codec'lerin WebAssembly (WASM) derlemeleri tarayıcıda çalıştırılır. Server'ın rolü yalnızca statik dosyaları (HTML/JS/CSS/WASM) dağıtmaktır.
2. **Web Workers Havuzu:** Ağır kodlama/kod çözme işlemleri tarayıcının ana thread'ini (UI) dondurmamak için `navigator.hardwareConcurrency` tabanlı Web Worker havuzunda paralelleştirilerek yürütülür.
3. **PWA (Offline-First):** Service Worker entegrasyonu sayesinde uygulama ilk ziyaretten sonra internet bağlantısı olmasa dahi tamamen çevrimdışı (offline) çalışabilir.
4. **SOLID & Clean Code (Strategy Pattern):** Format dönüştürücüleri modüler ve bağımsız sınıflar olarak tasarlanmıştır. Yeni bir format eklemek mevcut kodu bozmadan (Open/Closed Principle) registry üzerinden gerçekleştirilebilir.
5. **Zero Cookie / Zero Telemetry:** Uygulamada hiçbir izleyici (analytics), çerez (cookie) veya kalıcı veri saklama katmanı (localStorage/sessionStorage) bulunmaz.

---

## 📊 Desteklenen Formatlar ve Supply-Chain Şeffaflığı

| Format | Giriş (Decode) | Çıkış (Encode) | Kütüphane / Teknoloji | Lisans |
|--------|:---:|:---:|-----------------------|--------|
| **JPEG** | ✅ | ✅ | `@jsquash/jpeg` (^1.6.0) (MozJPEG WASM) | Apache-2.0 |
| **PNG** | ✅ | ✅ | `@jsquash/png` (^3.1.0) & `@jsquash/oxipng` (OxiPNG WASM) | Apache-2.0 |
| **WebP** | ✅ | ✅ | `@jsquash/webp` (^1.5.0) (libwebp WASM) | Apache-2.0 |
| **AVIF** | ✅ | ✅ | `@jsquash/avif` (^2.1.1) (libavif WASM) | Apache-2.0 |
| **BMP** | ✅ | ✅ | Native OffscreenCanvas / Özel Binary Encoder | MIT (Native) |
| **ICO** | ✅ | ✅ | `icojs` (^0.20.1) & Canvas | MIT |
| **GIF** | ✅ (statik) | ❌ | `gifuct-js` (^2.1.2) (İlk kare çözümlenir) | MIT |
| **TIFF** | ✅ | ❌ | `tiff` (^5.0.3) (image-js) | MIT |
| **SVG** | ✅ | ❌ | `@resvg/resvg-wasm` (^2.6.2) (tiny-skia WASM) | MPL-2.0 |
| **HEIC/HEIF** | ✅ | ❌ | `libheif-js` (^1.19.8) (libheif WASM) | LGPL-3.0 |

> [!WARNING]
> **RAW Formatları (CR2, NEF, ARW):** RAW formatları üreticiye özel karmaşık metadata ve codec yapıları gerektirdiğinden ve WASM binary boyutunu ciddi şekilde artıracağından **kapsam dışı** bırakılmıştır.

> [!NOTE]
> **Maksimum Sadakat İlkesi:** JPEG gibi kayıplı (lossy) formatlardan yapılan dönüşümlerde orijinal piksel verisi geri getirilemez. Bu uygulama "kayıpsız dönüşüm" yerine, gereksiz ek sıkıştırma kayıpları oluşturmadan en yüksek sadakatte ve kullanıcı kontrollü kalite ayarıyla dönüştürmeyi hedefler.

---

## 🔒 Güvenlik Katmanı ve Korumalar

1. **Decompression Bomb Koruması:** Dosyalar tam olarak çözümlenmeden önce (WASM katmanına gönderilmeden) ikili (binary) başlıklarından (headers) genişlik ve yükseklik bilgileri ayıklanır. Çözünürlüğü **100 Megapiksel (100MP)** sınırını aşan dosyalar bellek tükenmesi (OOM) saldırılarını engellemek adına reddedilir.
2. **Magic Number Doğrulaması:** Dosya tipleri dosya uzantısına göre değil, dosyanın ilk byte'larındaki benzersiz imzasına (magic numbers) göre doğrulanır. Uzantısı değiştirilmiş sahte dosyalar engellenir.
3. **Graceful Error Handling:** WASM panic veya corrupt dosya durumlarında uygulama çökmez; hata worker içinde yakalanarak UI katmanında kullanıcıya anlaşılır hata mesajları olarak sunulur.
4. **Content-Security-Policy (CSP):** XSS ve veri sızıntılarını önlemek için sıkı CSP kuralları tanımlanmıştır.
   ```html
   <meta http-equiv="Content-Security-Policy" content="
     default-src 'self';
     script-src 'self' 'wasm-unsafe-eval';
     worker-src 'self' blob:;
     style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
     font-src 'self' https://fonts.gstatic.com;
     img-src 'self' blob: data:;
     connect-src 'self';
     object-src 'none';
     base-uri 'self';
     form-action 'none';
   ">
   ```

---

## 🚀 Yerel Kurulum ve Çalıştırma

Uygulamayı yerel bilgisayarınızda çalıştırmak için aşağıdaki adımları takip edebilirsiniz.

### Bağımlılıklar
- Node.js (veya `agy-node`)
- Yarn (veya yerel `yarn.cmd` sarmalayıcısı)

### Adımlar

1. **Bağımlılıkları Yükleyin:**
   ```bash
   # Standart node kuruluysa:
   yarn install
   
   # Veya agy-node ortamındaysanız:
   .\yarn.cmd install
   ```

2. **Geliştirici Sunucusunu Başlatın:**
   ```bash
   # Standart:
   yarn dev
   
   # Veya agy-node ortamındaysanız:
   .\yarn.cmd dev
   ```

3. **Production Build Alın:**
   ```bash
   # Standart:
   yarn build
   
   # Veya agy-node ortamındaysanız:
   .\yarn.cmd run build
   ```

4. **Derlenmiş Uygulamayı Önizleyin:**
   ```bash
   # Standart:
   yarn preview
   
   # Veya agy-node ortamındaysanız:
   .\yarn.cmd run preview
   ```

---

## ⚖️ Lisanslama ve LGPL Bildirimi
- Projenin genel kod tabanı **MIT Lisansı** ile lisanslanmıştır.
- `libheif-js` bağımlılığı **LGPL-3.0** lisansı altındadır. Projede dinamik olarak linklenerek/yüklenerek kullanıldığı için LGPL-3.0 uyumluluğu sağlanmıştır.
- `@resvg/resvg-wasm` bağımlılığı **MPL-2.0** lisansına tabidir.
