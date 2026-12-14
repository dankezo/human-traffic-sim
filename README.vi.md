# human-traffic-sim

Traffic người + bot mô phỏng để test site của chính mình, dùng được ở
mọi nơi trên thế giới.

Sinh dân số có seed: persona người với trait tương quan, good bot,
scraper, bot thích nghi giống người, herd crew, form-abuse pattern và
AI-agent browser. Chạy trên twin local đóng gói sẵn hoặc site của bạn,
nhận báo cáo theo từng lớp: false positive người thật, good-bot pass,
bad-bot recall/yield và đường tradeoff theo ngưỡng phòng thủ. Mọi actor
đều có nhãn ground-truth.

## Chạy thử dưới 5 phút

Cần Node 20+. Core không dependency. Browser mode dùng optional
dependency `playwright-core` + Chromium.

```bash
node src/cli.js demo     # plan -> chạy twin -> báo cáo -> điểm tin cậy
npm test                 # 86 test hành vi, 1 skip browser
node src/cli.js trust    # điểm composite kèm bảng từng lớp
node src/cli.js plan --sessions 10000 --seed 42 --site commerce --region vietnam --mixture defense-stress --gzip --out out/plan.json.gz
node src/cli.js fit --csv aggregates.csv --site commerce
node src/cli.js fit --crux https://example.com --crux-key $CRUX_API_KEY
```

Site archetype: `content` (tin tức), `commerce`, `saas` (dashboard),
`search`, `community` (forum), `booking` (du lịch). Region: `global`,
`vietnam`, `us`, `eu`, `sea` - giới hạn dữ liệu từng vùng ghi rõ trong
`src/persona.js`. Mixture: `human-only`, `realistic-web`,
`defense-stress`, `bot-only` hoặc object tùy chỉnh. Tên cũ
`antirea-stress` còn chạy như alias deprecated.

## Hiệu chuẩn và điểm tin cậy

v0.6 hiệu chuẩn bằng dữ liệu thật: OTTO e-commerce sessions (CC BY
4.0, lát test held-out), Contentsquare 2026 benchmark theo ngành,
Chartbeat engaged time, StatCounter device share (CC BY-SA),
UN WPP + Eurostat + World Bank cho persona, OPeRA cho joint/scroll,
BrainRun (CC0) cho touch, báo cáo bot-share của vendor. Bảng nguồn
+ license: `docs/DATA-SOURCES.md`. Số trước/sau, KS, AUC:
`docs/CALIBRATION.md`. Đo site khác bằng tool công khai và fit dữ liệu
aggregate của chính mình: `docs/MEASUREMENT-SOURCES.md`.

Điểm composite: **88.6%**, tổng có trọng số công khai của 9 lớp đo
được, nhân hệ số bằng chứng (held-out-raw 1.00, academic held-out 0.97, market 0.95,
literature 0.85, cross-check 0.80, unmeasured 0 và vẫn giữ trọng số).
Motor/typing đo bằng người thật held-out học thuật (Aalto keystrokes,
SapiMouse + AdSERP mouse, BrainRun touch 93.3, KLiCKe correction
ecology), không còn chỉ literature. Persona 98.3 (official),
device 98.3, session shape 91.9, funnel 97.3, joint 85.2,
mixture 84.8. Lớp yếu nhất: motor 81.2. Đây không phải xác suất không bị
phát hiện, không phải bằng chứng 0% ảnh hưởng người thật; mô phỏng là
cổng lọc rẻ trước shadow traffic thật.

## Rào chắn

Mặc định localhost. Target ngoài localhost cần `--i-own-this-target`
và luôn bị giới hạn tốc độ. Chỉ test site mình sở hữu hoặc được phép.
Không giải captcha, không stealth, không giả fingerprint, không dữ
liệu credential.

License MIT; file snapshot StatCounter là CC BY-SA 3.0, ghi attribution
trong file.
