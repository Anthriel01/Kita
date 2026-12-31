# Kıta ilerleme kaydı

## 1.1.0

- Yerel PDF, Markdown, EPUB, Office, CBZ, görsel ve metin okuyucusu. Android dosya seçimi ve Birlikte Aç, PC sürükle bırak ve Ctrl+O.
- Belgeye göre konum, ayraçlar, Türkçe sayfa içi arama, PDF metin görünümü, dört zemin ve isteğe bağlı sayfa eşlemesi.
- 26 birim ve paket testi, 8 ana arayüz senaryosu ve 21 okuyucu senaryosu geçti. Android 35 emülatöründe imzalı sürümle Markdown, PDF, dosya seçimi ve sayfa geçişi denendi.
- `npm run test:reader` okuyucu testlerini çalıştırır. [Sınırlar ve kullanım](READER.md). Fiziksel cihaz ve gerçek müzik hesabı akışı ayrıca doğrulanmalı.

## 1.0.0

- Sekiz kitap için 526 sahne ve 2.633 hikâye sayfası, 136 şarkı ve sekiz resimli tema.
- Windows üzerinde Spotifast ile otomatik oynatma, Spotify ve YouTube Music bağlantıları.
- Android üzerinde ilk açılışta Spotify bağlantısı, ayrıca App Remote, YouTube Music ve MYT.
- Ortak hız ve basılı sayfa ayarı. İsteğe bağlı sayfa başına 90 saniye.
- Genel pakette kişisel sohbet bağlantısı, kapak, PDF, sahne özeti veya müzik dosyası bulunmaz.

## Doğrulama

- `npm run check`, `npm test` ve `npm run test:ui`. Android için [derleme rehberi](ANDROID.md).
- Sürüm adayı 26 otomatik test ve 8 arayüz senaryosunu geçti. İmzalı APK Android 35 emülatöründe açıldı.
- Fiziksel cihazda Spotify yetkisi, şarkı geçişi ve kilit ekranı ayrıca denenmeli.
