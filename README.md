# My EV Assistant — EVO Intelligent EV Companion (v1.1)

ผู้ช่วยอัจฉริยะส่วนตัวสำหรับเจ้าของรถยนต์ไฟฟ้า (EV) ที่ทำงานร่วมกับ **Google Gemini API (Free Tier)**, **Firebase Authentication & Cloud Firestore (Spark Plan)** และ **Vercel Hobby Plan** โดยออกแบบให้มีค่าใช้จ่าย **0 บาท** และรองรับการติดตั้งเป็น **Progressive Web App (PWA)** บนมือถือ

> สำหรับรุ่นแก้ไขนี้ โปรดอ่าน [UPDATE-TH.md](UPDATE-TH.md) ก่อน Deploy โดยต้องตั้งค่าบริการแบบ Free Tier จริง และตรวจสอบโควตา ไม่ใช่การรับประกันว่า API จะฟรีเสมอ

---

## ความสามารถหลัก
- **EVO AI Chat & Vision**: ถาม-ตอบเรื่องการใช้งานรถ EV การชาร์จ การตั้งค่า และวิเคราะห์รูปภาพหน้าปัดหรือไฟแจ้งเตือน (บีบอัดภาพก่อนส่ง ไม่เก็บภาพลงฐานข้อมูล)
- **Voice Assistant (Web Speech API & SpeechSynthesis)**: สั่งงานด้วยเสียงภาษาไทย (`th-TH`) และอ่านคำตอบออกเสียงได้ฟรีบนอุปกรณ์
- **Local Large PDF Knowledge Base & RAG**: รองรับการนำเข้าไฟล์คู่มือรถ PDF ขนาดใหญ่ (> 50 MB) โดยแยกข้อความทีละหน้าในเบราว์เซอร์ด้วย PDF.js พร้อม Checkpoint/Resume และการอ้างอิงเลขหน้าจริง
- **My Car Profile**: บันทึกข้อมูลสเปกรถ EV ของคุณเพื่อให้ EVO ตอบได้ตรงรุ่น
- **Zero-Cost Protection**: จำกัดคำขอ AI ต่อวันและต่อนาทีที่ฝั่ง Server (ค่าเริ่มต้น 15 ครั้ง/วัน, 3 ครั้ง/นาที)

---

## คู่มือการตั้งค่าและ Deploy ทีละขั้นตอน (15 ขั้นตอน)

### 1. สร้าง Firebase Project แบบ Spark Plan
1. เข้าไปที่ [Firebase Console](https://console.firebase.google.com/) และกด **Add project**
2. ตั้งชื่อโปรเจกต์และเลือกใช้แผน **Spark (No-cost $0/month)** (ห้ามเปิด Blaze/Paid Billing หากต้องการคุมค่าใช้จ่าย 0 บาท)

### 2. เปิดใช้งาน Google Sign-In
1. ในเมนูซ้าย เลือก **Build > Authentication > Get started**
2. ไปที่แท็บ **Sign-in method** > เลือก **Google** > เปิด **Enable**
3. เลือกอีเมล Support email แล้วกด **Save**

### 3. สร้าง Cloud Firestore
1. ไปที่ **Build > Firestore Database > Create database**
2. เลือกโหมด **Production mode** และเลือก Region ใกล้เคียง (เช่น `asia-southeast1`)

### 4. กำหนด Firestore Security Rules
1. ไปที่แท็บ **Rules** ใน Cloud Firestore
2. คัดลอกเนื้อหาจากไฟล์ `firestore.rules` ในโปรเจกต์นี้ไปวางแล้วกด **Publish**
3. (แนะนำ) นำดัชนีจาก `firestore.indexes.json` ไปสร้างเพิ่มเติมหากใช้ Query แบบ Composite

### 5. ตั้งค่า Firebase Admin SDK (สำหรับ Vercel Production)
1. ไปที่ **Project Settings > Service accounts**
2. กด **Generate new private key** เพื่อดาวน์โหลดไฟล์ JSON
3. เก็บค่า `project_id`, `client_email`, และ `private_key` ไว้สำหรับใส่ใน Environment Variables ของ Vercel (ห้าม Commit ไฟล์ JSON ลง GitHub)

### 6. สร้าง Gemini API Free Tier Key
1. เข้าไปที่ [Google AI Studio](https://aistudio.google.com/)
2. กด **Get API key > Create API key** (เลือกโปรเจกต์แบบ Free Tier)
3. คัดลอกคีย์ไว้ใช้ในตัวแปร `GEMINI_API_KEY` ฝั่ง Server เท่านั้น

### 7. ตั้งค่า Owner Allowlist
1. กำหนดอีเมล Google ของคุณใน `OWNER_EMAIL` (และ/หรือ UID จาก Firebase Auth ใน `OWNER_UID`)
2. ระบบจะปฏิเสธการเรียกใช้ AI API จากบัญชีอื่นทั้งหมดโดยอัตโนมัติ

### 8. Push Source Code ไปยัง GitHub
1. ตรวจสอบว่าไฟล์ `.env` และไฟล์ Key ต่าง ๆ ถูกระบุอยู่ใน `.gitignore` แล้ว
2. รันคำสั่ง `git init`, `git add .`, `git commit -m "Initial My EV Assistant"` แล้ว Push ขึ้น GitHub Repository (แนะนำแบบ Private)

### 9. Import GitHub Repository ใน Vercel
1. เข้าสู่ [Vercel](https://vercel.com/) ด้วยบัญชี Hobby Plan ($0)
2. กด **Add New... > Project** แล้ว Import Repository ของคุณ

### 10. ตั้งค่า Environment Variables ใน Vercel / Google AI Studio
เพิ่มตัวแปรต่อไปนี้ใน **Vercel Project Settings > Environment Variables** (และใน **AI Studio Settings > Secrets** สำหรับ Preview):

**Server-Only:**
- `GEMINI_API_KEY` — คีย์ Gemini API (Free Tier)
- `GEMINI_MODEL` — `gemini-3.1-flash-lite` (หรือโมเดล Free Tier อื่นที่ต้องการ)
- `OWNER_EMAIL` — อีเมล Google เจ้าของระบบ
- `OWNER_UID` — (ไม่บังคับ) Firebase UID ของเจ้าของระบบ
- `MAX_AI_REQUESTS_PER_DAY` — `15`
- `MAX_AI_REQUESTS_PER_MINUTE` — `3`
- `FIREBASE_PROJECT_ID` — Project ID ของ Firebase
- `FIREBASE_CLIENT_EMAIL` — `client_email` จาก Service Account JSON
- `FIREBASE_PRIVATE_KEY` — `private_key` จาก Service Account JSON (คง `\n` ไว้)

**Client Public Config (`VITE_`):**
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`

### 11. เพิ่ม Vercel Domain ใน Firebase Authentication
1. คัดลอกโดเมนของ Vercel (เช่น `my-ev-assistant.vercel.app`)
2. ไปที่ Firebase Console > **Authentication > Settings > Authorized domains**
3. กด **Add domain** แล้วเพิ่มโดเมน Vercel ของคุณ

### 12. Deploy ระบบ
1. กด **Deploy** ใน Vercel (หรือ Push โค้ดขึ้น Branch หลัก)
2. ตรวจสอบว่า `/api/health` ตอบกลับสถานะ JSON ถูกต้อง

### 13. Import คู่มือรถ PDF (รองรับไฟล์ > 50 MB)
1. เปิดแอปและเข้าสู่ระบบด้วยบัญชี Google เจ้าของ
2. ไปที่เมนู **Knowledge Base**
3. เลือกไฟล์คู่มือรถ `.pdf` จากเครื่องของคุณ ระบุชื่อรถ/รุ่นย่อย แล้วกดเริ่มประมวลผล (หากหยุดกลางคันสามารถกดดำเนินการต่อจาก Checkpoint ได้)
4. หากมีหน้าที่เป็นภาพสแกนและอ่านข้อความไม่ได้ สามารถกด **เพิ่มข้อความเอง** พร้อมเลขหน้าจริงได้ทันที

### 14. ทดสอบระบบหลัง Deploy
1. ทดสอบเข้าสู่ระบบด้วยบัญชีเจ้าของและบัญชีอื่น (บัญชีอื่นต้องถูกปฏิเสธ)
2. ทดสอบแชทถาม EVO จากคู่มือและตรวจสอบว่ามีแหล่งอ้างอิงเลขหน้าจริง
3. ทดสอบแนบภาพหน้าปัดรถเพื่อวิเคราะห์ผ่าน `/api/vision`
4. ทดสอบพิมพ์ข้อมูลรถใน **My Car** และทดสอบ Export ประวัติใน **History**

### 15. ติดตั้ง PWA บน Android และ iPhone
- **Android (Chrome)**: เปิดเว็บแล้วกดปุ่ม **ติดตั้งแอป My EV Assistant** ในหน้า **Settings** หรือเลือก *Install app* จากเมนูของ Chrome
- **iPhone / iPad (Safari)**: เปิดเว็บด้วย Safari > แตะปุ่ม **Share** ด้านล่าง > เลือก **Add to Home Screen (เพิ่มไปยังหน้าจอโฮม)**

---

## Asset Customization
- หากต้องการเปลี่ยนรูปตัวละคร EVO ต้นฉบับ สามารถวางไฟล์ `evo.png` ของคุณลงในโฟลเดอร์ `public/evo.png` ได้ทันที
- สามารถเปลี่ยนไอคอนต้นฉบับได้ใน `public/app-icon.webp` (และสร้างชุดไอคอน PNG ขนาด 192/512/180px ใหม่)
