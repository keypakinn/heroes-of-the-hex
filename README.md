# Heroes of the Hex (Hex Heroes)

เกมกระดานหกเหลี่ยมออนไลน์ แย่งธง 2–6 คน (โหมดทีม 2v2 / 3v3) ตาม spec v1.0 (`spec.md` ในโฟลเดอร์เกม)

## วิธีเล่นสั้น ๆ

- หน้าแรกเห็นห้องทั้งหมด กด "เข้าร่วม" หรือ "สร้างห้อง" · หัวห้องกด "เริ่มเกม"
- ทอยลำดับ → เลือกฮีโร่ (คนเล่นท้ายสุดเลือกก่อน) → เลือกคลาส 4 ตัว → วางตัวในโซนเริ่ม
- ล้ม Core Guardian กลางกระดาน แล้วให้ฮีโร่แบกธงกลับไปปักที่ฐานตัวเอง
- แตะตัวของคุณ → แตะช่อง/เป้าเพื่อดูตัวอย่าง → กดปุ่ม "เดิน" / "ตี" / "ยิง" / "ร่าย" ฯลฯ เพื่อทำจริง
- ปุ่ม 📖 มุมขวาบนทุกหน้า: การ์ดทุกตัว กติกา Sudden Death วิธีเล่น

## รันในเครื่อง

```
npm install
npm start            # http://localhost:3000
npm test             # จำลองกติกา (test/sim.js)
```

## Deploy (GitHub → Render ฟรี)

- อัปโหลด**ไฟล์ข้างในโฟลเดอร์นี้** (ไม่เอา `node_modules`) ขึ้น GitHub
- Render: New → Web Service · Runtime Node · Build `npm install` · Start `npm start` · Instance Free · Region Singapore · Health check `/healthz`
- หลัง deploy เปิด `<ลิงก์>/preview` บนมือถือ เช็กว่าการ์ดขึ้นครบ
- deploy ใหม่ / Render หลับ = ห้องที่เล่นอยู่หายทั้งหมด

## Environment variables

| ตัวแปร | ใช้ทำอะไร |
|---|---|
| `PORT` | พอร์ต (Render ตั้งให้เอง) |
| `MIN_PLAYERS` | ใช้ตอนทดสอบ (ค่าเริ่มต้น 2) |

## การ์ด

- ข้อมูลการ์ดแก้ที่ `cards.csv` และภาพที่ `art\` **ในโฟลเดอร์เกม** (`D:\Pakinn\Heroes of the Hex\`) ไม่ใช่ในโฟลเดอร์นี้
- ตอนนี้ใช้ภาพชั่วคราว (`art\<id>-temp.png`) · มีภาพจริงแล้ววางใน `art\` แก้คอลัมน์ `image` แล้วบอก Claude ให้แปลงใหม่
- `cards/` ในโฟลเดอร์นี้ Claude สร้างจากต้นฉบับทุกครั้ง (`data.csv`, `template.json`, `frame.png`, `art/<id>.webp`)

## ติดตั้งลงหน้าจอโฮม

- **Android (Chrome):** หน้าแรกมีปุ่ม "ติดตั้ง Hex Heroes" หรือเมนู ⋮ → ติดตั้งแอป
- **iPhone (Safari):** กด แชร์ → "เพิ่มไปยังหน้าจอโฮม"
- ลิงก์เชิญเข้าห้องบน iPhone จะเปิดใน Safari ไม่ใช่ในแอปที่ติดตั้ง

## โครงสำหรับนักพัฒนา

| ไฟล์ | หน้าที่ |
|---|---|
| `server.js` | Express + Socket.IO · ห้อง รายการห้อง `/healthz` `/api/cards` `/preview` |
| `game.js` | `class Room` กติกาทั้งหมด (comment อ้างรหัสกติกา R-x-yy ของ spec) · `CONFIG` ที่เดียว |
| `shared/hex.js` | เรขาคณิตกระดาน (ฐาน โซน แคมป์ ช่องหุบ เส้นทาง) ใช้ร่วม server/browser |
| `shared/card-schema.js` | ตารางคอลัมน์การ์ด (spec 4.1) |
| `server/cards.js`, `server/parse-csv.js` | อ่านและตรวจ `cards/data.csv` |
| `public/` | หน้าเว็บ (`app.js` render จาก state), `card.js`/`card.css` กลาง, PWA (`manifest.json`, `sw.js`, `icons/`) |
| `test/sim.js` | test ตาม spec หัวข้อ 14 |
