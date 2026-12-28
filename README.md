# Herdr Workbench

<img src="web/icon-192.png" width="96" alt="Herdr 綿羊圖示">

牧羊人的 AI 工作台。每個專案從一隻「領頭羊」開始，牠可以拆解目標、派工、收回報和驗收。你也能直接和 Claude、Codex、MiniMax 或 Google 個人版 Antigravity 代理聊天，交付任務或附檔。領頭羊可改名和設定模型，你也能任命其他代理協調。

目前版本 **0.8.11-dev · v71**（介面版本 `20261228-client71`）。下載 [macOS 安裝檔（dmg，v70）](downloads/herdr-workbench-0.8.11-dev-v70.dmg)（裝好後在「設定」按「立即更新」就是 v71），點兩下打開，再點兩下「安裝 Herdr」。Mac 若說無法驗證開發者，到「系統設定 → 隱私權與安全性」按「強制打開」；這個安裝檔沒有 Apple 開發者簽章。也可以下載 [zip](downloads/herdr-workbench-0.8.11-dev-v71.zip)（[SHA-256](downloads/herdr-workbench-0.8.11-dev-v71.zip.sha256)），解壓後開啟 `Install.command`。安裝包使用官方 CLI 依賴，驗證範圍見 [VALIDATION.md](VALIDATION.md)。

v71 修正：iPhone 從主畫面打開時，最上面不再多出一大塊空白；打字時標題也不會跑到畫面中間。

v70 新增：

- **看得到每位成員用什麼模型**：左邊清單的名字旁邊會寫出模型，例如「Opus 5.5」，和聊天上方顯示的一樣，換模型後會跟著變。還沒用過、不知道是哪個模型時，先寫 AI 的名字，例如「Codex」。

v69 新增：

- **健康檢查**：「設定 → 健康檢查」逐項列出背景服務、每個 AI 的登入、手機網址、通知、Mac 會不會睡著、定時工作有沒有準時做。有問題的排在最上面，用白話說明；能處理的旁邊直接有按鈕。
- **沒有同意就送不出去**：成員用連接的服務寄信、邀請、分享、發布或刪除時，Herdr 會先核對你有沒有按同意，收件人、主旨和內容也要和你看到的一樣，按一次只能用一次，同意寄信也不等於同意發布或刪除。它靠工具名稱判斷，少見的服務可能認不出來。Claude 已用真正的程式配上假信箱實測；MiniMax 和 Google 裝了同樣的檢查，還沒有實測。ChatGPT 不經過這道檢查，它自己會停下來在 Mac 上問你。成員用終端機指令或瀏覽器做的事，Herdr 擋不到。
- **搜尋說過的話**：左上角的放大鏡除了找成員，也能找所有專案裡說過的話和信件內容。打「王先生報價」也找得到「王先生的報價」，點一下就跳到那一句。

v68 新增：

- **分工卡**：領頭羊安排工作時，對話裡會有一張卡，看得到每一步由誰負責、做到哪裡。狀態只依實際的派工和回覆更新。
- **按送出才寄**：寄信、邀請、發布、刪除之前，成員把完整內容做成卡片，你按「送出」「我要改」或「不要寄」。這是成員必須遵守的規則，各家 AI 自己的權限確認仍然有效，但不是系統硬性攔截。
- **需要你處理**：所有專案裡等你決定的事，集中在側欄最上面。
- **定時工作**：直接說「每天早上九點幫我看信箱，重要的才跟我說」。可以隨時暫停、改時間、現在做一次，也看得到前幾次的結果。Mac 要開著才會做；最短一小時一次，最多 12 個、一天合計 48 次，連續三次沒做成會自己暫停。
- **建議與記住的做法**：成員發現你常交代同一件事時，可以建議固定做，由你決定；做得好的方法說一聲「記下來」，所有成員都能照著做。

v67 新增：

- **一鍵更新與自動更新**：「設定」會顯示有沒有新版本，按「立即更新」就好；也可以打開「有新版本就自動更新」，它會等十分鐘沒有人說話才動手。更新前先備份並核對檔案，新版沒有正常啟動就自動換回舊版。
- **保持喚醒**：在「設定」打開後，Mac 不會因為閒置而睡著，手機隨時連得上。筆電蓋上蓋子仍會睡著。
- **成員回覆時通知**：每台裝置開一次，所有專案都適用；成員回覆你，或需要你確認時會通知。內容只說有新回覆，不會出現對話文字。
- **版本號**：左下角直接看得到，安裝視窗也會寫出要裝的版本和目前的版本。
- 修正 Google 登入：新版 Google 工具登入完會自己結束；登入狀態改問它自己，不再把已登入顯示成未登入。

v66 新增：

- **網址自動接通**：安裝最後問一聲，同意後自動設定 Tailscale，並直接顯示你的網址、打開 Herdr。只有登入同一個 Tailscale 帳號的本人能開，不會公開到網路上；這個網址若已開 Funnel 或 `/herdr` 已給別的服務使用，就不更動。
- **設定最上面的網址卡片**：有網址、複製按鈕和 QR code，手機一掃就能打開。

v65 新增：

- **一鍵安裝**：`Install.command` 先檢查電腦上已有的工具，已經有的跳過，只從各家官方網站下載缺少的（包含 Node.js），再逐一詢問要不要登入。
- **AI 帳號**：在「設定」看 Claude、ChatGPT（Codex）、MiniMax、Google 的登入狀態，直接安裝或打開 Mac 的登入視窗。
- **選擇模型**：每位成員都能在設定選單挑模型。Claude 可選最新版 Opus、Sonnet、Haiku、Fable；Codex、MiniMax、Google 的清單來自你電腦上的 CLI。
- **本地模型**：成員可以改用這台電腦上 Ollama 或 LM Studio 的模型，不需要 ChatGPT 登入，也不花訂閱額度。
- **連接服務**：Gmail、Google Drive、行事曆、GitHub、Vercel 等在 Claude 或 ChatGPT 帳號連一次，成員就能使用；設定頁顯示 Claude 目前的連線狀態。
- **長期記憶**：成員會記住你的個性、公司、客戶與偏好，所有專案共用，可隨時修改、刪除或關閉。
- 修正 MiniMax 從共用資料夾啟動時找不到自己檔案的問題；重畫牧羊人的圖像。

v64 改成聊天軟體的用法。側欄依專案列出每位成員，各有自己的顏色、最後一句話和未讀圓點；點了立刻切換，訊息送出馬上出現在對話裡。成員可以直接互相傳訊息、等對方回覆再繼續，也能把 2–6 位成員拉進同一個群組討論，用 `@名字` 指定誰回答。成員之間一串對話與群組一輪都最多 12 則，會自己停下來，也能隨時按「停止討論」。這一版只在 Linux 的隔離資料與 Chromium 驗證，還沒有在 Mac、真實代理或手機上實測。[驗證範圍](VALIDATION.md#0811-dev--v64)、[群組與成員對話](docs/USAGE.md#群組與成員互相傳訊息v64)。

v63 補上安全的頁面版本更新、不完整回應處理及訊息回執恢復。新版只在草稿成功保存、沒有附件／編輯表單／待確認送出或閱讀歷史時自動更新，不強制刷新舊視窗。GET最多重試一次，POST不自動重送；若後續狀態證明原訊息已入列，會依同一訊息ID與收件代理解除不確定提示，保留新編輯的內容。256項隔離與HTTP整合測試通過，正式入口已核對為v63。[實測範圍](VALIDATION.md#0811-dev--v63)、[舊視窗更新步驟](docs/USAGE.md#舊視窗與連線回復)。

v62 在舊綁定修復時，自動核對已知官方常駐工具的閒置紀錄，不再需要人工補登記目前支援的Claude原廠防休眠工具、Codex stdio工具主機與MiniMax程序監護器。必須整個專案沒有待派、待回覆、未完成或未驗收工作，並通過三次穩定快照、備份與保存後核對；工作中不更新，未知工具仍保留原狀。Claude、Codex、MiniMax真實忙碌保護及閒置派工驗收通過，Codex／MiniMax的工具紀錄確由程式自動更新。234項隔離測試、26項桌面流程通過。[自動核對範圍](VALIDATION.md#0811-dev--v62)。

v61 補上原生背景工作的保護：CLI 顯示完成，但它啟動的指令仍在執行時，也不能修復舊綁定。只核對相關程序的身分與子程序，不讀取命令參數或環境變數；未知常駐工具先暫緩，經維護者核對閒置基線後才能處理。Claude、Codex、MiniMax 都已實測工作中拒絕變更、閒置後沿用同一角色完成自動修復、派工、官方回報、終端核對及正式驗收。221項隔離測試與26項桌面流程通過。[本輪範圍與限制](VALIDATION.md#0811-dev--v61)。

v60 在領頭羊派工發現舊綁定衝突時，自動核對真實程序、待派訊息、待回覆與未完成協作；能唯一確認應保留的既有獨立會話，且相關工作都已結束時，先備份再退役多餘的舊主管工作綁定。原代理、程序、設定與對話保留。忙碌、等待確認、來源不明或有兩個獨立會話時保留原狀。217項隔離測試通過；正式主機以兩個真實閒置程序重現衝突，自動修復後沿用原代理完成11+18=29、回報、終端核對及驗收，另一桌面同步。[自動修復範圍](VALIDATION.md#0811-dev--v60)、[使用方式](docs/USAGE.md#如何確認沿用代理並完成驗收)。

v59 統一聊天、協作摘要與任務詳情的內容欄寬。已驗收工作收成一列，完整任務與證據仍可打開；預設聊天不再重複顯示同一份系統驗收收據。183項既有測試加上兩項收據邊界測試，共185項通過，另有26項桌面流程及正式主機版面核對。本次也完成四個專案24檔的Drive快取釋放：前後雲端原始檔雜湊一致，本機資料區塊歸零，原檔與控制鎖均保留。[驗證範圍](VALIDATION.md#0811-dev--v59)。

v59 追加真實派工複驗：領頭羊依序沿用現有 Claude、Codex、MiniMax 代理，三者均由官方最後回覆 hook 回報，再經領頭羊讀取原終端、核算及正式驗收。代理 ID、終端與 PID 保持一致，另一桌面自動同步；本輪每位均只有一個有效綁定，沒有卡住或新增角色。先前 Google 複驗曾由維護者核對並修復舊綁定衝突，沒有宣稱系統會自行判斷並刪除重複程序。[本輪證據範圍](VALIDATION.md#v59-真實派工補驗)、[操作教學](docs/USAGE.md#如何確認沿用代理並完成驗收)。

v58 完成遷移後的兩輪真實 Claude → 既有 Codex 代理派工與驗收，代理ID、終端與PID一致，沒有新增角色或重啟程序。第二輪由官方最後回覆hook傳回，領頭羊再讀取自己的受派代理終端並正式驗收，另一個電腦頁面自動同步。修正多餘的外部report要求及舊團隊判斷拒絕讀取的問題；沒有放寬檔案沙箱。183項隔離測試與26項桌面流程通過。[v58驗證紀錄](VALIDATION.md#0811-dev--v58)。

v57 修復服務停止後留下派送鎖，導致訊息一直排隊的問題。新鎖原子保存持有程序；確認程序已不存在才回收，活躍、空白舊鎖或無法識別的鎖均不猜測刪除。已有代理 ID 的派工不再要求另填啟動名稱。182 項隔離測試及26項桌面流程通過；該版發布時已確認新位置信任與105段舊記憶，兩輪派工當時仍待確認；現已於v58完成驗收。[v57 驗證範圍](VALIDATION.md#0811-dev--v57)。

v56 讓同專案相似任務沿用既有代理與對話，忙碌或等待確認就排隊；領頭羊只有在缺少適任角色時，才依完整職責與名冊評估新增代理。修正已回答舊訊息被後續任務重新計時、重開設定讀到舊值的問題。Drive 專案新增對話／角色／記憶快照，啟動結果不明時停止重試。178 項隔離測試、26 項桌面流程通過；該版發布時，遷移後真實派工仍待本人確認新資料夾信任；後續狀態見 v57。[v56 驗證範圍](VALIDATION.md#0811-dev--v56)。

v55 實測 Codex、MiniMax、Google／Antigravity 的子資料夾唯讀操作、同一對話記憶及回覆配對，涵蓋直接代理與原工作代理；測試沿用原程序。另修正晚到的重複 hook 再次加入舊答案，以及回覆未接回時下一則訊息覆蓋原配對的問題。只有可靠來源才記為回覆，不以引擎待命狀態推定完成。[各引擎回覆驗收](VALIDATION.md#0811-dev--v55)。

v54 修正 CLI 切入子資料夾後答案落到錯誤對話的問題：回覆以真實 Core 與已登記綁定決定歸屬。已產生但漏接的 Claude 舊總控回覆，可在來源與原訊息核對後自動補收，不重送任務或重播操作。網頁遇到不完整回應會保留對話及草稿、重試唯讀查詢，送出操作不會自動重播。[回覆恢復說明](docs/USAGE.md#回覆漏接與連線恢復)。

v53 公開安裝包已在全新 macOS 15.8.2 arm64 雲端機完成實際安裝、58個安裝檔比對及143項測試，[完整紀錄](https://github.com/virus11456/herdr-workbench/actions/runs/45004825871)。v54 修正版另在全新雲端 Mac 實裝通過：59 個安裝檔、兩個背景服務、四個範本及158項測試，[v54 完整紀錄](https://github.com/virus11456/herdr-workbench/actions/runs/45006476734)。兩版皆未包含個人登入、Drive、真實 Tailscale 或實體重開機。

v53 重跑桌面完整流程，修正首次空白專案誤判離線、代理設定改變排序、任命後草稿對象錯置、搜尋未篩代理，表單錯誤藏在視窗後方，以及附件重試按鈕跨代理殘留的問題。設定與改名保留開啟時的版本，拒絕覆寫另一頁的新資料；開設定前更新記憶快照，已輸入的內容仍保留。[恢復與衝突處理教學](docs/USAGE.md#操作失敗或其他畫面已更新)。

[目前完成與待辦](docs/CHECKLIST.md)：v58已完成角色沿用、回報、領頭羊讀取及正式驗收；本次24個已驗證檔案的本機下載副本釋放已完成；後續新增／改寫檔案仍須重新驗證。乾淨雲端安裝結果分版本記錄。尚待真正 iPhone 附件驗收（依要求暫緩）、另一台實體 Mac 的本人登入與恢復驗收，以及可對應回合的官方實付費用資料。

v52 統一代理建立流程：手動新增、新版派工及舊版 runtime 派工都使用同一份成員名冊。新派工代理建立時即可直接聊天、Pin、改名及管理設定；可核對的舊工作代理會自動補登記，沿用原終端與公開回報。既有模型、職責與本機自訂設定保留；啟動結果不明時先核對，避免重複開啟。[建立與交辦教學](docs/USAGE.md#代理建立流程統一)。

v51 在聊天下方直接顯示協作對象與進度：等待接收、送達待核對、工作中、待驗收或已驗收。摘要讀取真實工作台紀錄，聚合同專案、同代理的舊會話工作；點詳情會回到任務原會話。預設只顯示三項未完成協作及最近一項驗收結果，其餘可在原處展開。[協作摘要教學](docs/USAGE.md#聊天中的協作摘要)。

v50 修正已回覆後仍殘留「訊息已排隊」的提示：以同一筆訊息的實際送達與配對回覆更新狀態。長對話改為增量更新，保留未變動的訊息、文字選取及鍵盤焦點；閱讀上方時新訊息不會強制跳到最底。這是前端更新改善，不保證模型推理或網路耗時縮短。[操作說明](docs/USAGE.md#訊息狀態與長對話更新)。

v49 讓臨時工作代理也能直接聊天與接收任務。點選側欄的臨時代理，核對原終端歸屬後會將它登記為一般成員，沿用原本的工作終端並保留公開回報；之後可從同一對話交辦，也可 Pin、改名或管理設定。原領頭羊的工作與直接交辦依序處理，避免互相插話或開出重複代理。[操作與截圖](docs/USAGE.md#臨時工作代理也能直接聊天)。

v47 修正 Core 明確回報舊終端不存在時，新訊息卡在佇列的問題：保留舊對話與回報，為新的排隊訊息建立一次新會話。未知連線錯誤不會視為終端消失，登入／信任提示仍須本人處理。Google／Antigravity 已實測以保留沙箱的 curl 直接讀取 HTTPS 網頁，並回報到 Herdr；原生 read_url_content 仍未確認可用。

v46 加入 Skill 安裝同意視窗，列出名稱、來源、版本、位置及用途，由你點選「同意這次安裝」或「拒絕」。網路預先授權不包含安裝 Skill。

v45 可直接把圖片或檔案拖到聊天區，放開後加入附件草稿，由你按送出。也可繼續使用迴紋針選檔。

v44 隱藏側欄和聊天區的捲軸，保留滑鼠滾輪、觸控板及鍵盤捲動。

v43 使用即時通知更新訊息和狀態，斷線時保留輪詢與重連。歷史對話增量解析並快取，最新保存的專案記憶優先於舊片段。等待時顯示原因、經過時間和最後進度；附件提供圖片預覽、上傳百分比及失敗重試。側欄直接列出專案名稱，新增與編輯專案只需處理名稱。

這是獨立倉庫，衍生自 [Herdr 的 team-work 擴充](https://github.com/virus11456/herdr/tree/master/extensions/team-work)。授權與來源見 [LICENSE](LICENSE)、[NOTICE](NOTICE)。

## 架構

一台常開的 Mac 執行 Web、背景佇列與 `herdr-core (hc)`；其他 Mac、iPhone、iPad 加入同一個 Tailscale 網路，透過 HTTPS 使用 PWA。任務與瀏覽器操作發生在主機，使用主機已授權的工具與帳號。

背景版直接使用 `hc`，不依賴 Herdr 桌面版。選用的舊原生介面仍保留在 `mods/`，使用 `install.mjs` 安裝時需要支援 gpui-kit 的 Herdr 桌面版，舊 TUI 無法替代。

## 安裝前

背景安裝器支援 macOS（LaunchAgent）與 Linux（systemd，見下方「Linux 安裝」）。Windows 不支援這套 POSIX 啟動器。

`Install.command` 會檢查下列工具，已安裝的跳過，缺少的詢問後從官方網站下載。Tailscale 與 Google Drive 需自行安裝。登入、信任與授權都由使用者完成：

| 依賴 | 官方說明 |
| --- | --- |
| Node.js 20+，建議 24 LTS | [Node.js](https://nodejs.org/)，各代理可能需要更高版本 |
| herdr-core `hc` | [獨立安裝](https://github.com/herdrdev/herdr-core#install)，不必下載桌面版 |
| Claude Code | [安裝與登入](https://code.claude.com/docs/en/setup) |
| Codex CLI | [官方專案](https://github.com/openai/codex) |
| MiniMax Code `mcode` | [官方專案](https://github.com/MiniMax-AI/minimax-code) |
| Antigravity CLI `agy`（Google 個人帳號） | [官方安裝](https://antigravity.google/docs/getting-started?tab=cli)、[個人帳號登入](https://antigravity.google/docs/install?tab=cli) |
| Tailscale | [官方下載](https://tailscale.com/download)，各裝置加入同一 tailnet |
| Google Drive 桌面版（選用） | [官方安裝及登入](https://support.google.com/drive/answer/10838124) |

安裝器不包含第三方二進位或帳號資料，不需要管理員權限，不代答任何登入、權限或付費確認，不停用沙箱。`hc` 之外，Claude 和 Codex 至少要有一個；其他 CLI 可以之後在「設定 → AI 帳號」補裝。

### Google 個人版

Google 官方公告：自 2026-06-18 起，免費個人帳號與 Google AI Pro／Ultra 的 Gemini CLI 使用方式改到 Antigravity CLI；企業與 API 金鑰另有規則。參考 [官方轉移公告](https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/)。本工作台的「Google / Antigravity」使用 `agy`，不會自動設定 API 金鑰、Google Cloud 專案或按量付費。

先依官方說明安裝 `agy` 並確認 `agy --version`。在主機終端啟動 `agy`，由本人完成 Google OAuth、條款及必要授權，再於左側「加入新代理」選擇「Google / Antigravity」。保存設定不會啟動代理；你可直接和它聊天，也能授權其他代理向它交付協作。登入成功仍需實際任務、真實回報與驗收，不能以安裝成功代替協作通過。

## 一次設定，背景執行

```sh
git clone https://github.com/virus11456/herdr-workbench.git
cd herdr-workbench
./Install.command
```

私人倉庫需自己的 GitHub 讀取權，也可下載 ZIP 解壓後開啟 `Install.command`。安裝器會從已登入的 Tailscale 讀取 HTTPS origin 與本人 LoginName（讀不到才詢問），顯示範圍後再確認安裝。可在 `tailscale status --json` 核對自己的 DNSName 與使用者資料。

終端安裝與預覽：

```sh
node setup.mjs --dry-run --origin https://your-host.your-tailnet.ts.net --login owner@example.com
node setup.mjs --origin https://your-host.your-tailnet.ts.net --login owner@example.com
```

`--dry-run` 不寫入、不啟動代理。`--no-start` 只安裝、不啟動服務。所有既有同名檔案先備份至 `~/.config/herdr-workbench/backups/<批次>/`，附還原清單；備份留在本機。

安裝範圍也包含官方回覆 hook：Claude 的工作台專用設定、Codex 的單次會話 notify，以及 Google `~/.gemini/config/hooks.json`、MiniMax `~/.minimax/hooks.json`。既有內容先備份、保留其他 hook；不替使用者開啟原本停用的 MiniMax 全域 hooks。這些介面只接收已登記的真實代理回覆與限定的專案協作動作，不修改工具權限、信任或沙箱。

0.8.10-dev v42-memory 已在全新 macOS 15.8.2（Apple Silicon）雲端虛擬機使用公開 ZIP 實際安裝。驗收包含官方 CLI、兩個使用者 LaunchAgent、四個 Core 範本、本機工作台、歷史記憶模組與 86 項測試；登入、Drive、Tailscale 跨裝置連線和重開機仍需實機驗證。[雲端安裝驗收](https://github.com/virus11456/herdr-workbench/actions/runs/44932391371)

安裝目錄為 `~/.config/herdr-workbench/`，Web 預設埠 `48724`。兩個使用者 LaunchAgent 是 `dev.herdr.workbench-web` 與 `dev.herdr.workbench-queue`。登入 macOS 後自動執行；主機仍需開機且保持登入，不會自動更改睡眠設定或取得管理員權限。

### Tailscale 私人入口

macOS 安裝程式會在最後詢問並自動完成這一步。要自己設定時，依 Tailscale 官方說明開啟 Serve 後執行：

```sh
tailscale serve --bg --set-path=/herdr http://127.0.0.1:48724
```

保留其他既有 Serve 路徑，不要 reset；不使用 Funnel。另一台已加入同一 tailnet 的裝置開啟 `https://your-host.your-tailnet.ts.net/herdr/`。Web 只綁 loopback，並驗證本人 Tailscale 身分、Origin 與 CSRF；不可直接公開轉送此埠。

目前是同一使用者的跨裝置工作台，尚未提供多租戶 SaaS 隔離。

### Linux 安裝（systemd）

Linux 使用專用驅動 `setup-linux.mjs`：它重用 `setup.mjs` 的部署規劃（檔案布局、設定、hook 與啟動腳本皆與 macOS 相同），只把 LaunchAgent 換成兩個 systemd 系統服務 `herdr-workbench-web` 與 `herdr-workbench-queue`，其餘行為一致（Web 只綁 loopback、同一套 Tailscale 身分／Origin／CSRF 驗證）。

```sh
node setup-linux.mjs --dry-run --origin https://your-host.your-tailnet.ts.net --login owner@example.com
node setup-linux.mjs --origin https://your-host.your-tailnet.ts.net --login owner@example.com
```

`--dry-run` 只列出部署範圍，不寫入、不啟動。服務日誌寫入 `~/.config/herdr-workbench/logs/`。主機需備妥 Node.js 20+、`hc` 與至少 Codex CLI；Claude、MiniMax、Antigravity CLI 缺少時只影響對應代理，不阻擋安裝，登入仍由本人完成。Linux 主機裝有正式 Tailscale 用戶端時，私人入口同樣以 `tailscale serve --bg --set-path=/herdr http://127.0.0.1:48724` 開啟，不使用 Funnel。僅本機操作（無 Tailscale Serve）時 `--origin` 與 `--login` 可先用佔位值，日後以正式值重跑即可更新設定。重跑 `setup-linux.mjs` 更新既有安裝（已有 `service.json`）時，部署結尾會自動 restart 兩支服務讓新版生效；首次安裝則維持 enable 並立即啟動。部署同時寫入 `/etc/logrotate.d/herdr-workbench`，讓 `logs/` 下的 `.log` 與 `.jsonl` 超過 5M 時輪替（保留 4 份、壓縮）。

### Linux 版優化紀錄

第一批（已上線）：

- 背景佇列閒置時逐步降頻（1.5 秒→最長 15 秒），且 `service-status.json` 只在結果變化時寫入、心跳最多每 60 秒一次：狀態檔寫入由約 57,600 次/日降至 ≤1,440 次/日。
- 服務日誌以 logrotate 輪替（見上段）；systemd 服務加上限 `MemoryMax=768M`、`CPUQuota=150%` 與啟動重試上限。
- 部署重跑自動 restart 兩支服務（見上段）；`verify-host.mjs` 新增 Linux 健康檢查，輸出單一 JSON（服務狀態、心跳、`/health`、版本）。
- 全套測試 262 項。

第二批（量測條件：以 fixture 建立 5.20 MiB、6,151 行的 `messages.jsonl`，同一台機器、同一 fixture，各量 7 次取中位數；未使用正式服務量測）：

- `/api/state` 的專案清單改以來源檔 stat 版本鍵快取，檔案未變不重讀重算；檔案一變更，下一次回應立即反映新內容（有測試覆蓋）。
- `state` 的最近 300 則訊息改尾端 offset 讀取，不再整檔讀入：14.5 ms → 2.3 ms。
- 對話 transcript 快取原本對超過 2 MB 的檔案完全停用，檔案越大、每次呼叫全檔重解析的成本越高（此 fixture 為 27.8 ms/次）；改為不限單檔大小、總量 32 MB 預算的 LRU 快取，重複呼叫只剩 stat 檢查，不再重讀重解析。
- 回報捕捉的近期訊息掃描（末 200 行）改尾端讀取：14.4 ms → 1.3 ms。
- 工作回報去重掃描改為原始位元組搜尋，不再逐行解析 JSON（去重仍涵蓋完整歷史、結果不變）：22.8 ms → 4.2 ms。
- SSE 即時更新以 `fs.watch` 為主、輪詢為備援；Linux 備援間隔放寬為 5 秒，macOS 維持 1 秒（該輪詢是 macOS 上 watch 事件可能遺漏的 workaround）。
- 靜態資源（HTML/CSS/JS/圖示）改記憶體快取供後續請求，檔案變更以 stat 版本即時失效；超過 1 MB 的檔案不快取、每次讀新內容。

第三批（部署修復）：

- 起因：2026-12-15 首次真實派工時訊息卡在 `startup_uncertain`。systemd 單元未設定 `HOME`，服務以 root 運行時程序內 `os.homedir()` 解析為 `/root`，啟動器路徑 `~/.local/bin/herdr-team-lead` 指向不存在的位置，領頭羊無法啟動；當下先以 systemd drop-in 補上 `HOME` 應急。
- `setup-linux.mjs` 產生的 systemd 單元（web 與 queue）改為原生寫入 `Environment=HOME=<安裝 home>`（與部署路徑同一個 home），不再依賴 drop-in；單元測試斷言兩支單元都含此行。
- `verify-host.mjs` 新增檢查（web／queue 各一項）：以 `systemctl show` 回報的服務有效環境為判準，`HOME` 不是安裝 home 時判失敗。已以暫時性 fixture 單元驗證：無 `HOME`、錯誤 `HOME` 時判失敗，正確 `HOME` 時通過。

第四批（韌性批）：

- 背景：本機是會被部署取代的雲端 VM（Claude CLI 曾因此被清除）；家目錄會保留，但 systemd 單元、logrotate 與系統路徑的檔案不在其中。目標是主機替換後幾分鐘內可復原，並能立即盤點登入狀態。
- 新增 `host-snapshot.mjs`（主機狀態快照／還原）：快照存於 `~/.config/herdr-workbench/snapshots/<時間戳>/`，含 manifest（JSON）、systemd 單元（含當下存在的 drop-in）與 logrotate 設定的副本、服務設定（`service.json`／`web/config.json`）副本、部署檔案清單，以及 CLI 清單（名稱、偵測版本、官方安裝指令）。還原支援 `--dry-run` 預覽且冪等：寫回單元與 logrotate（覆寫前先備份至 `backups/restore-<時間戳>/`）→ 呼叫 `setup-linux.mjs` 重新部署 → 重啟兩支服務 → 自動跑 `verify-host.mjs` 與登入盤點作為驗證段並彙總。服務設定只在缺失時寫回；已存在且與快照不同者保留現行版本，不覆寫。
- 新增 `agent-status.mjs`（代理登入盤點）：唯讀列出 `hc`／`claude`／`codex`／`mcode`／`agy` 的已安裝、版本與登入狀態。`claude`／`codex` 以各自的唯讀 status 指令判定（`codex login status` 的輸出在 stderr，標準輸出與錯誤輸出都讀）；`mcode`／`agy` 沒有唯讀 status 指令，以其憑證存放處的存在與否推定，判準在輸出中註明。
- 紅線：快照與盤點都不讀取、不複製、不雜湊任何憑證或 token 內容，憑證存放處只記存在與否；登入狀態只記錄 CLI 自己回報的公開識別資訊（帳號、方案、登入方式）。
- 全套測試 290 項（289 過、1 略過）。

第五批（解析與測試硬化）：

- `verify-host.mjs` 的 `HOME` 判讀改用新模組 `systemd-env.mjs` 的逐 token 解析：引號段不切分 token、變數名只在 token 開頭才算數，因此 `MSG="see HOME=/x"` 這類「其他變數引號值內含 `HOME=` 字串」的形狀不再假陽性；判準維持與 `os.homedir()` 嚴格相等、重複指派以最後值為準。解析函式附已提交單元測試，涵蓋首位／中段 token、缺失、近似路徑、名尾陷阱（`XHOME=`）、引號內嵌、重複指派與引號值。
- `host-snapshot.mjs` 的 manifest 防洩漏測試擴充：鍵名 denylist 擴大（`content`／`token`／`data`／`secret`／`password`／`credential` 等，精確比對，`credentialsPresent` 不誤傷），並對 manifest 全部字串值掃描秘密樣式（`sk-ant-`、`sk-proj-`、`refresh_token`、`access_token`、`PRIVATE KEY`）；變異測試自證：注入未知鍵（`data:'planted-secret'`）、巢狀載體鍵與秘密形狀的值都會使測試失敗（第四批審查的變異案例自此被咬住）。
- `agent-status.mjs` 的 claude 解析改穩健：合併輸出（stdout＋stderr）先以新的 `extractJsonObject` 擷取第一個平衡且字串感知（字串內的括號不算）的 JSON 物件再 parse，JSON 前後的 stderr 雜訊不再使判讀變「未知」；codex 解析維持 fail-safe 語意不動（判讀行不在首行時回未知，不假報已登入），並有測試釘住。
- 全套測試 306 項（305 過、1 略過）。

第六批（單引號解析，PR #6）：

- 第五批遺留觀察收尾：`systemd-env.mjs` 的 token 解析補上單引號分組——單引號段比照雙引號段處理空白分組與引號去除，支援引號段與未引號段相鄰串接、空單引號字串；單引號內不做跳脫處理（內容視為字面），未閉合引號的行為與雙引號一致且不拋例外。`HOME=` 嵌在單引號值內不產生假陽性，第五批的五形狀測試補上單引號版。
- 獨立審查以 52 項破壞測試（`HOME=` 陷阱、畸形引號輸入、單雙引號對稱驗證）與變異驗證通過，證實新增測試咬得住舊實作、既有測試零改動；部署後 live `verify-host` 10/10、兩服務 active。
- 全套測試 314 項（313 過、1 略過）。

第七批（F5 自動復原，PR #7）：

- 背景：2026-12-15 一天內多次主機系統層被替換（單元檔消失、兩服務停擺、全域 Claude 被清除），前幾次靠 F3 監控偵測後由主導者手動還原；Lee 核准「把復原做成自動」，不再等人工接手。
- 新增 `auto-recover.mjs`：先以 `verify-host` 與 `agent-status` 判定狀態。健康 → 零變更結束；異常且符合「主機替換特徵」（web／queue 任一單元檔缺失、任一服務非 active、claude 未安裝，三者任一）→ 取本機最新快照執行 restore，僅在 claude 缺失時才 `npm install -g @anthropic-ai/claude-code`，再重新驗證；異常但不符合特徵（例如僅某 CLI 登出）→ 只通知、不動手（登入問題不自動處理）。決策邏輯為純函式加可注入的探測／還原介面，單元測試以假 deps 覆蓋四條分支；支援 `--dry-run` 只判定不執行；不讀取任何憑證內容，還原只用本機快照。
- F3 排程改版為「監控＋自動復原」：每 30 分鐘檢查一次，狀態由正常轉異常時呼叫 `auto-recover.mjs` 嘗試復原一次（同一事故不重試），依結果分流回報「已自動復原（附驗證結果）」、「自動復原失敗（附細節）」或「非替換型異常、僅通知」；持續正常時靜默。
- live 受控演練通過：先建新快照，再模擬主機替換（停兩服務、刪單元檔、daemon-reload、卸載全域 Claude），`auto-recover.mjs` 自行判定並還原、重裝 Claude，主導者獨立複驗 `verify-host` 10/10、兩服務 active、四支 CLI 皆已登入。上線當日傍晚起三次真實主機替換（17:53、19:53、21:53）皆由自動復原攔截並救回，全程無人接手。
- 全套測試 320 項（319 過、1 略過）。

第八批（防禦硬化，PR #8）：

- 第七批審查遺留低觀察收尾：`auto-recover.mjs` 的決策函式 `evaluateState` 改為全函式——探測資料若結構畸形（null、型別錯誤、`tools` 缺條目或為空、`units` 缺鍵、`verify.checks` 非陣列等），一律判為「不可判定」並走只通知、零變更的路徑，不再偏向誤觸還原、也不拋例外；良構資料的決策行為與第七批完全一致，既有 14 項測試零改動。
- 快照挑選 `latestSnapshotDir` 只接受符合時間戳命名樣式的目錄（沿用主機快照的命名形狀），雜入的目錄一律忽略，無合格快照時回 null，不誤選外來目錄執行還原。
- 獨立審查以 24 項破壞測試（擴充畸形矩陣、良構邊界不被誤判）與變異驗證通過；部署後 live `--dry-run` 行為與改版前一致、`verify-host` 10/10。
- 全套測試 332 項（331 過、1 略過）。

### Google Drive 與儲存

主機安裝 Google Drive 桌面版，親自登入並選擇串流檔案。在 PWA「設定 → 連線與儲存」查看狀態、指定主機的 Drive 專案資料夾；也能重新執行 `node setup.mjs --drive-root "<Finder 核對的串流資料夾>"`。

變更只影響新專案，現有專案不自動搬動。程式不收 Google 密碼；登入與重新授權在 Google 官方桌面版處理。所有客戶端操作同一後台，由主機統一讀寫專案檔案。

執行中的控制檔、請求、登入憑證及對話工作資料保存在主機 `runtime/projects/`，不直接拿 Drive 當交易資料庫。v56 背景服務會在已設定 Drive 根目錄內的各專案，產生 `專案紀錄/工作台快照.json`，保存可還原的對話、角色職責、專案記憶、排序／Pin 及任務紀錄；每個專案至多每分鐘產生一次，只有內容改變才重寫。附件與成品直接存在該 Drive 專案內。這是資料快照，尚未提供一鍵還原主機工具。

快照只取指定資料欄位，不複製即時控制檔、登入權杖或原生 CLI 設定；偵測到常見憑證字樣、未完成 JSON 或不安全連結會停止這次快照並保留舊檔。單一來源檔上限 16 MiB，超過會回報錯誤，不能算備份完成。設定中顯示最近快照寫入時間，但「已寫入」仍不等於 Google 已上傳。歸檔完成前，需從雲端讀回原始檔比對 SHA-256。只用檔案提供者的「移除下載項目」釋放已核對、未使用的本機副本，不能刪除 Drive 原檔；本機仍需必要的控制與執行暫存空間。

既有本機專案不會因變更根目錄自行移動。遷移需先確認無未完成任務、備份並保留專案識別、代理 ID、對話及記憶，再切換位置。新位置的資料夾信任需由本人確認，不能用複製成品代替整個專案遷移。

## 圖解教學

完整操作流程見 [工作台操作教學](docs/USAGE.md)：建立專案、加入及改名代理、跨裝置接續、交付任務、主機授權與成果驗收。截圖使用專用教學專案；響應式尺寸與 iOS 實機結果分開記錄。

![實際工作台首頁](docs/images/01-project-chat-desktop.png)

## 日常操作

1. 建立專案，先有一隻不能刪除的「領頭羊」；保存設定不會啟動代理。
2. 左側「加入新代理」選名稱、引擎與職責；同一引擎可以有多位。
3. 每個專案的每位代理各有一條時間線。點某隻羊，舊訊息和最新回報依日期排在同一頁。也可用 `@代理名稱` 指定收件人。
4. 要分工時，把目標或指定人選寫進訊息。從左下「設定 → 任務進度」追蹤交付、回報及驗收，或從舊訊息點「查看原任務」。
5. 點代理右側「⋯」管理 Pin、設定、重新命名、轉移專案或刪除；「設定」內可選 Claude 的 Opus／Fable，或按「任命為協調者（Opus）」。協調者預設 Claude Opus 5.5；切換執行中模型必須等 CLI 真正確認。
6. 從側欄專案名稱右側的編輯按鈕改名，原資料夾、專案 ID、檔案與對話都會保留。起手建議只會填入草稿。

同一代理接續其他舊對話時，工作台會提供近期與本次問題相關的歷史片段及來源日期，包含原附件路徑。每回合歷史片段最多約 24,000 字元，較長的單則訊息會標記截斷。長期重要決策也可存入「設定 → 專案記憶」。舊訊息中的操作和授權按歷史資料處理，執行仍依當前任務。

### 三種派工方式

| 要做的事 | 操作 |
| --- | --- |
| 指定誰做 | 在領頭羊的對話輸入「請分析需求，交給工程師實作。收到測試結果後由你驗收。」 |
| 由領頭羊決定分工 | 只交代目標和完成條件。領頭羊會依職責選同專案成員。專案只有領頭羊且確實需要分工時，牠可以建立一位代理再派工。 |
| 直接交辦 | 點側欄的代理，再送出任務。在訊息開頭輸入 `@代理名稱` 也可以直接指定收件人。 |

### 聊天附件

點輸入框旁的迴紋針，選檔後請告訴代理要讀什麼，例如「只讀取附件中的 CSV，核對合計與缺值」。每則最多 4 個檔案，每檔上限 15 MB。按送出時才上傳到目前專案的「Herdr 附件」資料夾，收件代理依專案內的路徑讀取。Google Drive 專案的附件也在同一專案目錄。詳細步驟見 [操作教學](docs/USAGE.md#附檔給代理)。

圖片可在送出前預覽，上傳會顯示進度。失敗時保留草稿和已選附件，按「重試傳送附件與訊息」續試；同一筆訊息沿用識別碼，以核對主機先前的收件結果。

模型顯示以 CLI 參數、成功切換確認或官方回覆事件為準；未啟動者顯示引擎與「本對話未啟動」，Claude 顯示「下次使用」，不猜測已生效的模型。代理在首次使用後可常駐待命；每個專案、對話與代理各有會話，新對話不混用其他聊天上下文。指定協調者是使用者的選擇，一般代理對話仍直接送達。既有舊版總控與對話保留相容性，不會擅自刪除。總控終端若已刪除，可明確按「重新開啟總控」續接，原本佇列訊息保留；詳細流程見 [操作教學](docs/USAGE.md)。

工作中的羊會輕輕晃動、綠點緩慢閃爍；聊天裡以「…」區分傳送、排隊、送達及回覆中。等待權限時停止忙碌動畫，收到真實回覆後移除提示。尊重系統減少動態效果設定，文字狀態仍可見。[圖解與狀態說明](docs/USAGE.md#羊的動作與回覆提示)。

綠燈表示 CLI 已連線且可用，待命恆亮、工作閃爍；未啟動、未連線、已結束、shell 或等待登入／權限時為灰燈。已在同一台 Mac 第二次真正重開機確認，登入後 Tailscale 與兩個背景服務自行恢復，不需手動 Connect 或開 Herdr；專案與對話保留。模型 CLI 在訊息到達時續接，細節與新機限制見 [驗證結果](VALIDATION.md)。

側欄將模型和狀態分開顯示。已連線的代理顯示目前確認的模型，沒有啟動的代理保留該專案的上次模型；對尚無回報的代理顯示已選的下次模型或引擎。

側欄可用滑鼠拖曳排序，Pin 的代理固定在上方；亦可從「⋯」向上／向下移動。拖到另一個專案名稱，或選「移至其他專案」，會先顯示目的專案與保留範圍。轉移／刪除前核對所有對話的排隊訊息與未完成協作，保留原對話及檔案；預設領頭羊不能刪除或移出，現任協調者需先完成交接。[新版側欄教學](docs/USAGE.md#側欄拖曳與代理選單)。

Chrome 可安裝 PWA；iPhone / iPad Safari 用「分享 → 加入主畫面」。圖示為 SVG 綿羊。離線僅保留介面外殼，不快取對話、憑證、API 回應或排入任務。

登入、信任、權限與付款提示在主機親自確認。沒有桌面版時，在主機 `hc ls` 查真實終端，再以 `hc attach <終端ID>` 接管。瀏覽器工具需自行授權；有多個瀏覽器時不能隨選。

代理在啟動／信任階段尚未就緒就結束時，服務會停止等待；親自按「重新開啟代理」才重試，不反覆重開提示。一位代理等待權限不會阻擋其他代理聊天。首次仍需工具載入與本人確認，不能保證每個模型固定秒數回覆。

## 協作與測試

`queued` 只是排隊。直接聊天由正式 Web 的身分／Origin／CSRF 檢查送入指定代理；官方回覆 hook 再核對真實終端、專案與對話綁定。協作會在同一專案的成員間交付。動作由工作台核對並執行，範圍限於建立代理、派工、退回與驗收。每個協作有 ID、版本、完成條件、真實回覆與終端讀取證據，原代理核對後才可驗收；不符合可以要求修正。

舊總控相容模式的沙箱請求仍須由目前真實總控送出，再讀同一 ID 的結果：

```sh
herdr-team-runtime --chat <目前對話ID> request list '{}'
herdr-team-runtime --chat <目前對話ID> response <同一請求ID>
```

這段舊通道只允許目前總控操作其登記的工作終端。新直接對話與協作不偽裝成總控、不偽造 `HC_TERMINAL_ID`、不改寫 `control.json`。Codex 保留既有權限設定，Antigravity 使用 `--sandbox`；不加入額外可寫目錄、不代答授權。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

自動測試使用隔離目錄、模擬 core 及真正的隔離 Node 子程序，不花模型額度。已另做四引擎直接回覆、Opus／Fable 真切換、Opus 向 Codex 交付後退回修正並驗收、Drive 原始檔雲端回讀；實機與新機限制均獨立記錄，不用單元測試代替。

## 任務進度與提醒

0.5.1 已移除 8-bit 牧場、地圖入口與顯示設定，回到以聊天為主的介面。所有專案的代理數、名單、排序與 Pin 保留；側欄原有綿羊頭像和工作提示也保留。

「任務進度」顯示排隊、送達、工作、回覆、待驗收與已驗收；排隊不算完成，收到回覆也不代表成果通過驗收。「需要你確認」提供對應代理與真實主機終端的處理方式，權限仍由你親自決定。

![聊天與任務進度，教學測試資料](docs/images/15-chat-tasks-demo.png)

新增代理時只填名稱、選引擎；模型、職責標籤和工作說明可之後從代理的「⋯ → 設定」調整。點側欄專案右側的編輯按鈕，可修改專案名稱。

展開任務卡可取消尚未送出的聊天訊息。已送達的直接聊天可在 Core 確認仍是同一個執行回合時停止。Core 回報中斷且終端離開執行狀態後才顯示「已停止」。已寫入的檔案會保留。舊總控或代理間協作的執行中回合目前由主機終端處理。

取消後可從任務卡按「重新編輯」，已確認停止則可按「準備接續」。兩者只填入草稿。已有草稿時，請先處理原草稿。「準備接續」會請代理先查看已完成的成果，再做剩餘工作。

已驗收且雜湊仍一致的專案成果可從任務卡預覽或下載。位於主機 Google Drive 串流資料夾且已取得檔案 ID 的成果，預覽視窗會顯示「在 Google Drive 開啟」，直接開啟同一份原檔。圖片、文字、程式碼和 diff 可預覽，PDF 可下載。檔案改動後需重新驗收。

在領頭羊旁選「⋯ → 設定 → 使用引擎」可選 Claude 或 Codex。Claude 可選 Opus 5.5 或 Fable 5.2。Codex 使用主機 Codex CLI 的模型設定。儲存後保留同一對話，引擎在下一則訊息交付時啟用。切換舊總控前會等待目前工作和已派出的任務；任命既有代理為領頭羊時，沿用原引擎。

「設定 → 專案記憶」保存專案目標、偏好和決策。後續派工會讀取當下保存的內容，並可隨時編輯、清空。

「設定 → 用量與額度」顯示更新後同一對話中已記錄回合的 token。Claude、Codex、MiniMax 與 Google Antigravity 的數字來自 CLI 的結構化紀錄。輸出直接使用引擎回報的值，Codex 輸入已包含快取，不重複加總。送達與回覆另外以最近 300 筆事件計算。

「帳號剩餘額度」另列出引擎回報的剩餘百分比、重設時間與回報時間。重設後該額度會暫時隱藏，等 CLI 回報新資料。

| 引擎 | 額度來源與更新時機 |
| --- | --- |
| Claude | 官方 CLI 狀態列提供已用的 5 小時／每週額度，工作台換算成剩餘比例。CLI 會在該會話收到 API 回應後提供可用週期。 [Claude Code 狀態列](https://code.claude.com/docs/en/statusline) |
| Google Antigravity | 官方 CLI 狀態列提供各模型群組的剩餘比例。主機收到新回報後，各專案共用最近的帳號快照。 [Antigravity 狀態列](https://antigravity.google/docs/cli/statusline/) |
| Codex | 使用已登入主機的 Codex App Server 查詢帳號額度，跨專案共用。開啟工作台時最多每 5 分鐘查一次，15 分鐘沒有可用回報時暫時隱藏。查詢不會啟動模型回合。 [Codex App Server](https://learn.chatgpt.com/docs/app-server) |
| MiniMax | 官方 `mmx quota show --output json` 直接提供各類別、各週期的剩餘比例。使用工作台時最多每 5 分鐘查一次；15 分鐘沒有可用回報時暫時隱藏。 [MiniMax M Plan](https://www.minimax.io/m-plan) · [MiniMax 官方 CLI](https://github.com/MiniMax-AI/cli) |

啟用 MiniMax 額度時，從 [MiniMax 官方 CLI](https://github.com/MiniMax-AI/cli) 安裝 `mmx`（已驗證 `mmx-cli@1.0.29`）。在主機終端執行 `mmx auth login`，用與 MiniMax Code 相同的帳號和區域親自完成 OAuth，再執行 `node setup.mjs --dry-run` 確認 `miniMaxQuota` 為 `true`，最後執行 `node setup.mjs`。之後開啟 Herdr 設定即可查看。工作台透過官方 CLI 使用登入，不讀取或保存憑證。未安裝 `mmx` 的主機仍可使用 MiniMax 聊天與 token 統計。

Claude 與 Antigravity 在新版啟動器開啟的會話收集額度，原先已開啟的會話可繼續使用，待下次啟動新版會話後開始回報。工作台保留既有自訂狀態列命令，並只在主機私有資料夾保存額度數字與時間。現有來源沒有可對應回合的實付費用，金額欄位不顯示。

參考資料：[Claude Code hooks](https://code.claude.com/docs/en/hooks) · [Codex CLI 原始碼](https://github.com/openai/codex) · [MiniMax Code SDK 用量](https://github.com/MiniMax-AI/minimax-code/blob/main/packages/code-sdk/README.md) · [Antigravity CLI hooks](https://antigravity.google/docs/hooks)

「設定 → 維護工作」可填入問題，準備請代理在獨立 worktree 修正及測試的草稿。代理回報變更和測試後，由使用者另外核准合併、部署或發布。

### 手機背景通知

1. iPhone／iPad 從主畫面的 Herdr PWA 開啟；保持主機開機、背景服務及網路正常。
2. 進入「設定 → 通知 → 開啟通知」，親自處理系統授權。每台裝置各開一次，所有專案與對話都適用。
3. 點「傳送測試通知」，確認手機實際收到。畫面顯示「通知服務已接受」只是傳送受理，不能當裝置送達證據。
4. 點通知回到對應專案、對話與代理；需要同一 Tailnet 連線才能讀取私人介面。
5. 「關閉此裝置通知」移除此裝置在主機的登記，並取消瀏覽器訂閱；其他裝置保留。

通知採 Web Push，可在 PWA 關閉時由裝置服務接收，仍受系統通知設定、網路與省電機制影響。主機每 15 秒檢查所有專案：還沒看過的新回覆，以及正在等你確認的成員。回覆最多每分鐘通知一次，同時多則會合併。等待確認的部分，同一等待事件只提醒一次；解除後再次等待才重新提醒。通知只顯示通用確認文字，不傳送對話內容、任務名稱或登入資料。加密推播經裝置的 Apple／Google／Mozilla／Microsoft 服務傳送；私人介面仍維持 loopback＋Tailscale，沒有開啟 Funnel。

已在一台 iPhone 實測，從應用程式切換器完全滑掉 Herdr 後，主機發送的測試通知仍可送達，點開也能回到原對話。此驗收只確認該裝置和測試通知。

VAPID 私鑰與裝置訂閱只保存在主機本機 `notifications/`，不在 Drive、GitHub 或安裝包內。安裝器使用鎖定版本的 `npm ci --omit=dev --ignore-scripts` 安裝 web-push 依賴；需要 Node.js 隨附的 npm 及網路。沒有預設替使用者開啟通知。

推播依據 [WebKit 官方說明](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) 與 [web-push 官方函式庫](https://github.com/web-push-libs/web-push)。

## 跨裝置同步

同一個 PWA 入口讀取同一主機資料。「設定 → 複製對話連結」會保留 project、chat 與目前 agent，另一台裝置開啟同一位置。名冊是專案共用；不同對話可以各自保留，不強迫其他裝置跳走。主機更新後，重新開啟 PWA 即可載入新版。草稿自動保存在目前裝置。

排序與 Pin 是專案共用設定，會同步到同一入口的其他裝置。已由真正 iPhone 確認電腦設定的排序／Pin，再由手機置頂、觀察已開啟電腦頁面自動更新，沒有手動重新整理。

代理轉移會保留名稱、引擎、模型、職責與 Pin；原對話和檔案仍留在原專案，目的專案使用自己的會話。已用既有 Claude 代理實際往返轉移：完整設定一致，兩份原對話的既有位元組 SHA-256 一致。這不是將舊聊天搬進目的專案。

舊原生 mod 的索引與背景工作台並非即時雙向同步；日常跨裝置使用同一個 PWA。匯入桌面版只登錄既有資料位置。

## 更新、移轉與還原

更新此倉庫後先重跑 `node setup.mjs --dry-run`，檢查範圍再安裝。既有設定沿用並備份，不覆寫專案檔案。

`install.mjs` 是舊原生 mod 安裝器；已裝背景工作台時會拒絕覆寫同名啟動器，請使用 `setup.mjs`。新的直接代理對話、任命與協作流程以 PWA 為準。

`--import-desktop` 可登錄本機原生介面的專案與對話位置，保留原位置，不複製憑證。舊專案 runtime 保持相容位置，新專案採分離的私人 runtime。這不是跨電腦帳號搬移工具。

停止服務：`launchctl bootout gui/$(id -u)/dev.herdr.workbench-web`，以及對應的 `queue` job。還原前先停止服務，再依本機備份清單恢復；不要刪除專案或帳號設定。停止 Web 不會自動終止 core 中的代理。

## 安裝後與重開機檢查

在安裝來源目錄執行 `node verify-host.mjs`。這是唯讀檢查：Node／CLI 版本、兩個背景服務、佇列心跳、worker 範本、真正 Tailscale HTTPS 入口及已設定 Drive 資料夾。它不印出私人設定、憑證或對話，也不會啟動代理或接受權限。`passed=true` 代表這些當下檢查通過，不代表三種引擎都已登入。

驗證重新開機時，先完成或停止自己的工作並保存檔案，親自重開機、登入 macOS 與 Tailscale，再跑一次檢查。只有實際重開機後讀到新 bootTime 且服務恢復，才記錄重開機通過；本版本仍待新機及重開機實測。

## 發佈範圍

只收錄程式、圖示、範本、測試與文件。不得提交 `service.json`、`web/config.json`、專案清單、對話、`.herdr-team/`、token、API key、Cookie、私人金鑰、安裝備份或本機測試成果。

## 多代理共用任務清單

聊天內顯示「任務清單 · 完成數／總數」，不另開協作紀錄頁。直接代理的每份協作自動列出交付者、接收者、完成條件及驗收證據。等待子協作時，父任務不會因一則「還在等待」答覆而被當成完成。兩個代理同時回報會序列化保存，避免覆蓋其他人的進度。

總控先執行 `herdr-team-runtime checklist` 取得 revision，再以 `request checklist` 提交單一項目，讀取同 ID 的 response 確認成功。每個項目都有 `id`、`title`、`owner`、`acceptance`、`status` 和目前 `revision`。狀態為 pending、in_progress、blocked 或 done；blocked 必須寫 reason。

以上指令只用於舊總控相容清單。新版直接協作由原交付代理負責驗收，必須已有官方 hook 真實回報及真實終端讀取證據，再附驗收說明；提供檔案證據時會檢查專案範圍與 SHA-256。版本不符、尚未回報、外部檔案或錯誤雜湊都會拒絕。語意是否符合目標仍由原交付代理核對，使用者也應查看實際成果。

既有執行中的總控會在下一次收到任務時取得新版協作提示；不會為更新自動送出任務。


### 一般連網與 Skill 安裝

可為已授權的主機啟用一般連網，保留檔案沙箱、既有 deny／ask 規則及登入、付費、系統權限確認。Claude 使用 WebSearch／WebFetch 與沙箱網域設定；Codex 使用 workspace-write 與獨立 network_access 開關及即時搜尋；Google 個人版 Antigravity 使用 read_url／execute_url，保留 --sandbox；MiniMax 只允許原生 web_fetch／web_search，不授權任意 shell 或安裝命令。

一般連網為本機選項，首次安裝預設不開啟。既有主機的 `agent-policy.json` 中 `networkPreapproved` 設為 `true`，重新執行安裝器時會備份後套用對應設定，更新會保留這個選擇。個人的政策、權限、登入資料都不放入公開安裝包。Codex 的網路旗標在下次啟動時套用；更新不會停止正在工作的代理。

每次安裝或更新 Skill 都須獨立同意。代理需先提交固定來源、版本與位置，聊天區會顯示待確認請求並開啟同意視窗。尚未選擇就保留等待；拒絕後代理會收到拒絕結果；同意後只交付該次範圍的授權，代理仍需回報真實安裝結果。此流程是工作台的請求與授權協議，並非可辨識任意 shell 安裝行為的作業系統防護。既有引擎或組織的限制仍可能要求確認。

官方設定依據：[Claude](https://code.claude.com/docs/en/settings-reference.md#sandbox-network-alloweddomains)、[Codex](https://learn.chatgpt.com/docs/agent-approvals-security)、[Antigravity](https://antigravity.google/docs/permissions)、[MiniMax 權限格式](https://github.com/MiniMax-AI/minimax-code/blob/main/packages/local-runtime/src/permissions/rule-codec.ts)。
