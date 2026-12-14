# 乖乖睇 (KidSafeTube) — 小朋友專屬安全 YouTube PWA

專為 **2–4 歲幼兒** 而設嘅 Android 手機／平板 PWA 網頁版 APP。小朋友只可以睇到家長預先批准嘅 **YouTube 頻道** 同 **播放清單**，完全隔絕 YouTube 演算法推薦、搜尋欄、留言區、YouTube Shorts 短片同誤觸跳出。

---

## 核心功能

- **零演算法白名單**：只顯示家長加入嘅頻道同「不公開（Unlisted）」播放清單。
- **全畫面透明觸控防護罩**：擋住原生 YouTube 畫面內嘅 Logo、標題連結同片尾卡片，點撳都唔會跳去原版 YouTube。
- **防誤觸鎖定（長按 3 秒解鎖）**：播放期間鎖實畫面，防止幼兒拍打螢幕誤停或退出。
- **防沉迷片尾封面**：影片播完即停，唔會自動連播下一條，只顯示「再睇一次」同「返主頁揀其他片」大按鈕。
- **暫停畫面完全遮罩**：暫停時覆蓋 YouTube 原生「更多影片」推薦列。
- **家長安全鎖與單片封鎖**：算術題 / 4 位數 PIN 碼進入家長模式，可自動過濾 Shorts 並手動封鎖個別影片。
- **支援設定檔匯出 / 匯入**：JSON 備份還原設定與片單。

---

## 本機開發與測試

```bash
npm install
npm test
npm run build
npm run dev
```

---

## 免費部署上線（零月費）

你可以將整個 `kid-safe-tube` 資料夾部署到以下任何一個免費靜態空間（HTTPS，支援 Android PWA 安裝）：

### 方法 A：Vercel（推薦）
1. 將專案上載到 GitHub（或用 `npx vercel` CLI 直接部署）。
2. 喺 Vercel 揀 Import Project，Framework Preset 選 **Vite**，直接 Deploy。
3. 取得專屬 HTTPS 網址後，喺小朋友部 Android 手機 Chrome 打開並揀「**加到主畫面**」。

### 方法 B：Cloudflare Pages
1. 登入 Cloudflare Dashboard → **Workers & Pages → Create → Pages**。
2. Build command 填 `npm run build`，Build output directory 填 `dist`。
3. 專案已內附 `public/_redirects` 與 `vercel.json`，開箱即用。

---

## 家長日常加片貼士

1. 喺 [Google Cloud Console](https://console.cloud.google.com/) 免費建立專案並啟用 **YouTube Data API v3**，建立 API Key 貼入 APP 嘅「家長模式 → 安全與設定」。
2. 喺你自己手機 YouTube 開一條播放清單並設為「**不公開（Unlisted）**」，加入 APP 一次後，平時喺自己手機按「儲存至播放清單」，小朋友部機打開 APP 就會自動同步！
3. 配合 Android 系統內置嘅「**固定應用程式（App Pinning）**」一齊用，可防止小朋友撳系統 Home 掣跳出 APP。
