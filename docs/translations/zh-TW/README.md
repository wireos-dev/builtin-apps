# 內建 app

[English](../../../README.md) · [简体中文](../zh-CN/README.md)

> 本文譯自英文版 README。內容以英文版為準，譯文可能落後於英文版。

隨 [WireOS](https://github.com/wireos-dev/wireos) 一起提供的 app。每一個都是
[ViewWire](https://github.com/wireos-dev/viewwire) app，各自以獨立的行程（process）
執行：由 WireOS 的 launcher service（啟動器服務）啟動它，並把它顯示在使用者的顯示端（display）上。

| App | 說明 |
|---|---|
| [`calculator`](../../../calculator) | 計算機 |
| [`calendar`](../../../calendar) | 行事曆：月檢視、以小時排列的日檢視，以及依使用者時區顯示的事件 |
| [`reminders`](../../../reminders) | 提醒事項：單一清單，以核取方塊完成；可設定到期日或時間，鬧鐘響起時顯示提示 |
| [`notes`](../../../notes) | 備忘錄：放在巢狀資料夾中，以格式化文字（rich text）撰寫、以 Markdown 儲存，可從工具列或系統選單（system menu）設定格式 |
| [`clock`](../../../clock) | 時鐘：世界時鐘、鬧鐘、碼錶與倒數計時器；WireOS 開啟時，提示顯示在螢幕上 |
| [`weather`](../../../weather) | 天氣：使用者各地點的目前天氣、逐時與一週預報，資料來自 [Open-Meteo](https://open-meteo.com)，經由 WireOS 的擷取程式（fetcher）取得 |

## 建置與測試

這些 app 以 TypeScript 撰寫，並由 WireOS 來建置和檢查，ViewWire 和 Bun 也由 WireOS
一併提供：

```sh
./scripts/make-world.sh --local    # 在 wireos 裡
./scripts/check-world.sh
```

與系統溝通的 app（例如備忘錄需要系統選單），也會用到 WireOS 的套件；腳本透過
`WIREOS_DIR` 找到它，wireos 的腳本會設定這個變數。

App 不是用手動方式執行的：它在自己的標準輸入上講 ViewWire 協定，而這個標準輸入是
launcher service 以 Unix domain socket 的形式交給它的。想看這些 app，請執行 WireOS。

## 授權

[MIT](../../../LICENSE)
