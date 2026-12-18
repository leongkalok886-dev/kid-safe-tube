# 乖乖睇 · Android TV (Chromecast with Google TV) 安裝包製作指南

此目錄為原生 Android TV 輕量 WebView 殼程式原始碼，專為 **Chromecast with Google TV** 及 Android 平板／手機打造：

- **電視桌面專屬圖示**：提供 Android TV Leanback 橫幅圖示（`tv_banner.png`）及圓形／方形啟動圖示。
- **真正全螢幕與防休眠**：啟用 `FLAG_KEEP_SCREEN_ON` 與沉浸式全螢幕模式，完全隱藏系統列與網址列。
- **封閉式瀏覽安全**：只允許載入指定的 `ALLOWED_HOST` 網站，禁止跳轉至外部網站或 YouTube 主站。
- **遙控器專屬操作**：支援方向鍵導航、OK 鍵播放／暫停、媒體播放鍵，以及 **返回鍵退出影片、連按兩次返回鍵才離開 App**（防止小朋友誤按退出）。
- **免重複重裝**：網站內容與設定更新自動由雲端同步，APK 只需安裝一次。

## 自行編譯 APK

需安裝 OpenJDK 11+ 及 Android SDK（`platforms/android-35`、`build-tools/35.0.0`），並於編譯時透過環境變數傳入你的私人部署網址：

```bash
APP_URL="https://你的私人子域名.example.com" \
KEYSTORE_PATH="/path/to/release.jks" \
KEYSTORE_PASS="你的密碼" \
OUT_APK="/path/to/KidSafeTube-TV.apk" \
bash android-tv/build-apk.sh
```

> ⚠️ 為保障私隱，切勿將你的私人網址、`*.apk` 或 `*.jks` 簽名密鑰庫提交至公開的 Git 倉庫。
