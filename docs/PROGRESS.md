# Kıta ilerleme kaydı

## 1.2.1 (versionCode 4)

Okuma ekranı sadeleştirildi; yeni özellik yok.

- Dosya işlemleri dosya adındaki belge menüsünde: başka dosya aç, konumu unut; PDF’de metin görünümü ve sayfa eşleme.
- **Aa** yalnızca görsel okuma ayarları.
- İki ayraç simgesi tek düğme oldu: işaretleme, not ve liste aynı panelde. İşaretlemek artık iki dokunuş.
- Kalıcı düğme sayısı çok sayfalı belgede 9’dan 8’e, tek sayfalıda 6’ya indi. Tek sayfada gezinme gizlenir.
- Paneller tek tek açılır. Escape veya Android geri açık paneli, sonraki basış belgeyi kapatır. Metne dokunmak yalnızca belge menüsü, Aa ve ayraç listesini kapatır; arama ve not açık kalır.
- Android geri düzeltmesi: ilk imzalı APK’da Android 15 emülatöründe geri, panel açıkken uygulamayı arka plana attı. Capacitor geri tuşunu web içeriğine iletmiyor. `DocumentsPlugin.kt` yalnız okuyucu açıkken `OnBackPressedCallback` ile devralıyor, `app/main.ts` bunu okuyucunun kapanışına bağlıyor.
- Kod: `app/reader-icons.ts`, `app/reader.ts`, `app/reader-notes.ts`, `app/index.html`, `app/reader.css`.
- 32 birim ve paket testi, 8 ana arayüz senaryosu, 39 okuyucu senaryosu (4’ü sadeleştirme, 1’i Android geri için yeni) ve mobil paketleme geçti. PDF ve tek sayfa Markdown 320 px ile masaüstünde gözle kontrol edildi. Android 15 emülatöründe imzalı APK ile dosya yöneticisinden açılan PDF’de ilk Geri menüyü, ikincisi belgeyi kapattı. Markdown notunda klavyeyi kapatınca metin korundu. 1.2.0’dan güncellemede PDF konumu ve ayraç korundu. Fiziksel cihazda denenmedi.

## 1.2.0 (versionCode 3)

- Spoiler korumalı belge araması: varsayılan olarak kaldığın sayfada biter, tüm belge yalnızca bilinçli seçimle. İptal edilebilir, en fazla 100 sonuç sayfası.
- Sayfa geçmişi ve göz atma: arama ve ayraç ziyareti gerçek konumu, kitap sayfasını ve müziği değiştirmez.
- Yerel notlu ayraçlar: not, karakter etiketi, parça, eşlenmiş PDF’de sahne bağlamı. 1.1.0 ayraçları aynen okunur. Konumu unutmak notları onaysız silmez.
- Yazı ailesi, satır aralığı ve metin genişliği ayarı.
- Kod: `app/reader-search.ts`, `app/reader-notes.ts`, `app/reader-store.ts`, `app/reader-text.ts`.
- 31 birim ve paket testi, 8 ana arayüz senaryosu, 34 okuyucu senaryosu geçti. İmzalı APK Android 15 emülatöründe denendi. PDF arama kapsamı, önizlemede not ve parça kaydı, tekrar açınca konum ve notların korunması, Markdown ve yazı ayarları doğrulandı. Fiziksel cihazda denenmedi.

### Sonraki öncelikler

ReadEra karşılaştırmasından, sırayla:

1. Ayraç ve notları dışa/içe aktarma (cihaz değişince kayıp olmasın) ve tek yerden notlarda arama.
2. İçindekiler (EPUB ve Word başlıkları) ve bölümün bitmesine kalan sayfa.
3. Yalnızca açılan belgeler için son okunanlar rafı. Klasör taraması ayrı ve isteğe bağlı.
4. Sayfa yerine paragraf alıntısı ve vurgu; EPUB/TXT gibi uzun “sayfalarda” spoiler sınırını kaydırma konumuna indirme.
5. Taranmış PDF için kenar kırpma ve çift sayfa bölme (basılı sayfa eşlemesi ayrı saklanarak).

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
